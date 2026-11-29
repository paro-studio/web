-- Posting is for Paro creators, step 3 of invite-only posting.
--
-- Step 1 (20261122000000) added profiles.is_creator. Step 2 put the Apply page
-- in the app (build 12) and on the website, so nobody who can see a post form
-- is refused by this. From here the database decides, whatever the client:
--
--   new prompts           verified accounts: no daily limit, as before
--                         creators: 3 a day, as before
--                         everyone else: refused
--   prompt images         only creators and verified accounts can upload one
--   changing a picture    the same, so a revoked creator keeps their prompts,
--                         can fix the words and tags or delete them, but cannot
--                         put up a new image
--
-- Nothing else changes: likes, saves, follows, ratings, copying, avatars and
-- banners work for everyone as before, and existing prompts stay up.

-- ---------------------------------------------------------------------------
-- 1. Who may post
-- ---------------------------------------------------------------------------

-- Used by the storage policy below, which runs as the signed in user.
create or replace function public.can_post(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select verified or is_creator from public.profiles where id = uid), false);
$$;

revoke all on function public.can_post(uuid) from public, anon;
grant execute on function public.can_post(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. New prompts
-- ---------------------------------------------------------------------------

-- As in 20261007010000, with the creator check after the username check.
create or replace function public.check_prompt_upload_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  poster record;
  daily_upload_count integer;
  day_start timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('prompt_upload:' || new.user_id::text));

  select coalesce(verified, false) as verified, coalesce(is_creator, false) as is_creator, username
    into poster
  from public.profiles
  where id = new.user_id;

  if poster.username is null then
    raise exception 'Choose a username before posting.'
      using errcode = '23514';
  end if;

  if not (poster.verified or poster.is_creator) then
    raise exception 'Posting is for Paro creators. Apply to become one from the Create tab.'
      using errcode = '42501';
  end if;

  if poster.verified then
    return new;
  end if;

  day_start := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';

  select count(*) into daily_upload_count
  from public.prompt_uploads
  where user_id = new.user_id
    and created_at >= day_start;

  if daily_upload_count >= 3 then
    raise exception 'Daily prompt upload limit reached for unverified accounts (3 per day). Limit resets at midnight UTC.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Changing a prompt's picture
-- ---------------------------------------------------------------------------

-- Only for clients. The dashboard and the database's own jobs are untouched.
-- Not security definer: it has to see who is really making the change, and
-- can_post does the privileged lookup itself.
create or replace function public.check_prompt_image_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.image_url is distinct from old.image_url and not public.can_post(new.user_id) then
    raise exception 'Only Paro creators can change a prompt''s picture.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.check_prompt_image_change() from public, anon, authenticated;

drop trigger if exists check_prompt_image_change on public.prompts;
create trigger check_prompt_image_change
  before update of image_url on public.prompts
  for each row execute function public.check_prompt_image_change();

-- ---------------------------------------------------------------------------
-- 4. Uploading prompt images
-- ---------------------------------------------------------------------------

-- As in 20261021010000, plus the creator check, so nobody can fill storage
-- with images they could never post.
drop policy if exists "Users can upload own prompt images" on storage.objects;
create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and name ~ ('^' || (auth.uid())::text || '/[^/]+$')
    and public.can_post(auth.uid())
    and public.prompt_image_quota_ok()
    and not public.prompt_image_in_use(name)
  );
