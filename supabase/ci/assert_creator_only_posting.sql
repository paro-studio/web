-- CI ONLY. Checks creator only posting from 20261129000000, the way a client
-- would hit it through the API:
--
--   1. someone who is not a creator can neither upload a prompt image nor post
--   2. a creator posts 3 a day, and the fourth is refused
--   3. a verified account has no daily limit
--   4. a revoked creator keeps their prompt: can change its words and tags and
--      delete it, but cannot change its picture, upload or post
--   5. granting creator again lets them post again
--
-- Runs as the `authenticated` role, switching who is signed in through a stand
-- in auth.uid(). Everything is rolled back.

\set ON_ERROR_STOP on

begin;

-- Setup, as the superuser ----------------------------------------------------

create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

grant usage on schema auth, storage to anon, authenticated;

insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333'),
  ('44444444-4444-4444-4444-444444444444');

insert into public.profiles (id, username, is_creator, verified) values
  ('11111111-1111-1111-1111-111111111111', 'a_creator', true, false),
  ('22222222-2222-2222-2222-222222222222', 'a_verified', false, true),
  ('33333333-3333-3333-3333-333333333333', 'a_plain', false, false),
  ('44444444-4444-4444-4444-444444444444', 'a_revoked', true, false);

insert into storage.buckets (id, name, public) values
  ('prompt-images', 'prompt-images', true)
on conflict (id) do nothing;

alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;

-- The images the posts below point at: a prompt may only use a file that has
-- been uploaded.
insert into storage.objects (bucket_id, name) values
  ('prompt-images', '11111111-1111-1111-1111-111111111111/p.jpg'),
  ('prompt-images', '22222222-2222-2222-2222-222222222222/p.jpg'),
  ('prompt-images', '33333333-3333-3333-3333-333333333333/p.jpg'),
  ('prompt-images', '44444444-4444-4444-4444-444444444444/p.jpg'),
  ('prompt-images', '44444444-4444-4444-4444-444444444444/new.jpg');

-- The revoked creator's prompt, posted while they were still a creator.
insert into public.prompts (id, user_id, title, prompt, image_url, ai_tool, tags)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '44444444-4444-4444-4444-444444444444', 'Old', 'p',
        'https://x.supabase.co/storage/v1/object/public/prompt-images/44444444-4444-4444-4444-444444444444/p.jpg',
        'Midjourney', array['portrait']);

select public.revoke_creator('a_revoked', 'CI', 'ci');

create function pg_temp.expect_error(stmt text, code text, what text)
returns void language plpgsql as $$
declare
  allowed boolean := false;
begin
  begin
    execute stmt;
    allowed := true;
  exception
    when others then
      if sqlstate <> code then
        raise exception '% was rejected with % (%), expected %', what, sqlstate, sqlerrm, code;
      end if;
  end;

  if allowed then
    raise exception 'expected % to be rejected, but it was allowed', what;
  end if;
end;
$$;

-- Posts as whoever is signed in, with their own uploaded image.
create function pg_temp.post_stmt(uid text, file text default 'p.jpg')
returns text language sql as $$
  select format(
    $f$insert into public.prompts (user_id, title, prompt, image_url, ai_tool)
       values (%L, 't', 'p', %L, 'Midjourney')$f$,
    uid,
    'https://x.supabase.co/storage/v1/object/public/prompt-images/' || uid || '/' || file)
$$;

-- From here on, act as signed in users ---------------------------------------

set local role authenticated;

-- 1. Not a creator ------------------------------------------------------------

do $$
declare
  plain text := '33333333-3333-3333-3333-333333333333';
begin
  perform set_config('test.uid', plain, true);

  perform pg_temp.expect_error(
    format($s$insert into storage.objects (bucket_id, name) values ('prompt-images', %L)$s$, plain || '/x.jpg'),
    '42501', 'a non-creator uploading a prompt image');

  perform pg_temp.expect_error(pg_temp.post_stmt(plain), '42501', 'a non-creator posting');
end;
$$;

-- 2. A creator: uploads and posts, 3 a day ------------------------------------

do $$
declare
  creator text := '11111111-1111-1111-1111-111111111111';
begin
  perform set_config('test.uid', creator, true);

  insert into storage.objects (bucket_id, name) values ('prompt-images', creator || '/upload.jpg');

  for i in 1..3 loop
    execute pg_temp.post_stmt(creator);
  end loop;

  perform pg_temp.expect_error(pg_temp.post_stmt(creator), 'P0001', 'a creator''s fourth post in a day');
end;
$$;

-- 3. Verified: no daily limit -------------------------------------------------

do $$
declare
  verified text := '22222222-2222-2222-2222-222222222222';
begin
  perform set_config('test.uid', verified, true);

  for i in 1..5 loop
    execute pg_temp.post_stmt(verified);
  end loop;
end;
$$;

-- 4. A revoked creator --------------------------------------------------------

do $$
declare
  revoked text := '44444444-4444-4444-4444-444444444444';
  old_post uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
begin
  perform set_config('test.uid', revoked, true);

  -- The words and tags can still be fixed.
  update public.prompts set title = 'Fixed title', tags = array['portrait', 'vintage'] where id = old_post;
  if (select title from public.prompts where id = old_post) <> 'Fixed title' then
    raise exception 'a revoked creator must still be able to edit their prompt''s words';
  end if;

  -- The picture cannot.
  perform pg_temp.expect_error(
    format($s$update public.prompts set image_url = %L where id = %L$s$,
      'https://x.supabase.co/storage/v1/object/public/prompt-images/' || revoked || '/new.jpg', old_post),
    '42501', 'a revoked creator changing a picture');

  -- No new uploads or posts.
  perform pg_temp.expect_error(
    format($s$insert into storage.objects (bucket_id, name) values ('prompt-images', %L)$s$, revoked || '/again.jpg'),
    '42501', 'a revoked creator uploading');
  perform pg_temp.expect_error(pg_temp.post_stmt(revoked), '42501', 'a revoked creator posting');

  -- And the old prompt can be deleted.
  delete from public.prompts where id = old_post;
  if exists (select 1 from public.prompts where id = old_post) then
    raise exception 'a revoked creator must still be able to delete their prompt';
  end if;
end;
$$;

-- 5. Granted again: posting works again ---------------------------------------

reset role;
select public.grant_creator('a_revoked', 'CI again', 'ci');
set local role authenticated;

do $$
declare
  revoked text := '44444444-4444-4444-4444-444444444444';
begin
  perform set_config('test.uid', revoked, true);
  execute pg_temp.post_stmt(revoked);
end;
$$;

rollback;
