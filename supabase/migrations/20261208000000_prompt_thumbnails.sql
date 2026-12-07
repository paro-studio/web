-- Small copies of prompt images, for cards.
--
-- Feed cards showed the full prompt image, up to 2048px and about 480KB on
-- average, in a card about 300px wide. The first page of the feed downloaded
-- around 24MB. Supabase only resizes on the fly on paid plans, so each image
-- now gets a small copy, stored next to it:
--
--   prompt-images/<user id>/<uuid>.jpg          the image, as before
--   prompt-images/<user id>/<uuid>.thumb.jpg    its small copy, about 640px
--
-- The name is always .thumb.jpg, whatever the image's type, so an app can work
-- out a card's address from the image's address without asking the database.
-- The real type comes from the upload's content type, as for avatars.
--
-- The rules:
--
--   1. A small copy can only be uploaded next to an image that exists, under
--      the same uuid, and only before that image is attached to a prompt. A
--      prompt is checked by moderate-prompt when it is posted or its image
--      changes, so the small copy is always there to be checked with it, and
--      cannot be swapped for another picture afterwards.
--   2. An image can no longer be uploaded under a .thumb.jpg name, so nobody
--      can place a small copy by uploading it as an image.
--   3. Small copies have their own allowance, the same size as the one for
--      images, and do not use up the images' one.
--
-- Deleting works as before: the owner can delete their own files, and the
-- apps and the functions that remove an image remove its small copy with it.

-- A small copy's name, split into the owner's folder and the image's uuid.
create or replace function public.prompt_thumb_parts(object_name text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select regexp_match(
    object_name,
    '^([0-9a-f-]{36})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.thumb\.jpg$'
  );
$$;

-- Images and small copies are counted apart, each against prompts plus five.
create or replace function public.prompt_image_quota_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*)
       from storage.objects o
      where o.bucket_id = 'prompt-images'
        and (storage.foldername(o.name))[1] = (auth.uid())::text
        and o.name !~ '\.thumb\.jpg$')
    <
    (select count(*)
       from public.prompts p
      where p.user_id = auth.uid()) + 5;
$$;

-- Whether the signed in user may upload this small copy: it is in their
-- folder, under the uuid of an image of theirs that no prompt uses yet, and
-- they are within their allowance. Security definer, like the checks above,
-- so it can see every file and prompt it needs to.
create or replace function public.prompt_thumb_upload_ok(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parts text[] := public.prompt_thumb_parts(object_name);
  image text;
begin
  if parts is null or parts[1] <> (auth.uid())::text then
    return false;
  end if;

  select o.name
    into image
    from storage.objects o
   where o.bucket_id = 'prompt-images'
     and o.name in (
       parts[1] || '/' || parts[2] || '.jpg',
       parts[1] || '/' || parts[2] || '.png',
       parts[1] || '/' || parts[2] || '.webp'
     )
   limit 1;

  if image is null or public.prompt_image_in_use(image) then
    return false;
  end if;

  return
    (select count(*)
       from storage.objects o
      where o.bucket_id = 'prompt-images'
        and (storage.foldername(o.name))[1] = (auth.uid())::text
        and o.name ~ '\.thumb\.jpg$')
    <
    (select count(*)
       from public.prompts p
      where p.user_id = auth.uid()) + 5;
end;
$$;

revoke all on function public.prompt_thumb_upload_ok(text) from public, anon;
grant execute on function public.prompt_thumb_upload_ok(text) to authenticated;

-- As in 20261129000000, plus: no image under a small copy's name.
drop policy if exists "Users can upload own prompt images" on storage.objects;
create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and name ~ ('^' || (auth.uid())::text || '/[^/]+$')
    and name !~ '\.thumb\.jpg$'
    and public.can_post(auth.uid())
    and public.prompt_image_quota_ok()
    and not public.prompt_image_in_use(name)
  );

drop policy if exists "Users can upload own prompt thumbnails" on storage.objects;
create policy "Users can upload own prompt thumbnails"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and public.can_post(auth.uid())
    and public.prompt_thumb_upload_ok(name)
  );
