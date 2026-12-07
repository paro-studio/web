-- CI ONLY. Checks the small copies of prompt images from 20261208000000, the
-- way a client would hit storage through the API:
--
--   1. a creator uploads an image, then its small copy, then posts
--   2. no small copy for an image that isn't there, or for someone else's
--   3. no small copy once the image is on a prompt, so it can't be swapped
--      after moderation has seen it
--   4. no image uploaded under a small copy's name
--   5. small copies don't use up the images' allowance, and have their own
--   6. someone who can't post can't upload small copies either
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
  ('33333333-3333-3333-3333-333333333333');

insert into public.profiles (id, username, is_creator, verified) values
  ('11111111-1111-1111-1111-111111111111', 'a_creator', true, false),
  ('22222222-2222-2222-2222-222222222222', 'b_creator', true, false),
  ('33333333-3333-3333-3333-333333333333', 'a_plain', false, false);

insert into storage.buckets (id, name, public) values
  ('prompt-images', 'prompt-images', true)
on conflict (id) do nothing;

alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;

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

create function pg_temp.upload_stmt(name text)
returns text language sql as $$
  select format($s$insert into storage.objects (bucket_id, name) values ('prompt-images', %L)$s$, name)
$$;

-- From here on, act as signed in users ---------------------------------------

set local role authenticated;

-- 1, 2, 3 and 4 ---------------------------------------------------------------

do $$
declare
  me text := '11111111-1111-1111-1111-111111111111';
  other text := '22222222-2222-2222-2222-222222222222';
  img text := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  lonely text := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
begin
  -- Someone else's image, uploaded as them.
  perform set_config('test.uid', other, true);
  execute pg_temp.upload_stmt(other || '/' || img || '.webp');

  perform set_config('test.uid', me, true);

  -- 1. Image, small copy, post.
  execute pg_temp.upload_stmt(me || '/' || img || '.webp');
  execute pg_temp.upload_stmt(me || '/' || img || '.thumb.jpg');
  insert into public.prompts (user_id, title, prompt, image_url, ai_tool)
  values (me::uuid, 't', 'p',
          'https://x.supabase.co/storage/v1/object/public/prompt-images/' || me || '/' || img || '.webp',
          'Midjourney');

  -- 2. The image is someone else's.
  perform pg_temp.expect_error(pg_temp.upload_stmt(other || '/' || img || '.thumb.jpg'),
    '42501', 'a small copy in someone else''s folder');

  -- 3. The image is on a prompt now. Delete the small copy and try again.
  delete from storage.objects where name = me || '/' || img || '.thumb.jpg';
  perform pg_temp.expect_error(pg_temp.upload_stmt(me || '/' || img || '.thumb.jpg'),
    '42501', 'a small copy for an image already on a prompt');

  -- 4. Not as an image either, and not under a name that isn't a uuid.
  perform pg_temp.expect_error(pg_temp.upload_stmt(me || '/' || lonely || '.thumb.jpg'),
    '42501', 'an image uploaded under a small copy''s name');
  execute pg_temp.upload_stmt(me || '/notauuid.jpg');
  perform pg_temp.expect_error(pg_temp.upload_stmt(me || '/notauuid.thumb.jpg'),
    '42501', 'a small copy for an image whose name is not a uuid');
end;
$$;

-- 5. Allowances ---------------------------------------------------------------

do $$
declare
  me text := '22222222-2222-2222-2222-222222222222';
  ids text[] := array[]::text[];
  id text;
  i int;
begin
  perform set_config('test.uid', me, true);

  -- One image is already here from above, with no small copy. With no prompts
  -- the allowance is five. If small copies counted against it, the third of
  -- these images would already be refused.
  for i in 1..4 loop
    id := gen_random_uuid()::text;
    ids := ids || id;
    execute pg_temp.upload_stmt(me || '/' || id || '.jpg');
    execute pg_temp.upload_stmt(me || '/' || id || '.thumb.jpg');
  end loop;

  perform pg_temp.expect_error(pg_temp.upload_stmt(me || '/' || gen_random_uuid()::text || '.jpg'),
    '42501', 'a sixth image with no prompts');

  -- The fifth small copy fits.
  execute pg_temp.upload_stmt(me || '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.thumb.jpg');

  -- Free an image's place, but not a small copy's: the new image goes up, its
  -- small copy would be the sixth and is refused.
  delete from storage.objects where name = me || '/' || ids[1] || '.jpg';
  id := gen_random_uuid()::text;
  execute pg_temp.upload_stmt(me || '/' || id || '.jpg');
  perform pg_temp.expect_error(pg_temp.upload_stmt(me || '/' || id || '.thumb.jpg'),
    '42501', 'a sixth small copy with no prompts');
end;
$$;

-- 6. Not a creator ------------------------------------------------------------

reset role;
insert into storage.objects (bucket_id, name) values
  ('prompt-images', '33333333-3333-3333-3333-333333333333/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg');
set local role authenticated;

do $$
declare
  plain text := '33333333-3333-3333-3333-333333333333';
begin
  perform set_config('test.uid', plain, true);
  perform pg_temp.expect_error(
    pg_temp.upload_stmt(plain || '/cccccccc-cccc-4ccc-8ccc-cccccccccccc.thumb.jpg'),
    '42501', 'a non-creator uploading a small copy');
end;
$$;

rollback;

\echo 'prompt thumbnails: all assertions passed'
