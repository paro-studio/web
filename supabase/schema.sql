-- PARO Studio database schema
--
-- GENERATED FILE. Do not edit this by hand, your changes will be overwritten.
-- Built from supabase/migrations/ by `npm run db:schema`.
--
-- To change the schema, add a migration instead:
--   supabase migration new <name>
--   ...write your SQL...
--   npm run db:schema
-- See CONTRIBUTING.md.
--
-- Run this once against a fresh Supabase project to get a working local setup.
-- Supabase dashboard -> SQL Editor -> paste -> Run.
--
-- This creates structure only. It contains no data of any kind.

-- --------------------------------------------------------------------------
-- 20260101000000_initial_schema.sql
-- --------------------------------------------------------------------------

-- Baseline: the PARO Studio schema as it stood before migrations existed.
--
-- This is a checkpoint, not a change. It describes the database that was built
-- by hand in the Supabase SQL Editor over the life of the project, so that a
-- fresh project can be rebuilt from migrations alone.
--
-- Production already has all of this. It was marked applied with
-- `supabase migration repair --status applied 20260101000000` rather than run.
--
-- Some details are marked INFERRED. They were reconstructed from
-- src/services/supabase/database.types.ts and the live RLS policies rather than
-- dumped from the database, so defaults and constraints may differ slightly
-- from production.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row per user, created on first sign in. `id` matches auth.users.id.
create table if not exists public.profiles (
  id          uuid        primary key references auth.users (id) on delete cascade,
  username    text        unique,
  full_name   text,
  avatar_url  text,
  cover_url   text,
  bio         text,
  website     text,
  verified    boolean     not null default false,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create table if not exists public.prompts (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users (id) on delete cascade,
  title       text        not null,
  prompt      text        not null,
  image_url   text        not null,
  ai_tool     text        not null,
  tags        text[],
  view_count  integer     not null default 0,
  copy_count  integer     not null default 0,
  created_at  timestamptz not null default now(),
  -- Not a typo, and not consistent with anything else here. This is the only
  -- timestamp column in the database without a timezone. A later migration
  -- fixes it; this file records what production has.
  updated_at  timestamp   not null default now()
);

-- The uniqueness rules for likes, saves and follows live as named unique
-- indexes further down rather than inline here, because that is how production
-- has them.

create table if not exists public.likes (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  prompt_id  uuid        not null references public.prompts (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.saves (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  prompt_id  uuid        not null references public.prompts (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.follows (
  id           uuid        primary key default gen_random_uuid(),
  follower_id  uuid        not null references public.profiles (id) on delete cascade,
  following_id uuid        not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  constraint no_self_follow check (follower_id <> following_id)
);

-- Feedback submitted from /feedback. Write only from the app. You read these
-- in the Supabase dashboard, which is why there is no select policy below.
create table if not exists public.feedback (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users (id) on delete cascade,
  subject    text        not null,
  message    text        not null,
  created_at timestamptz not null default now()
);

-- Accuracy ratings (1-5 stars) submitted by users for prompts.
create table if not exists public.prompt_ratings (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  prompt_id  uuid        not null references public.prompts (id) on delete cascade,
  rating     smallint    not null check (rating >= 1 and rating <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- stops one user rating the same prompt twice.
  unique (user_id, prompt_id)
);

-- User reports submitted against prompts. Insert-only from the app; review in
-- the Supabase dashboard. The reason column is an enum-like text column
-- constrained to the values the UI surfaces.
create table if not exists public.prompt_reports (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users (id) on delete cascade,
  prompt_id  uuid        not null references public.prompts (id) on delete cascade,
  reason     text        not null check (reason in ('spam','misleading','inappropriate','copyright','other')),
  details    text,
  created_at timestamptz not null default now(),
  -- One report per user per prompt. If they already reported it, surface a
  -- friendly "already reported" message instead of a generic error.
  unique (user_id, prompt_id)
);

-- Indexes, as production actually has them. An earlier version of this file
-- also listed prompts_user_id, prompts_created_at, likes_prompt_id and
-- follows_following. Production has never had those. `supabase db diff` on
-- 2026-09-05 proved it, and they were removed here so this file describes the
-- database rather than the database somebody meant to build.
--
-- They are worth adding, and a later migration does exactly that. This one is
-- a checkpoint, not a wish list.
create index if not exists prompt_ratings_prompt_id_idx on public.prompt_ratings (prompt_id);
create index if not exists prompt_reports_prompt_id_idx on public.prompt_reports (prompt_id);

-- Named separately in production rather than declared inline on the tables
-- above, so they are reproduced with the names production uses. Renaming them
-- would show up as drift on every future diff.
create unique index if not exists likes_user_prompt_unique  on public.likes  (user_id, prompt_id);
create unique index if not exists saves_unique_user_prompt  on public.saves  (user_id, prompt_id);
create unique index if not exists follows_unique_user_pair  on public.follows (follower_id, following_id);

-- Production carries two identical unique constraints on profiles.username,
-- `profiles_username_key` from the inline `unique` above and this one added
-- later by hand. Both are real, so both are here. A later migration drops the
-- redundant one.
alter table public.profiles
  add constraint profiles_username_unique unique (username);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- View and copy counts are bumped by any viewer, not just the prompt owner.
-- The UPDATE policy on prompts only allows the owner to write, so these run
-- as security definer to bypass it. Without that, counters never increment.

create or replace function public.increment_view_count(prompt_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.prompts
     set view_count = view_count + 1
   where id = prompt_id;
$$;

create or replace function public.increment_copy_count(prompt_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.prompts
     set copy_count = copy_count + 1
   where id = prompt_id;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
--
-- RLS, and the column grants added by a later migration, are the only things
-- protecting this data. The anon key is public and ships in the client bundle,
-- so any table without RLS is readable and writable by anyone with a browser.
-- RLS decides which rows, the grants decide which columns. You need both.
-- Do not disable either.

alter table public.profiles       enable row level security;
alter table public.prompts        enable row level security;
alter table public.likes          enable row level security;
alter table public.saves          enable row level security;
alter table public.follows        enable row level security;
alter table public.feedback       enable row level security;
alter table public.prompt_ratings enable row level security;
alter table public.prompt_reports enable row level security;

-- profiles -------------------------------------------------------------------
-- Public read is deliberate: profiles are shown to signed-out visitors.
-- Never add a private column (email, phone) to this table.

create policy "Public profiles are viewable by everyone"
  on public.profiles for select
  using (true);

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- prompts --------------------------------------------------------------------

create policy "Public can read prompts"
  on public.prompts for select
  to anon, authenticated
  using (true);

create policy "Authenticated users can insert prompts"
  on public.prompts for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their own prompts"
  on public.prompts for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own prompts"
  on public.prompts for delete
  to authenticated
  using (auth.uid() = user_id);

-- likes ----------------------------------------------------------------------

create policy "Public can read likes"
  on public.likes for select
  using (true);

create policy "Users can insert their own likes"
  on public.likes for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can delete their own likes"
  on public.likes for delete
  to authenticated
  using (auth.uid() = user_id);

-- saves ----------------------------------------------------------------------
-- Saves are private. A user must not see what anyone else has saved.

create policy "Users can view their own saves"
  on public.saves for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can save prompts"
  on public.saves for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can delete their own saves"
  on public.saves for delete
  to authenticated
  using (auth.uid() = user_id);

-- follows --------------------------------------------------------------------
-- Read must be public. Follower counts are shown on profiles to signed-out
-- visitors, and a count query only sees rows RLS lets through. Scoping this
-- to the two parties made every follower count read 0 on other people's
-- profiles.

create policy "Public can read follows"
  on public.follows for select
  using (true);

create policy "Users can follow others"
  on public.follows for insert
  to authenticated
  with check (auth.uid() = follower_id);

create policy "Users can unfollow others"
  on public.follows for delete
  to authenticated
  using (auth.uid() = follower_id);

-- feedback -------------------------------------------------------------------
-- Insert only, and only for yourself. There is deliberately no select policy,
-- so nobody can read feedback through the API, not even their own. Read it in
-- the dashboard instead. Adding a select policy here would expose every
-- submission to anyone holding the anon key, which is everyone.

create policy "Users can submit feedback"
  on public.feedback for insert
  to authenticated
  with check (auth.uid() = user_id);

-- prompt_ratings -------------------------------------------------------------
-- Anyone can read ratings, but users can only insert, update, or delete their own.

create policy "Public can read prompt ratings"
  on public.prompt_ratings for select
  using (true);

create policy "Users can rate prompts"
  on public.prompt_ratings for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their own prompt ratings"
  on public.prompt_ratings for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own prompt ratings"
  on public.prompt_ratings for delete
  to authenticated
  using (auth.uid() = user_id);

-- prompt_reports -------------------------------------------------------------
-- Insert only, same philosophy as feedback: nobody can read reports through the
-- API. Review them in the Supabase dashboard.

create policy "Users can submit reports"
  on public.prompt_reports for insert
  to authenticated
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------
--
-- All three buckets are public read. Files are laid out as {user_id}/{file},
-- and the policies use the first path segment to decide ownership.

insert into storage.buckets (id, name, public)
values
  ('avatars',       'avatars',       true),
  ('banners',       'banners',       true),
  ('prompt-images', 'prompt-images', true)
on conflict (id) do nothing;

-- avatars --------------------------------------------------------------------

create policy "Public read avatars"
  on storage.objects for select
  using (bucket_id = 'avatars');

create policy "Users can upload own avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users can update own avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users can delete own avatar"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

-- banners --------------------------------------------------------------------

create policy "Public read banners"
  on storage.objects for select
  using (bucket_id = 'banners');

create policy "Users can upload own banner"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'banners'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users can update own banner"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'banners'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "Users can delete own banner"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'banners'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

-- prompt-images --------------------------------------------------------------
-- The folder check on insert matters. Without it any signed-in user can write
-- arbitrary files anywhere in the bucket, including into another user's folder.

create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

create policy "Users can view own prompt images"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'prompt-images'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

create policy "Users can delete own prompt images"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'prompt-images'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

-- --------------------------------------------------------------------------
-- 20260905000000_lock_down_privileged_columns.sql
-- --------------------------------------------------------------------------

-- Lock down privileged columns and storage buckets.
--
-- Fixes three issues where the client, holding only the public anon key, could
-- write things the app never intended it to write.
--
--   1. profiles.verified          a user could grant themselves a verified badge
--   2. prompts.view_count         a user could inflate their own trending rank
--      prompts.copy_count
--   3. storage buckets            no server side size or MIME limit, so the
--                                 JS checks in services/supabase/storage.ts
--                                 could be skipped entirely
--
-- Safe to run more than once.
--
-- Why this is written as revoke-then-grant rather than a column level revoke:
-- Supabase grants `anon` and `authenticated` table level INSERT and UPDATE on
-- everything in `public` by default. Postgres will not let a column level
-- revoke punch a hole in a table level grant. From the REVOKE docs: "if a role
-- has been granted privileges on a table, then revoking the same privileges
-- from individual columns will have no effect." It does not error, it silently
-- does nothing. The only way to restrict columns is to drop the table level
-- grant and re-grant column by column, which is what happens below.

-- ---------------------------------------------------------------------------
-- profiles.verified
-- ---------------------------------------------------------------------------
--
-- `verified` is now writable only by the service role and by anything running
-- as the table owner. Set a badge from the dashboard:
--   update public.profiles set verified = true where username = 'someone';

revoke insert, update on public.profiles from anon, authenticated;

grant insert (id, username, full_name, avatar_url, cover_url, bio, website,
              created_at, updated_at)
  on public.profiles to anon, authenticated;

-- `id` is deliberately absent. It is the primary key, it references
-- auth.users, and every profiles RLS policy keys off it.
grant update (username, full_name, avatar_url, cover_url, bio, website,
              updated_at)
  on public.profiles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- prompts.view_count and prompts.copy_count
-- ---------------------------------------------------------------------------
--
-- These stay writable through increment_view_count and increment_copy_count,
-- which are security definer and run as the function owner, so they are not
-- affected by the grants below. App code only ever reads these columns.

revoke insert, update on public.prompts from anon, authenticated;

grant insert (id, user_id, title, prompt, image_url, ai_tool, tags,
              created_at, updated_at)
  on public.prompts to anon, authenticated;

-- `user_id` is deliberately absent, so a prompt cannot change hands.
grant update (title, prompt, image_url, ai_tool, tags, updated_at)
  on public.prompts to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage limits
-- ---------------------------------------------------------------------------
--
-- These mirror the client side checks in src/services/supabase/storage.ts.
-- The anon key is public, so the client checks are a convenience for honest
-- users, not a control. Keep the two in sync when either changes.

update storage.buckets
   set file_size_limit   = 2097152,  -- 2 MB
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';

update storage.buckets
   set file_size_limit   = 5242880,  -- 5 MB
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'banners';

update storage.buckets
   set file_size_limit   = 3145728,  -- 3 MB
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'prompt-images';

-- ---------------------------------------------------------------------------
-- Verify
-- ---------------------------------------------------------------------------
--
-- Run this after. Every column in the first row must come back false, and the
-- three buckets must come back with a limit and a MIME list.
--
--   select
--     has_column_privilege('authenticated', 'public.profiles', 'verified',   'INSERT') as ins_verified_auth,
--     has_column_privilege('authenticated', 'public.profiles', 'verified',   'UPDATE') as upd_verified_auth,
--     has_column_privilege('anon',          'public.profiles', 'verified',   'INSERT') as ins_verified_anon,
--     has_column_privilege('authenticated', 'public.prompts',  'view_count', 'UPDATE') as upd_views_auth,
--     has_column_privilege('authenticated', 'public.prompts',  'copy_count', 'UPDATE') as upd_copies_auth;
--
--   select id, file_size_limit, allowed_mime_types from storage.buckets;
--
-- Then smoke test the app, since these are the flows the grants above touch:
--   1. sign in with a brand new account and complete the profile
--   2. edit an existing profile, name, bio, avatar, banner
--   3. create a prompt with an image, then edit it
--   4. copy a prompt, reload, confirm the counter still moved

-- --------------------------------------------------------------------------
-- 20260905120000_add_indexes_and_column_constraints.sql
-- --------------------------------------------------------------------------

-- Fixes three defects found by diffing production against the migrations on
-- 2026-09-05, plus the two length caps left over from the September audit.
--
-- Nothing here is a schema redesign. Each item is something the database
-- already should have had and did not.

-- ---------------------------------------------------------------------------
-- Missing indexes
-- ---------------------------------------------------------------------------
--
-- The app filters and sorts on these constantly and production has never had
-- an index on any of them. Every one of these queries is a sequential scan
-- today. It does not hurt yet because the tables are small, and it gets
-- linearly worse with every prompt added.
--
-- Plain `create index`, not `concurrently`: concurrently cannot run inside a
-- transaction and these tables are small enough that the lock is momentary.
-- Revisit if the tables ever get large.

-- The feed's main query: order by created_at desc.
create index if not exists prompts_created_at_idx on public.prompts (created_at desc);

-- Profile pages, and "my prompts".
create index if not exists prompts_user_id_idx on public.prompts (user_id);

-- Like counts are read per prompt. This is also the FK target for the cascade
-- when a prompt is deleted, so without it deleting one prompt scans the whole
-- likes table.
create index if not exists likes_prompt_id_idx on public.likes (prompt_id);

-- Follower counts on a profile. The existing follows_unique_user_pair index
-- covers follower_id as its leading column, but nothing covers following_id.
create index if not exists follows_following_id_idx on public.follows (following_id);

-- Deliberately not adding saves (user_id). saves_unique_user_prompt is already
-- (user_id, prompt_id), and Postgres can use a leading column on its own, so a
-- separate index would be dead weight.

-- ---------------------------------------------------------------------------
-- prompts.updated_at: timestamp -> timestamptz
-- ---------------------------------------------------------------------------
--
-- This is the only timestamp column in the database without a timezone. Every
-- other created_at and updated_at is timestamptz.
--
-- The app writes new Date().toISOString(), which ends in Z. Postgres parsed
-- that, discarded the offset and stored the UTC wall clock. So the values are
-- correct UTC readings that are simply not labelled as such, which is why the
-- `using` clause below reads them as UTC. Without it Postgres would interpret
-- them in the server timezone and silently shift every row.

alter table public.prompts
  alter column updated_at type timestamptz
  using updated_at at time zone 'UTC';

-- ---------------------------------------------------------------------------
-- Duplicate unique constraint on profiles.username
-- ---------------------------------------------------------------------------
--
-- Production carries two identical unique constraints on the same column:
-- profiles_username_key, created by the inline `unique` on the table, and
-- profiles_username_unique, added by hand later. Both are enforced on every
-- insert and update, for one rule.
--
-- Dropping the hand added one. profiles_username_key stays, so uniqueness is
-- unchanged.

alter table public.profiles
  drop constraint if exists profiles_username_unique;

-- ---------------------------------------------------------------------------
-- Length caps on free text
-- ---------------------------------------------------------------------------
--
-- feedback.message, feedback.subject and prompt_reports.details had no limit
-- at all. The anon key is public, so the form is not a control: anyone could
-- post a multi-megabyte string straight to the API, repeatedly.
--
-- The limits are set above what the UI allows, so they act as an abuse
-- backstop rather than a second copy of the form's validation. The form caps
-- subject at 200 and message at 5000, and the report dialog caps details at
-- 500.
--
-- `not valid` skips the check against existing rows. New and updated rows are
-- still checked. The tables should have nothing near these limits, but a
-- migration that fails on old data is worse than one that starts from here.

alter table public.feedback
  add constraint feedback_subject_length check (char_length(subject) <= 500) not valid;

alter table public.feedback
  add constraint feedback_message_length check (char_length(message) <= 10000) not valid;

alter table public.prompt_reports
  add constraint prompt_reports_details_length check (char_length(details) <= 2000) not valid;

-- Turn the checks into full constraints if the existing rows pass, which they
-- should. Wrapped so an unexpectedly long historic row leaves the constraint
-- in place for new writes rather than failing the whole migration.
do $$
begin
  alter table public.feedback validate constraint feedback_subject_length;
  alter table public.feedback validate constraint feedback_message_length;
  alter table public.prompt_reports validate constraint prompt_reports_details_length;
exception
  when check_violation then
    raise notice 'Existing rows exceed the new length limits. Constraints are active for new writes but not validated against history.';
end
$$;

-- --------------------------------------------------------------------------
-- 20260907000000_standardize_foreign_keys_and_updated_at_triggers.sql
-- --------------------------------------------------------------------------

-- Standardise foreign keys and add an updated_at trigger.
--
-- Addresses two schema inconsistencies that make the data model harder to
-- reason about (issue #106):
--
--   1. Foreign keys pointed at two different tables: profiles, prompts,
--      feedback, and prompt_reports referenced auth.users, while likes, saves,
--      follows, and prompt_ratings referenced public.profiles.
--
--      Convention applied: public.profiles.id is the single bridge to
--      auth.users (id). All other public tables reference public.profiles (id)
--      on delete cascade. This keeps foreign keys within the public schema,
--      allows PostgREST relationship discovery/embeds, and simplifies cascade
--      deletion on account deletion.
--
--   2. No triggers existed for updated_at. Callers wrote it by hand on the
--      client, risking clock drift and stale timestamps on missed write paths.
--      A database trigger now maintains updated_at on public.profiles,
--      public.prompts, and public.prompt_ratings.

-- ---------------------------------------------------------------------------
-- Standardise foreign keys to public.profiles
-- ---------------------------------------------------------------------------

alter table public.prompts
  drop constraint if exists prompts_user_id_fkey,
  add constraint prompts_user_id_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.feedback
  drop constraint if exists feedback_user_id_fkey,
  add constraint feedback_user_id_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade;

alter table public.prompt_reports
  drop constraint if exists prompt_reports_user_id_fkey,
  add constraint prompt_reports_user_id_fkey
    foreign key (user_id) references public.profiles (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- updated_at trigger function and triggers
-- ---------------------------------------------------------------------------

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.handle_updated_at();

drop trigger if exists set_prompts_updated_at on public.prompts;
create trigger set_prompts_updated_at
  before update on public.prompts
  for each row
  execute function public.handle_updated_at();

drop trigger if exists set_prompt_ratings_updated_at on public.prompt_ratings;
create trigger set_prompt_ratings_updated_at
  before update on public.prompt_ratings
  for each row
  execute function public.handle_updated_at();

-- --------------------------------------------------------------------------
-- 20260908000000_add_prompt_upload_limit.sql
-- --------------------------------------------------------------------------

-- Enforce daily upload limit of 3 prompts for unverified accounts
-- Tracks prompt uploads persistently across prompt deletions.

-- ---------------------------------------------------------------------------
-- prompt_uploads table & index
-- ---------------------------------------------------------------------------

create table if not exists public.prompt_uploads (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  prompt_id  uuid        references public.prompts (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists prompt_uploads_user_created_idx
  on public.prompt_uploads (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Functions & Triggers
-- ---------------------------------------------------------------------------

-- Daily prompt upload limit enforcement for unverified accounts (max 3 uploads/day, resets at midnight UTC)
create or replace function public.check_prompt_upload_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_verified boolean;
  daily_upload_count integer;
  day_start timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('prompt_upload:' || new.user_id::text));

  select coalesce(verified, false) into is_verified
  from public.profiles
  where id = new.user_id;

  if is_verified is true then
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

-- Log prompt upload into prompt_uploads audit table on new prompt creation
create or replace function public.log_prompt_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.prompt_uploads (user_id, prompt_id, created_at)
  values (new.user_id, new.id, coalesce(new.created_at, now()));
  return new;
end;
$$;

create trigger check_prompt_upload_limit_trigger
  before insert on public.prompts
  for each row
  execute function public.check_prompt_upload_limit();

create trigger log_prompt_upload_trigger
  after insert on public.prompts
  for each row
  execute function public.log_prompt_upload();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.prompt_uploads enable row level security;

-- Users can view their own upload logs to check daily limits.
-- Writes are handled exclusively by the log_prompt_upload trigger (SECURITY DEFINER),
-- so no insert policy is needed.
create policy "Users can view their own prompt uploads"
  on public.prompt_uploads for select
  to authenticated
  using (auth.uid() = user_id);

-- --------------------------------------------------------------------------
-- 20260915120000_throttle_prompt_counters.sql
-- --------------------------------------------------------------------------

-- Throttle the view and copy counters.
--
-- increment_view_count and increment_copy_count are security definer so any
-- viewer can bump a prompt's counters. They also had no identity check and no
-- limit, so anyone holding the public anon key could call them in a loop and
-- push any prompt up the trending feed, which sorts on view_count.
--
-- The column lockdown in 20260905000000 stops direct writes to the counters.
-- This closes the other path, the functions themselves.
--
-- Rules:
--
--   Copies  count only for signed in users, once per user per prompt per 24
--           hours. The UI already sends signed out users to sign in before
--           copying, so an anonymous copy call is ignored.
--
--   Views   signed in: once per user per prompt per 30 minutes.
--           signed out: once per visitor IP per prompt per 30 minutes, and no
--           more than 30 signed out views per prompt per hour in total. The IP
--           comes from a request header, which is best effort, so the hourly
--           cap is what bounds inflation if the header is ever spoofed.
--
-- The 30 minute view window matches the client side dedupe in
-- src/lib/viewTracking.ts, so honest visitors are counted exactly as before.
--
-- Signatures are unchanged, (prompt_id uuid) returns void, so the app needs no
-- change and existing grants carry over.

-- ---------------------------------------------------------------------------
-- Counter events
-- ---------------------------------------------------------------------------
--
-- One row per actor per prompt per kind. counted_at moves forward each time the
-- actor is counted again, so the table stays small.
--
-- actor is 'u:<user id>' for signed in callers and 'ip:<md5 of the IP>' for
-- signed out ones. The IP is hashed so raw addresses are never stored.

create table if not exists public.prompt_counter_events (
  prompt_id  uuid        not null references public.prompts (id) on delete cascade,
  kind       text        not null check (kind in ('view', 'copy')),
  actor      text        not null,
  counted_at timestamptz not null default now(),
  primary key (prompt_id, kind, actor)
);

create index if not exists prompt_counter_events_counted_at_idx
  on public.prompt_counter_events (counted_at);

-- Only the two functions below touch this table. RLS on with no policies, plus
-- no table privileges for the API roles, means clients can neither read nor
-- write it.
alter table public.prompt_counter_events enable row level security;

revoke all on public.prompt_counter_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared logic
-- ---------------------------------------------------------------------------
--
-- Returns true when this call should be counted, and records it. The insert
-- and the window check are one statement, so two simultaneous calls from the
-- same actor cannot both be counted.

create or replace function public.claim_prompt_counter(
  target_prompt uuid,
  counter_kind  text,
  counter_actor text,
  counter_window interval
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed boolean;
begin
  insert into public.prompt_counter_events as e (prompt_id, kind, actor, counted_at)
  values (target_prompt, counter_kind, counter_actor, now())
  on conflict (prompt_id, kind, actor) do update
    set counted_at = now()
    where e.counted_at < now() - counter_window
  returning true into claimed;

  -- Occasionally drop rows too old to affect any window, so the table does not
  -- grow without bound. Cheap enough to do inline at this traffic.
  if random() < 0.01 then
    delete from public.prompt_counter_events
     where counted_at < now() - interval '2 days';
  end if;

  return coalesce(claimed, false);
end;
$$;

-- Internal helper. Nothing outside the two counter functions should call it.
revoke all on function public.claim_prompt_counter(uuid, text, text, interval)
  from public, anon, authenticated;

-- The caller's identity: their user id when signed in, otherwise a hash of the
-- client IP PostgREST passes through. Falls back to 'ip:unknown' when there is
-- no header, which then shares one bucket and the hourly cap.
create or replace function public.prompt_counter_actor()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  headers json;
  ip text;
begin
  if uid is not null then
    return 'u:' || uid::text;
  end if;

  begin
    headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    headers := null;
  end;

  ip := trim(split_part(coalesce(headers ->> 'x-forwarded-for', headers ->> 'x-real-ip', ''), ',', 1));

  if ip = '' then
    return 'ip:unknown';
  end if;

  return 'ip:' || md5(ip);
end;
$$;

revoke all on function public.prompt_counter_actor()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The counters
-- ---------------------------------------------------------------------------

create or replace function public.increment_view_count(prompt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := increment_view_count.prompt_id;
  actor text;
  recent_anonymous integer;
begin
  if not exists (select 1 from public.prompts p where p.id = target) then
    return;
  end if;

  actor := public.prompt_counter_actor();

  if actor like 'ip:%' then
    select count(*) into recent_anonymous
      from public.prompt_counter_events e
     where e.prompt_id = target
       and e.kind = 'view'
       and e.actor like 'ip:%'
       and e.counted_at > now() - interval '1 hour';

    if recent_anonymous >= 30 then
      return;
    end if;
  end if;

  if public.claim_prompt_counter(target, 'view', actor, interval '30 minutes') then
    update public.prompts p
       set view_count = p.view_count + 1
     where p.id = target;
  end if;
end;
$$;

create or replace function public.increment_copy_count(prompt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := increment_copy_count.prompt_id;
  uid uuid := auth.uid();
begin
  if uid is null then
    return;
  end if;

  if not exists (select 1 from public.prompts p where p.id = target) then
    return;
  end if;

  if public.claim_prompt_counter(target, 'copy', 'u:' || uid::text, interval '24 hours') then
    update public.prompts p
       set copy_count = p.copy_count + 1
     where p.id = target;
  end if;
end;
$$;

-- --------------------------------------------------------------------------
-- 20260922120000_stop_clients_setting_created_at.sql
-- --------------------------------------------------------------------------

-- Stop clients choosing created_at on prompts and profiles.
--
-- created_at was in the column insert grants from 20260905000000, so anyone
-- calling the API could pick it. Two things trusted that value:
--
--   1. The daily upload limit. log_prompt_upload logged each upload with
--      coalesce(new.created_at, now()), and check_prompt_upload_limit only
--      counts uploads since midnight UTC. A prompt dated last year was logged
--      as last year and never counted, so the 3 per day limit could be skipped
--      entirely.
--   2. The Newest feed, which orders by created_at. A prompt dated 2099 stayed
--      at the top forever.
--
-- The app never sends created_at. The column default fills it in, so nothing
-- in the client changes.
--
-- Same revoke then grant pattern as 20260905000000. A column level revoke does
-- nothing while a table level grant exists, and revoking the table privilege
-- also drops the column ones, so the remaining columns are granted back one by
-- one. The lists below are the previous ones minus created_at.

revoke insert on public.prompts from anon, authenticated;

grant insert (id, user_id, title, prompt, image_url, ai_tool, tags, updated_at)
  on public.prompts to anon, authenticated;

revoke insert on public.profiles from anon, authenticated;

grant insert (id, username, full_name, avatar_url, cover_url, bio, website,
              updated_at)
  on public.profiles to anon, authenticated;

-- Log the upload at the moment it happened, whatever the row says. Anything
-- running as the table owner, like the service role, can still set
-- created_at, and that must not be able to slip past the limit either.
create or replace function public.log_prompt_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.prompt_uploads (user_id, prompt_id, created_at)
  values (new.user_id, new.id, now());
  return new;
end;
$$;

-- --------------------------------------------------------------------------
-- 20260922120100_check_profile_fields.sql
-- --------------------------------------------------------------------------

-- Enforce profile field rules in the database, not just in the forms.
--
-- The anon key is public, so the forms in CompleteProfile.tsx and Settings.tsx
-- are a convenience, not a control. Before this, the API accepted:
--
--   username    anything unique. Case, spaces and lookalike letters made room
--               for impersonation: "Akshat", "akshat " or "аkshat" with a
--               Cyrillic а were all distinct from "akshat"
--   avatar_url  any URL. Avatars load on profiles, prompt pages and Top
--   cover_url   Creators, so pointing one at your own server logs the IP of
--               everyone who views them, with content we cannot moderate
--   website     any string, including javascript: links. Not shown anywhere
--               yet, locked down before it ever is
--   full_name   no length limit
--   bio
--
-- Limits sit above what the forms allow, so they are a backstop rather than a
-- second copy of form validation. Every existing row already passes, checked
-- against production on 2026-09-22.
--
-- Image URLs must be a file in the user's own folder in our storage bucket, or
-- for avatars a Google profile photo, which is what a first sign in copies over.
-- The host is matched as any *.supabase.co so contributors' own projects work.
-- That still allows a file in someone else's Supabase project laid out the same
-- way. Pinning the exact project host would close that too, but would need the
-- host inside the migration.

alter table public.profiles
  add constraint profiles_username_format
    check (username ~ '^[a-z0-9_]{3,30}$') not valid,
  add constraint profiles_full_name_length
    check (char_length(full_name) <= 100) not valid,
  add constraint profiles_bio_length
    check (char_length(bio) <= 500) not valid,
  add constraint profiles_website_format
    check (website ~ '^https?://' and char_length(website) <= 200) not valid,
  add constraint profiles_avatar_url_source
    check (
      avatar_url ~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/'
                    || id::text || '/[^/?#]+(\?[^#]*)?$')
      or avatar_url ~ '^https://lh[0-9]\.googleusercontent\.com/'
    ) not valid,
  add constraint profiles_cover_url_source
    check (
      cover_url ~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/banners/'
                   || id::text || '/[^/?#]+(\?[^#]*)?$')
    ) not valid;

-- Same approach as 20260905120000: validate against existing rows, and if any
-- old row unexpectedly fails, keep the constraints for new writes rather than
-- failing the whole migration.
do $$
begin
  alter table public.profiles validate constraint profiles_username_format;
  alter table public.profiles validate constraint profiles_full_name_length;
  alter table public.profiles validate constraint profiles_bio_length;
  alter table public.profiles validate constraint profiles_website_format;
  alter table public.profiles validate constraint profiles_avatar_url_source;
  alter table public.profiles validate constraint profiles_cover_url_source;
exception
  when check_violation then
    raise notice 'Existing profiles break the new rules. Constraints are active for new writes but not validated against history.';
end
$$;

-- --------------------------------------------------------------------------
-- 20260922120200_limit_storage_uploads.sql
-- --------------------------------------------------------------------------

-- Limit what signed in users can put in the storage buckets.
--
-- The upload policies only checked that a file went into the user's own
-- folder. Nothing checked the file name or how many files there were, so any
-- signed in user could upload as many images as they liked to all three
-- buckets, and all three are public. That is free image hosting, and on the
-- free plan's 1 GB it is enough for one person to fill storage and break
-- uploads for everyone.
--
--   avatars, banners   the app only ever writes {user_id}/avatar.jpg and
--                      {user_id}/banner.jpg, overwriting in place. Those are
--                      now the only names allowed
--   prompt-images      each file belongs to a prompt, so a user may hold at
--                      most as many files as they have prompts, plus a small
--                      allowance for an upload whose prompt is still being
--                      saved, or an edit whose old image is not yet deleted
--
-- Checked against production on 2026-09-22: avatars and banners only contain
-- those two names, and no user has more than one prompt image beyond their
-- prompt count.
--
-- These replace the policies from 20260101000000 of the same names. Only the
-- insert and update checks change. Read and delete stay as they were.

-- avatars --------------------------------------------------------------------

drop policy if exists "Users can upload own avatar" on storage.objects;
create policy "Users can upload own avatar"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and name = (auth.uid())::text || '/avatar.jpg'
  );

drop policy if exists "Users can update own avatar" on storage.objects;
create policy "Users can update own avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'avatars'
    and name = (auth.uid())::text || '/avatar.jpg'
  );

-- banners --------------------------------------------------------------------

drop policy if exists "Users can upload own banner" on storage.objects;
create policy "Users can upload own banner"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'banners'
    and name = (auth.uid())::text || '/banner.jpg'
  );

drop policy if exists "Users can update own banner" on storage.objects;
create policy "Users can update own banner"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'banners'
    and (auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'banners'
    and name = (auth.uid())::text || '/banner.jpg'
  );

-- prompt-images --------------------------------------------------------------

-- True while the caller holds fewer prompt images than their prompt count plus
-- five. Security definer so it can count every file in the folder, not just the
-- ones the caller's own read policy would show.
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
        and (storage.foldername(o.name))[1] = (auth.uid())::text)
    <
    (select count(*)
       from public.prompts p
      where p.user_id = auth.uid()) + 5;
$$;

revoke all on function public.prompt_image_quota_ok() from public, anon;
grant execute on function public.prompt_image_quota_ok() to authenticated;

drop policy if exists "Users can upload own prompt images" on storage.objects;
create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and (storage.foldername(name))[1] = (auth.uid())::text
    and public.prompt_image_quota_ok()
  );

-- --------------------------------------------------------------------------
-- 20260922130000_hide_prompt_text_from_signed_out.sql
-- --------------------------------------------------------------------------

-- Make the prompt text sign in only (issue #79).
--
-- The product rule is that you get a prompt by signing in and copying it. The
-- app hid the text on screen, but the anon role could read prompts.prompt, so
-- anyone could pull every prompt from the API, or GraphQL, or simply from the
-- feed's own requests, without an account.
--
-- anon keeps every other column, so signed out visitors can still browse the
-- feed and open prompt pages. Signed in users keep full read. The app now lists
-- its columns explicitly and only asks for `prompt` when signed in, see
-- src/services/supabase/prompts.ts. It has to: once anon lacks a column, a
-- signed out select('*') on prompts fails outright rather than skipping it.
--
-- Same revoke then grant pattern as 20260905000000. A column level revoke does
-- nothing while a table level grant exists, and revoking the table privilege
-- also drops the column ones, so the allowed columns are granted back one by
-- one. pg_graphql follows these privileges, so the GraphQL endpoint stops
-- exposing the column to anon as well.
--
-- A new column on prompts is not readable by anon until it is added here. That
-- is deliberate: new prompt data stays private unless someone decides otherwise.

revoke select on public.prompts from anon;

grant select (id, user_id, title, image_url, ai_tool, tags, view_count,
              copy_count, created_at, updated_at)
  on public.prompts to anon;

-- --------------------------------------------------------------------------
-- 20260922140000_check_prompt_image_url.sql
-- --------------------------------------------------------------------------

-- Only accept prompt images from our own storage (issue #135).
--
-- The app uploads the image to the prompt-images bucket and saves its public
-- URL, but the API accepted any URL. Prompt images load for everyone who
-- scrolls the feed, so pointing one at your own server logged the IP of every
-- visitor, let you swap the picture later with nothing on our side noticing,
-- and skipped the type, size and count limits on uploads.
--
-- The URL now has to be a file in the uploader's own folder of the
-- prompt-images bucket, the same shape as the avatar and banner rules in
-- 20260922120100: https://<project>.supabase.co/storage/v1/object/public/
-- prompt-images/<user_id>/<file>. Every existing prompt already matches,
-- checked against production on 2026-09-22.
--
-- This is a trigger rather than a check constraint so it applies to the API
-- roles only. The SQL editor and the service role can already write anything,
-- so checking them protects nothing, and it lets supabase/seed.sql keep its
-- placeholder images, which it cannot upload from SQL. The function is security
-- invoker on purpose: current_user has to be the caller, not the owner.

create or replace function public.check_prompt_image_url()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.image_url !~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/prompt-images/'
                       || new.user_id::text || '/[^/?#]+(\?[^#]*)?$') then
    raise exception 'Prompt images must be uploaded through the app.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger check_prompt_image_url_trigger
  before insert or update of image_url, user_id on public.prompts
  for each row
  execute function public.check_prompt_image_url();

-- --------------------------------------------------------------------------
-- 20260922150000_add_search_and_tag_indexes.sql
-- --------------------------------------------------------------------------

-- Full-text search and tag indexes for prompts
--
-- Adds a generated tsvector column over title and tags with a GIN index,
-- plus a GIN index on prompts.tags for fast array filtering.
--
-- Both database search and tag filtering currently perform sequential full scans.
-- GIN indexes allow Postgres to use Bitmap Index Scans for text search and tag
-- containment/overlap queries.

-- ---------------------------------------------------------------------------
-- Generated tsvector column and GIN index for full-text search
-- ---------------------------------------------------------------------------
--
-- Stored tsvector generated over title and tags using the english config.
-- Prompt text is left out: signed out users cannot read it, and the column
-- would expose its words to them.
-- In Postgres, specifying 'english'::regconfig ensures the expression is
-- immutable and valid for GENERATED ALWAYS AS (...) STORED.
--
-- fts is read-only and maintained automatically by Postgres on inserts and
-- updates. Users cannot insert into or update this column directly.

create or replace function public.immutable_array_to_string(arr text[], sep text)
returns text
language sql
immutable
set search_path = ''
as $$
  select array_to_string(arr, sep);
$$;

alter table public.prompts
  add column if not exists fts tsvector
  generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(public.immutable_array_to_string(tags, ' '), ''))
  ) stored;

create index if not exists prompts_fts_idx on public.prompts using gin (fts);

grant select (fts) on public.prompts to anon;

-- ---------------------------------------------------------------------------
-- GIN index on tags array
-- ---------------------------------------------------------------------------
--
-- prompts.tags is text[]. The default GIN operator class (array_ops) supports
-- containment (@>) and overlap (&&) operators without requiring any extension.

create index if not exists prompts_tags_idx on public.prompts using gin (tags);

-- --------------------------------------------------------------------------
-- 20260925000000_denormalized_counters_and_triggers.sql
-- --------------------------------------------------------------------------

-- Denormalized counters and triggers for likes, follows, and ratings.
--
-- Replaces client-side reduction / unbounded relational scans with
-- database-maintained counter columns on prompts and profiles.

-- 1. Add counter columns
alter table public.prompts add column if not exists like_count integer not null default 0;
alter table public.prompts add column if not exists rating_count integer not null default 0;
alter table public.prompts add column if not exists rating_average numeric(3, 2) default null;

alter table public.profiles add column if not exists follower_count integer not null default 0;
alter table public.profiles add column if not exists following_count integer not null default 0;

-- Allow anon to read the new denormalized counter columns on prompts
grant select (like_count, rating_count, rating_average) on public.prompts to anon;

-- 2. Keep prompt like_count synchronized with public.likes
create or replace function public.handle_like_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.prompts
    set like_count = like_count + 1
    where id = NEW.prompt_id;
    return NEW;
  elsif (tg_op = 'DELETE') then
    update public.prompts
    set like_count = greatest(like_count - 1, 0)
    where id = OLD.prompt_id;
    return OLD;
  end if;
  return null;
end;
$$;

drop trigger if exists on_like_count_change on public.likes;
create trigger on_like_count_change
  after insert or delete on public.likes
  for each row execute function public.handle_like_count();

-- 3. Keep profile follower_count and following_count synchronized with public.follows
create or replace function public.handle_follow_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.profiles
    set follower_count = follower_count + 1
    where id = NEW.following_id;

    update public.profiles
    set following_count = following_count + 1
    where id = NEW.follower_id;
    return NEW;
  elsif (tg_op = 'DELETE') then
    update public.profiles
    set follower_count = greatest(follower_count - 1, 0)
    where id = OLD.following_id;

    update public.profiles
    set following_count = greatest(following_count - 1, 0)
    where id = OLD.follower_id;
    return OLD;
  end if;
  return null;
end;
$$;

drop trigger if exists on_follow_count_change on public.follows;
create trigger on_follow_count_change
  after insert or delete on public.follows
  for each row execute function public.handle_follow_count();

-- 4. Keep prompt rating_count and rating_average synchronized with public.prompt_ratings
create or replace function public.handle_prompt_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.prompts
    set
      rating_count = rating_count + 1,
      rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings where prompt_id = NEW.prompt_id)
    where id = NEW.prompt_id;
    return NEW;
  elsif (tg_op = 'UPDATE') then
    update public.prompts
    set
      rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings where prompt_id = NEW.prompt_id)
    where id = NEW.prompt_id;
    return NEW;
  elsif (tg_op = 'DELETE') then
    update public.prompts
    set
      rating_count = greatest(rating_count - 1, 0),
      rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings where prompt_id = OLD.prompt_id)
    where id = OLD.prompt_id;
    return OLD;
  end if;
  return null;
end;
$$;

drop trigger if exists on_prompt_rating_change on public.prompt_ratings;
create trigger on_prompt_rating_change
  after insert or update or delete on public.prompt_ratings
  for each row execute function public.handle_prompt_rating();

-- 5. Backfill existing counts from existing data
update public.prompts p
set like_count = coalesce((select count(*) from public.likes l where l.prompt_id = p.id), 0),
    rating_count = coalesce((select count(*) from public.prompt_ratings pr where pr.prompt_id = p.id), 0),
    rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings pr where pr.prompt_id = p.id);

update public.profiles pr
set follower_count = coalesce((select count(*) from public.follows f where f.following_id = pr.id), 0),
    following_count = coalesce((select count(*) from public.follows f where f.follower_id = pr.id), 0);

-- --------------------------------------------------------------------------
-- 20261003000000_user_reports_and_blocks.sql
-- --------------------------------------------------------------------------

-- Report a user and block a user.
--
-- Google Play expects an app where people post to offer both: a way to report
-- a person, not only a single prompt, and a way to stop seeing someone. Until
-- now only prompts could be reported (prompt_reports) and nobody could be
-- blocked. The Android app is the first client; the website can follow.
--
-- user_reports  Same philosophy as prompt_reports and feedback: insert only,
--               and only as yourself. There is deliberately no select policy,
--               so nobody can read reports through the API, not even their
--               own. Review them in the Supabase dashboard.
--
-- blocks        Private, like saves. You can read, add and remove only your
--               own rows, so nobody can find out who has blocked them. A
--               block is one way: it hides the blocked person's prompts from
--               the blocker. The clients do the hiding, by leaving blocked
--               creators out of their list queries. It does not stop the
--               blocked person seeing public prompts, which anyone signed out
--               can see anyway.
--
-- Both follow the convention from 20260907000000: every public table points
-- at public.profiles (id) and deletes with it, so deleting an account removes
-- the reports it made, the reports about it, and its blocks in both
-- directions.
--
-- Clients may only send the columns listed in the grants. id and created_at
-- are the database's to set, for the same reason created_at was locked on
-- prompts and profiles in 20260922120000.

-- ---------------------------------------------------------------------------
-- user_reports
-- ---------------------------------------------------------------------------

create table if not exists public.user_reports (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles (id) on delete cascade,
  reported_id uuid        not null references public.profiles (id) on delete cascade,
  reason      text        not null check (reason in ('spam','harassment','inappropriate','impersonation','other')),
  details     text        check (char_length(details) <= 2000),
  created_at  timestamptz not null default now(),
  -- One report per user per person. A second one comes back as 23505, which
  -- the clients show as "already reported".
  unique (user_id, reported_id),
  constraint user_reports_not_self check (user_id <> reported_id)
);

-- For reading every report about one person in the dashboard.
create index if not exists user_reports_reported_id_idx on public.user_reports (reported_id);

alter table public.user_reports enable row level security;

create policy "Users can report other users"
  on public.user_reports for insert
  to authenticated
  with check (auth.uid() = user_id);

revoke all on public.user_reports from anon, authenticated;
grant insert (user_id, reported_id, reason, details) on public.user_reports to authenticated;

-- ---------------------------------------------------------------------------
-- blocks
-- ---------------------------------------------------------------------------

create table if not exists public.blocks (
  id         uuid        primary key default gen_random_uuid(),
  blocker_id uuid        not null references public.profiles (id) on delete cascade,
  blocked_id uuid        not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Also the index that serves "everyone I have blocked", the only read.
  unique (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);

alter table public.blocks enable row level security;

create policy "Users can view their own blocks"
  on public.blocks for select
  to authenticated
  using (auth.uid() = blocker_id);

create policy "Users can block others"
  on public.blocks for insert
  to authenticated
  with check (auth.uid() = blocker_id);

create policy "Users can unblock"
  on public.blocks for delete
  to authenticated
  using (auth.uid() = blocker_id);

revoke all on public.blocks from anon, authenticated;
grant select, delete on public.blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.blocks to authenticated;

-- ---------------------------------------------------------------------------
-- Verification
-- ---------------------------------------------------------------------------
--
-- After applying, with the anon key and no session:
--   select from user_reports  -> permission denied
--   select from blocks        -> permission denied
--
-- Signed in as A:
--   insert into blocks (blocker_id, blocked_id) values (A, B)   -> ok
--   insert the same row again                                    -> 23505
--   insert into blocks (blocker_id, blocked_id) values (B, A)   -> 42501, not yours
--   insert into blocks (blocker_id, blocked_id) values (A, A)   -> 23514
--   select from blocks                                           -> only A's rows
--   insert into user_reports (user_id, reported_id, reason)
--     values (A, B, 'spam')                                      -> ok
--   select from user_reports                                     -> permission denied

-- --------------------------------------------------------------------------
-- 20261007000000_report_reason_impersonation.sql
-- --------------------------------------------------------------------------

-- Let a prompt be reported for showing a real person.
--
-- Paro's images are AI-made, and many start from a photo of a real face. That
-- is fine when the face is the poster's own. It is not when it is someone
-- else's: an AI image of a real person posted without their consent can be
-- impersonation, and a sexual or humiliating one is an offence. The Community
-- Guidelines and Terms now say so, and the person shown needs a direct way to
-- say "that is me".
--
-- user_reports has had 'impersonation' since 20261003000000, for accounts
-- pretending to be someone. This adds the same reason to prompt_reports, so
-- the report lands on the image itself rather than under 'other'.
--
-- The check on reason was declared inline in the first migration, so its
-- name was chosen by Postgres (normally prompt_reports_reason_check). Rather
-- than trust the name, drop whichever check on this table mentions the reason
-- list: a leftover old check would keep rejecting the new value even with the
-- new one in place. Replacing a check takes a brief lock on a small table,
-- and every existing row already passes the wider list.

do $$
declare
  old_check record;
begin
  for old_check in
    select conname
      from pg_constraint
     where conrelid = 'public.prompt_reports'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%misleading%'
  loop
    execute format('alter table public.prompt_reports drop constraint %I', old_check.conname);
  end loop;
end $$;

alter table public.prompt_reports
  add constraint prompt_reports_reason_check
    check (reason in ('spam','misleading','inappropriate','impersonation','copyright','other'));

-- Verification, signed in as any user:
--   insert into prompt_reports (user_id, prompt_id, reason)
--     values (auth.uid(), <a prompt id>, 'impersonation')   -> ok
--   ... reason 'nonsense'                                    -> 23514

-- --------------------------------------------------------------------------
-- 20261007010000_harden_against_abuse.sql
-- --------------------------------------------------------------------------

-- Close the holes an adversarial review found on 2026-10-07.
--
-- Everyone has the anon key, and anyone can make an account with Google, so
-- the only real limits are the ones the database enforces. Each of these was
-- a rule that existed in the apps but could be skipped by calling the API
-- directly:
--
--   1. The 3 prompts a day limit did not hold for a bulk insert. The check ran
--      BEFORE each row and counted prompt_uploads, which is only written AFTER
--      the whole statement, so every row of one request saw the same old
--      count. One request with 1,000 rows posted 1,000 prompts.
--   2. A rating could be moved to another prompt. The counter trigger only
--      recomputed the prompt it landed on, so one account could leave any
--      prompt showing hundreds of ratings, or strip another's count to zero.
--   3. Feedback and reports had no limit. Each row also sends a Discord
--      message now, so a flood would have buried real reports and filled the
--      database.
--   4. Prompt images could be uploaded into subfolders. Account deletion only
--      clears the top level, so those files outlived the account, and with it
--      the upload allowance that was meant to cap them.
--   5. Anyone, signed out, could list every folder in the avatars and banners
--      buckets. Public buckets serve files by address without a read policy;
--      the policy only enabled listing.
--   6. Titles, prompt text, the AI tool and tags had no size limit outside the
--      forms. One multi megabyte title would have ridden along in every feed
--      page.
--   7. Names like "admin" and "support" could be taken by anyone, and an
--      account could post without ever choosing a username.
--
-- Every limit below sits above what the apps allow, so nobody using Paro
-- normally meets one. Checked against production on 2026-10-07: the longest
-- title is 26 characters, the most tags 8, and the only reserved name in use
-- is the verified parostudio account.
--
-- One transaction. If any existing row breaks a new rule the whole migration
-- fails and changes nothing, which is the point: a check added NOT VALID
-- would still be enforced on every later update of the old row, including
-- the counter triggers, and would break likes and views on that prompt.

begin;

-- ---------------------------------------------------------------------------
-- 1. The daily upload limit, for any number of rows
-- ---------------------------------------------------------------------------

-- Still checked before the insert, so the common case fails early with the
-- same message. Also the place a missing username is caught.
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

  select coalesce(verified, false) as verified, username into poster
  from public.profiles
  where id = new.user_id;

  if poster.username is null then
    raise exception 'Choose a username before posting.'
      using errcode = '23514';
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

-- And again after, where it counts. AFTER ROW triggers run one by one once
-- the statement's rows are all in, and each sees the uploads logged by the
-- ones before it. The fourth raises, and that undoes the whole statement.
create or replace function public.log_prompt_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  perform pg_advisory_xact_lock(hashtext('prompt_upload:' || new.user_id::text));

  insert into public.prompt_uploads (user_id, prompt_id, created_at)
  values (new.user_id, new.id, now());

  if not coalesce((select verified from public.profiles where id = new.user_id), false)
     and (select count(*)
            from public.prompt_uploads
           where user_id = new.user_id
             and created_at >= day_start) > 3 then
    raise exception 'Daily prompt upload limit reached for unverified accounts (3 per day). Limit resets at midnight UTC.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Ratings stay on the prompt and the user they were given for
-- ---------------------------------------------------------------------------

-- A trigger rather than a column grant: both apps save a rating with an
-- upsert, which names every column in its update, so limiting UPDATE to the
-- rating column would break them. Writing the same prompt and user back is
-- fine; changing either is not.
create or replace function public.keep_rating_target()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.prompt_id is distinct from old.prompt_id
     or new.user_id is distinct from old.user_id then
    raise exception 'A rating cannot be moved to another prompt or user.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists keep_rating_target on public.prompt_ratings;
create trigger keep_rating_target
  before update on public.prompt_ratings
  for each row execute function public.keep_rating_target();

-- The count is recounted from the rows each time instead of being stepped up
-- and down, so it cannot drift from the truth whatever happens to a row.
create or replace function public.handle_prompt_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := case when tg_op = 'DELETE' then old.prompt_id else new.prompt_id end;
begin
  update public.prompts
  set
    rating_count = (select count(*) from public.prompt_ratings where prompt_id = target),
    rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings where prompt_id = target)
  where id = target;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Put right anything that has already drifted.
update public.prompts p
set rating_count = coalesce((select count(*) from public.prompt_ratings pr where pr.prompt_id = p.id), 0),
    rating_average = (select round(avg(rating)::numeric, 2) from public.prompt_ratings pr where pr.prompt_id = p.id)
where p.rating_count is distinct from coalesce((select count(*) from public.prompt_ratings pr where pr.prompt_id = p.id), 0)
   or p.rating_average is distinct from (select round(avg(rating)::numeric, 2) from public.prompt_ratings pr where pr.prompt_id = p.id);

-- ---------------------------------------------------------------------------
-- 3. A daily limit on feedback and reports
-- ---------------------------------------------------------------------------

-- One function for all three tables; the limit is the trigger's argument.
-- Counted over the last 24 hours per user. Rows from earlier in the same
-- statement are visible to a BEFORE ROW trigger, so a bulk insert is caught
-- row by row. created_at is set here as well: these tables still let a
-- client send it, and a backdated row would otherwise fall outside the count.
create or replace function public.limit_daily_submissions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  daily_limit integer := tg_argv[0]::integer;
  sent integer;
begin
  new.created_at := now();

  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || new.user_id::text));

  execute format(
    'select count(*) from public.%I where user_id = $1 and created_at >= now() - interval ''24 hours''',
    tg_table_name
  ) into sent using new.user_id;

  if sent >= daily_limit then
    raise exception 'Daily limit reached. Try again tomorrow.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists limit_daily_feedback on public.feedback;
create trigger limit_daily_feedback
  before insert on public.feedback
  for each row execute function public.limit_daily_submissions('5');

drop trigger if exists limit_daily_prompt_reports on public.prompt_reports;
create trigger limit_daily_prompt_reports
  before insert on public.prompt_reports
  for each row execute function public.limit_daily_submissions('30');

drop trigger if exists limit_daily_user_reports on public.user_reports;
create trigger limit_daily_user_reports
  before insert on public.user_reports
  for each row execute function public.limit_daily_submissions('15');

-- ---------------------------------------------------------------------------
-- 4. Prompt images sit directly in the user's folder, never deeper
-- ---------------------------------------------------------------------------

drop policy if exists "Users can upload own prompt images" on storage.objects;
create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and name ~ ('^' || (auth.uid())::text || '/[^/]+$')
    and public.prompt_image_quota_ok()
  );

-- ---------------------------------------------------------------------------
-- 5. No listing other people's avatars and banners
-- ---------------------------------------------------------------------------

-- Reading your own is kept: replacing a file with upsert needs to see it.
drop policy if exists "Public read avatars" on storage.objects;
drop policy if exists "Users can view own avatar" on storage.objects;
create policy "Users can view own avatar"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

drop policy if exists "Public read banners" on storage.objects;
drop policy if exists "Users can view own banner" on storage.objects;
create policy "Users can view own banner"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'banners'
    and (auth.uid())::text = (storage.foldername(name))[1]
  );

-- ---------------------------------------------------------------------------
-- 6. Size limits on a prompt's fields
-- ---------------------------------------------------------------------------

-- The forms allow a 100 character title and 3 to 8 tags. immutable_array_to_string
-- is the wrapper added for the search index; array_to_string itself is not
-- allowed in a check.
alter table public.prompts
  add constraint prompts_title_length
    check (char_length(title) <= 150),
  add constraint prompts_prompt_length
    check (prompt is null or char_length(prompt) <= 20000),
  add constraint prompts_ai_tool_length
    check (char_length(ai_tool) <= 60),
  add constraint prompts_tags_shape
    check (
      tags is null
      or (cardinality(tags) <= 12
          and char_length(public.immutable_array_to_string(tags, '')) <= 400)
    );

-- ---------------------------------------------------------------------------
-- 7. Names that read as official are for verified accounts only
-- ---------------------------------------------------------------------------

alter table public.profiles
  add constraint profiles_username_not_reserved
    check (
      coalesce(verified, false)
      or username is null
      or username not in (
        'admin', 'administrator', 'paro', 'parostudio', 'parostudios',
        'paro_studio', 'paro_studios', 'paro_official', 'official', 'support',
        'help', 'moderator', 'mod', 'staff', 'team', 'security', 'root',
        'system', 'null', 'undefined'
      )
    );

commit;

-- Verification, signed in as an unverified user with a username:
--
--   insert four prompts in ONE request (a JSON array)      -> P0001, none saved
--   update prompt_ratings set prompt_id = <another>         -> 42501
--   insert six feedback rows in a day                       -> sixth is P0001
--   upload to prompt-images/<uid>/sub/file.jpg              -> 42501
--   update profiles set username = 'admin'                  -> 23514
--   insert a prompt with a 200 character title              -> 23514
--
-- Signed out:
--   POST /storage/v1/object/list/avatars                    -> []

-- --------------------------------------------------------------------------
-- 20261007020000_honest_counts_and_own_storage.sql
-- --------------------------------------------------------------------------

-- Four loose ends from the 2026-10-07 review, each a number or a link that the
-- person it belongs to could fake:
--
--   1. A creator could rate their own prompt.
--   2. A creator copying their own prompt raised its copy count, once a day,
--      which is what "Most copied" sorts by.
--   3. A signed out view was counted against the first address in the
--      x-forwarded-for header. Every proxy appends to that header, so the
--      first entry is whatever the caller typed. A fresh made up address per
--      request added 30 views an hour to any prompt, and the same 30 requests
--      used up the hour's signed out allowance for someone else's prompt.
--   4. Image links were accepted from any Supabase project. Someone could
--      point a prompt at a bucket in their own project: no size or type
--      limits, a picture they can swap after people liked it, and every
--      viewer's IP address in their logs.
--
-- Nobody using Paro normally meets any of this. Both apps already hide the
-- rating stars from a prompt's creator.

begin;

-- ---------------------------------------------------------------------------
-- 1. No rating your own prompt
-- ---------------------------------------------------------------------------

-- Before insert covers the apps' upsert too: Postgres runs this before it
-- looks for a conflict, so an existing self rating cannot be changed either.
create or replace function public.reject_self_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.prompts p
     where p.id = new.prompt_id and p.user_id = new.user_id
  ) then
    raise exception 'You cannot rate your own prompt.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_self_rating on public.prompt_ratings;
create trigger reject_self_rating
  before insert on public.prompt_ratings
  for each row execute function public.reject_self_rating();

-- Self ratings given before today come out, so the averages mean what they
-- say. The rating trigger recounts each prompt as its row goes.
delete from public.prompt_ratings pr
 using public.prompts p
 where p.id = pr.prompt_id
   and p.user_id = pr.user_id;

-- ---------------------------------------------------------------------------
-- 2. Copying your own prompt is not a copy
-- ---------------------------------------------------------------------------

create or replace function public.increment_copy_count(prompt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := increment_copy_count.prompt_id;
  uid uuid := auth.uid();
begin
  if uid is null then
    return;
  end if;

  -- Not a prompt, or the caller's own.
  if not exists (select 1 from public.prompts p where p.id = target and p.user_id <> uid) then
    return;
  end if;

  if public.claim_prompt_counter(target, 'copy', 'u:' || uid::text, interval '24 hours') then
    update public.prompts p
       set copy_count = p.copy_count + 1
     where p.id = target;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Signed out views are counted against an address the caller cannot choose
-- ---------------------------------------------------------------------------

-- Supabase sits behind Cloudflare, which sets cf-connecting-ip to the real
-- client address and overwrites anything the caller sent under that name.
-- Where that header is missing, the LAST x-forwarded-for entry is the one
-- added by our own proxy; earlier entries are the caller's to invent. The
-- last entry can be a shared proxy address, which undercounts. Undercounting
-- a soft number is the safe way to be wrong; the old way could be driven up
-- at will.
create or replace function public.prompt_counter_actor()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  headers json;
  forwarded text[];
  ip text;
begin
  if uid is not null then
    return 'u:' || uid::text;
  end if;

  begin
    headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    headers := null;
  end;

  ip := trim(coalesce(headers ->> 'cf-connecting-ip', ''));

  if ip = '' then
    forwarded := string_to_array(coalesce(headers ->> 'x-forwarded-for', ''), ',');
    ip := trim(coalesce(forwarded[array_length(forwarded, 1)], ''));
  end if;

  if ip = '' then
    ip := trim(coalesce(headers ->> 'x-real-ip', ''));
  end if;

  if ip = '' then
    return 'ip:unknown';
  end if;

  return 'ip:' || md5(ip);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Image links must be in this project's own storage
-- ---------------------------------------------------------------------------

-- Which host is "ours" differs per project, so it cannot be written into a
-- migration that contributors also run against their own Supabase projects.
-- It lives in one row instead. Production sets it once, by hand:
--
--   insert into public.app_config (key, value)
--   values ('storage_host', '<project ref>.supabase.co')
--   on conflict (key) do update set value = excluded.value;
--
-- With no row, any *.supabase.co host is accepted, as before, so a fresh
-- project works without setup.
create table if not exists public.app_config (
  key   text primary key,
  value text not null
);

alter table public.app_config enable row level security;
-- No policies and no grants: nothing reads this through the API.
revoke all on public.app_config from anon, authenticated;

create or replace function public.own_storage_host()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select value from public.app_config where key = 'storage_host';
$$;

revoke all on function public.own_storage_host() from public, anon, authenticated;

-- The pattern a stored file's address must match: the configured host when
-- there is one, otherwise any Supabase project. Dots in the host are escaped
-- so they match only a dot.
create or replace function public.storage_url_pattern(bucket text, folder text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select '^https://'
      || coalesce(replace(public.own_storage_host(), '.', '\.'), '[a-z0-9-]+\.supabase\.co')
      || '/storage/v1/object/public/' || bucket || '/' || folder || '/[^/?#]+(\?[^#]*)?$';
$$;

revoke all on function public.storage_url_pattern(text, text) from public, anon;
grant execute on function public.storage_url_pattern(text, text) to authenticated;

-- Prompt images. Still security invoker: current_user has to be the caller.
create or replace function public.check_prompt_image_url()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.image_url !~ public.storage_url_pattern('prompt-images', new.user_id::text) then
    raise exception 'Prompt images must be uploaded through the app.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- Avatars and banners. The table checks from 20260922120100 stay as the
-- outer rule (a Supabase address or a Google photo); a check cannot read a
-- table, so the host is narrowed here, and only when one of the two columns
-- is being written, never on a counter update.
create or replace function public.check_profile_image_urls()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.avatar_url is not null
     and new.avatar_url !~ '^https://lh[0-9]\.googleusercontent\.com/'
     and new.avatar_url !~ public.storage_url_pattern('avatars', new.id::text) then
    raise exception 'Profile photos must be uploaded through the app.'
      using errcode = '23514';
  end if;

  if new.cover_url is not null
     and new.cover_url !~ public.storage_url_pattern('banners', new.id::text) then
    raise exception 'Banners must be uploaded through the app.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists check_profile_image_urls on public.profiles;
create trigger check_profile_image_urls
  before insert or update of avatar_url, cover_url on public.profiles
  for each row execute function public.check_profile_image_urls();

commit;

-- Verification, signed in:
--   rate your own prompt                                    -> 23514
--   rpc increment_copy_count on your own prompt             -> count unchanged
--   with storage_host set, save an image_url on another
--     project's host                                        -> 23514
-- Signed out:
--   two rpc increment_view_count calls on one prompt with
--     different made up X-Forwarded-For values              -> one view at most

-- --------------------------------------------------------------------------
-- 20261009000000_push_notifications.sql
-- --------------------------------------------------------------------------

-- Push notifications for the mobile app: where to send them, and a record of
-- what was sent.
--
-- The app tells people when someone follows them, likes one of their prompts,
-- or when a creator they follow posts. Sending is done by the send-push Edge
-- Function, with the service role. This migration gives it two tables.
--
-- push_tokens          One row per phone: the address Expo's push service
--                      delivers to, and whose phone it is right now. Nobody
--                      can read or write it through the API. A token is as
--                      good as the ability to put a message on someone's lock
--                      screen, so the app can only hand its own over, through
--                      register_push_token(), and take it back with
--                      unregister_push_token().
--
-- notification_events  What was sent to whom, and about what. Kept so the
--                      sender can avoid repeating itself: liking, unliking
--                      and liking again must not buzz someone three times.
--                      Service only, like push_tokens.
--
-- A phone belongs to whoever is signed in on it. When a second account signs
-- in on the same phone, the token moves to that account, so the first
-- person's notifications stop arriving there. Signing out removes it.
--
-- Both tables point at public.profiles (id) and delete with it, as every
-- table has since 20260907000000, so deleting an account removes its tokens
-- and its history in both directions.

begin;

-- ---------------------------------------------------------------------------
-- push_tokens
-- ---------------------------------------------------------------------------

create table if not exists public.push_tokens (
  token        text        primary key,
  user_id      uuid        not null references public.profiles (id) on delete cascade,
  platform     text        not null check (platform in ('android', 'ios')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- What Expo hands out: ExponentPushToken[...] or ExpoPushToken[...]. Anything
  -- else is not an address we could send to, so it is not stored.
  constraint push_tokens_token_shape
    check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_:\-]{10,200}\]$')
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
-- No policies and no grants: the two functions below are the only way in.
revoke all on public.push_tokens from anon, authenticated;

-- The signed in user's phone. Security definer so it can move a token that
-- currently belongs to another account on the same phone.
create or replace function public.register_push_token(push_token text, device_platform text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in to turn on notifications.' using errcode = '42501';
  end if;

  insert into public.push_tokens (token, user_id, platform)
  values (push_token, uid, device_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        last_seen_at = now();

  -- Ten phones is more than anyone has. Past that, the ones not seen for the
  -- longest go, so the table cannot be filled from one account.
  delete from public.push_tokens
   where user_id = uid
     and token not in (
       select token from public.push_tokens
        where user_id = uid
        order by last_seen_at desc
        limit 10
     );
end;
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- Only your own: a token that has since moved to another account stays put.
create or replace function public.unregister_push_token(push_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens
   where token = push_token
     and user_id = auth.uid();
$$;

revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- ---------------------------------------------------------------------------
-- notification_events
-- ---------------------------------------------------------------------------

create table if not exists public.notification_events (
  id           uuid        primary key default gen_random_uuid(),
  recipient_id uuid        not null references public.profiles (id) on delete cascade,
  actor_id     uuid        not null references public.profiles (id) on delete cascade,
  kind         text        not null check (kind in ('follow', 'like', 'new_prompt')),
  prompt_id    uuid        references public.prompts (id) on delete cascade,
  created_at   timestamptz not null default now()
);

-- "Has this person already been told about this?" is the only question asked.
create index if not exists notification_events_lookup_idx
  on public.notification_events (recipient_id, kind, created_at desc);

alter table public.notification_events enable row level security;
revoke all on public.notification_events from anon, authenticated;

commit;

-- Verification, signed in as A:
--   select from push_tokens                                   -> permission denied
--   rpc register_push_token('ExponentPushToken[abcdefghij]', 'android')  -> ok
--   rpc register_push_token('not a token', 'android')         -> 23514
-- Signed in as B, same phone:
--   rpc register_push_token(the same token, 'android')        -> ok, token is now B's
-- Signed in as A again:
--   rpc unregister_push_token(the same token)                 -> ok, removes nothing
-- Signed out:
--   rpc register_push_token(...)                              -> permission denied

-- --------------------------------------------------------------------------
-- 20261021000000_rating_notifications.sql
-- --------------------------------------------------------------------------

-- Push notifications for ratings: when someone rates one of your prompts.
--
-- The send-push function records every notification it sends in
-- notification_events, and that table only accepted the three kinds there
-- were (follow, like, new_prompt). This adds 'rating', so a rating can be
-- recorded and the usual rules apply to it: never twice from the same person
-- about the same prompt, and at most one per prompt every ten minutes.
--
-- Only a new rating notifies. Changing your stars is an update, and the
-- trigger that calls send-push fires on insert only.
--
-- The trigger itself carries the shared secret, so it is created by hand in
-- the SQL editor, like push_on_follow and push_on_like. See send-push.

begin;

alter table public.notification_events
  drop constraint if exists notification_events_kind_check;

alter table public.notification_events
  add constraint notification_events_kind_check
  check (kind in ('follow', 'like', 'new_prompt', 'rating'));

commit;

-- --------------------------------------------------------------------------
-- 20261021010000_close_moderation_and_push_gaps.sql
-- --------------------------------------------------------------------------

-- Closes the gaps a pre-launch review found in moderation and push
-- notifications, plus two small ones.
--
-- 1. A prompt's image cannot be swapped after it passed moderation.
--    moderate-prompt checks the file a prompt points at when the prompt is
--    posted, or when image_url changes. But the file itself could be deleted
--    and a different picture uploaded under the same name: same address, so
--    nothing ran again. Now a file name that a prompt points at cannot be
--    uploaded again, and a prompt can only point at a file that exists, which
--    also stops a post going up before its picture does.
--
-- 2. Editing only the words is checked too, and edits are limited.
--    The moderation trigger fired on image_url alone, so a title, prompt or
--    tags edit was never checked. It is recreated below to fire on all four.
--    Every check costs a call to OpenAI and can post to Discord, so changes to
--    those four columns are capped at 20 a day per person.
--
-- 3. Push notifications are only requested when one could be sent.
--    Every like, follow and rating used to call send-push, which then worked
--    out that, say, the person had already been told. Liking and unliking in a
--    loop could spend the free plan's function calls in hours. The decision
--    is now made here first: nobody told twice, likes and ratings spaced
--    ten minutes apart per prompt, no call for someone without a phone or who
--    has blocked the person. send-push still applies the same rules itself.
--
-- 4. Likes, follows and ratings get their time from the database. A client
--    could send any created_at, and a like dated 2099 would sit at the top of
--    the owner's Activity for good.
--
-- 5. A prompt's owner no longer adds views to their own prompt, the same rule
--    copies already follow.
--
-- The triggers that call Edge Functions carry the shared webhook secret, so
-- they were created by hand in the SQL editor and are not in any migration.
-- Parts 2 and 3 rebuild them from the ones already there: the secret is read
-- out of the existing trigger and moved into Vault, and never appears here.
-- On a database without those triggers (CI, a fresh project) both parts do
-- nothing.

begin;

-- ---------------------------------------------------------------------------
-- 1. No swapping a prompt's image
-- ---------------------------------------------------------------------------

-- The storage path a prompt-images address points at, without any ?query.
create or replace function public.prompt_image_path(url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(
    regexp_replace(split_part(url, '?', 1), '^.*/storage/v1/object/public/prompt-images/', ''),
    split_part(url, '?', 1)
  );
$$;

-- Whether any prompt points at this file. Security definer: the storage
-- policy that calls it runs as the uploader, who may not see every prompt
-- column, and it must see them all.
create or replace function public.prompt_image_in_use(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.prompts p
     where p.user_id::text = split_part(object_name, '/', 1)
       and public.prompt_image_path(p.image_url) = object_name
  );
$$;

revoke all on function public.prompt_image_in_use(text) from public, anon;
grant execute on function public.prompt_image_in_use(text) to authenticated;

-- Whether the file behind an address has been uploaded.
create or replace function public.prompt_image_exists(url text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from storage.objects o
     where o.bucket_id = 'prompt-images'
       and o.name = public.prompt_image_path(url)
  );
$$;

revoke all on function public.prompt_image_exists(text) from public, anon;
grant execute on function public.prompt_image_exists(text) to authenticated;

drop policy if exists "Users can upload own prompt images" on storage.objects;
create policy "Users can upload own prompt images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'prompt-images'
    and name ~ ('^' || (auth.uid())::text || '/[^/]+$')
    and public.prompt_image_quota_ok()
    and not public.prompt_image_in_use(name)
  );

-- As in 20261007020000, plus: the file has to be there.
create or replace function public.check_prompt_image_url()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if new.image_url !~ public.storage_url_pattern('prompt-images', new.user_id::text) then
    raise exception 'Prompt images must be uploaded through the app.'
      using errcode = '23514';
  end if;

  if not public.prompt_image_exists(new.image_url) then
    raise exception 'Upload the image before posting the prompt.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Word edits are checked, and edits are limited
-- ---------------------------------------------------------------------------

create table if not exists public.prompt_edit_events (
  id         bigint generated always as identity primary key,
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists prompt_edit_events_user_idx
  on public.prompt_edit_events (user_id, created_at desc);

alter table public.prompt_edit_events enable row level security;
revoke all on public.prompt_edit_events from anon, authenticated;

-- Counts real changes only: saving the form as it was costs nothing. The
-- counter triggers and the dashboard never reach the limit, since they act
-- without a signed in user.
create or replace function public.limit_prompt_edits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  made integer;
begin
  if uid is null then
    return new;
  end if;

  if new.image_url is not distinct from old.image_url
     and new.title is not distinct from old.title
     and new.prompt is not distinct from old.prompt
     and new.tags is not distinct from old.tags then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('prompt_edits:' || uid::text));

  delete from public.prompt_edit_events
   where user_id = uid
     and created_at < now() - interval '2 days';

  select count(*) into made
    from public.prompt_edit_events
   where user_id = uid
     and created_at >= now() - interval '24 hours';

  if made >= 20 then
    raise exception 'Daily edit limit reached. Try again tomorrow.'
      using errcode = 'P0001';
  end if;

  insert into public.prompt_edit_events (user_id) values (uid);
  return new;
end;
$$;

revoke all on function public.limit_prompt_edits() from public, anon, authenticated;

drop trigger if exists limit_prompt_edits on public.prompts;
create trigger limit_prompt_edits
  before update of image_url, title, prompt, tags on public.prompts
  for each row execute function public.limit_prompt_edits();

-- The moderation trigger, rebuilt to fire on the words as well.
do $$
declare
  args text[];
begin
  select string_to_array(encode(t.tgargs, 'escape'), '\000')
    into args
    from pg_trigger t
   where t.tgname = 'moderate_changed_prompt_image'
     and t.tgrelid = 'public.prompts'::regclass;

  if args is null then
    return;
  end if;

  drop trigger moderate_changed_prompt_image on public.prompts;
  execute format(
    'create trigger moderate_changed_prompt_image
       after update of image_url, title, prompt, tags on public.prompts
       for each row execute function supabase_functions.http_request(%L, %L, %L, %L, %L)',
    args[1], args[2], args[3], args[4], args[5]);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Ask send-push only when there is something to send
-- ---------------------------------------------------------------------------

-- Fired after a follow, like or rating. Applies the rules send-push applies,
-- from the same tables, and calls it only if they all pass. The address and
-- the secret come from Vault, under the names below.
create or replace function public.request_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  what      text;
  actor     uuid;
  recipient uuid;
  about     uuid;
  base_url  text;
  secret    text;
begin
  if tg_table_name = 'follows' then
    what := 'follow';
    actor := new.follower_id;
    recipient := new.following_id;
    about := null;
  else
    what := case tg_table_name when 'likes' then 'like' else 'rating' end;
    actor := new.user_id;
    about := new.prompt_id;
    select p.user_id into recipient from public.prompts p where p.id = new.prompt_id;
  end if;

  if recipient is null or recipient = actor then
    return null;
  end if;

  -- No phone to send to.
  if not exists (select 1 from public.push_tokens t where t.user_id = recipient) then
    return null;
  end if;

  -- Blocked by the person it would go to.
  if exists (
    select 1 from public.blocks b where b.blocker_id = recipient and b.blocked_id = actor
  ) then
    return null;
  end if;

  -- Already told this, by this person.
  if exists (
    select 1
      from public.notification_events e
     where e.recipient_id = recipient
       and e.actor_id = actor
       and e.kind = what
       and e.prompt_id is not distinct from about
  ) then
    return null;
  end if;

  -- A like or rating on this prompt was announced in the last ten minutes.
  if about is not null and exists (
    select 1
      from public.notification_events e
     where e.recipient_id = recipient
       and e.kind = what
       and e.prompt_id = about
       and e.created_at > now() - interval '10 minutes'
  ) then
    return null;
  end if;

  select s.decrypted_secret into base_url
    from vault.decrypted_secrets s where s.name = 'paro_functions_url';
  select s.decrypted_secret into secret
    from vault.decrypted_secrets s where s.name = 'paro_webhook_secret';
  if base_url is null or secret is null then
    return null;
  end if;

  perform net.http_post(
    url := base_url || '/send-push',
    body := jsonb_build_object(
      'type', 'INSERT',
      'table', tg_table_name,
      'record', jsonb_build_object('id', new.id)
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', secret
    ),
    timeout_milliseconds := 10000
  );

  return null;
end;
$$;

revoke all on function public.request_push() from public, anon, authenticated;

-- Moves the address and secret out of the hand-made push_on_like trigger into
-- Vault, then swaps all three hand-made triggers for ones that go through
-- request_push. Nothing happens where push_on_like does not exist.
do $$
declare
  args    text[];
  base    text;
  secret  text;
begin
  select string_to_array(encode(t.tgargs, 'escape'), '\000')
    into args
    from pg_trigger t
   where t.tgname = 'push_on_like'
     and t.tgrelid = 'public.likes'::regclass
     -- Already swapped, on a second run: nothing to do.
     and t.tgfoid <> 'public.request_push'::regproc;

  if args is null then
    return;
  end if;

  base := regexp_replace(args[1], '/send-push$', '');
  secret := (args[3]::jsonb) ->> 'x-webhook-secret';
  if base = args[1] or secret is null then
    raise exception 'push_on_like does not look as expected; left as it is';
  end if;

  if not exists (select 1 from vault.secrets where name = 'paro_functions_url') then
    perform vault.create_secret(base, 'paro_functions_url', 'Edge Functions address, for request_push');
  end if;
  if not exists (select 1 from vault.secrets where name = 'paro_webhook_secret') then
    perform vault.create_secret(secret, 'paro_webhook_secret', 'x-webhook-secret for Edge Functions');
  end if;

  drop trigger if exists push_on_follow on public.follows;
  drop trigger if exists push_on_like on public.likes;
  drop trigger if exists push_on_rating on public.prompt_ratings;

  create trigger push_on_follow
    after insert on public.follows
    for each row execute function public.request_push();
  create trigger push_on_like
    after insert on public.likes
    for each row execute function public.request_push();
  create trigger push_on_rating
    after insert on public.prompt_ratings
    for each row execute function public.request_push();
end $$;

-- ---------------------------------------------------------------------------
-- 4. created_at on likes, follows and ratings comes from the database
-- ---------------------------------------------------------------------------

create or replace function public.set_created_at_now()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists set_created_at_now on public.likes;
create trigger set_created_at_now
  before insert on public.likes
  for each row execute function public.set_created_at_now();

drop trigger if exists set_created_at_now on public.follows;
create trigger set_created_at_now
  before insert on public.follows
  for each row execute function public.set_created_at_now();

drop trigger if exists set_created_at_now on public.prompt_ratings;
create trigger set_created_at_now
  before insert or update on public.prompt_ratings
  for each row execute function public.set_created_at_now();

-- ---------------------------------------------------------------------------
-- 5. No views on your own prompt
-- ---------------------------------------------------------------------------

-- As in 20260915120000, with the owner left out like increment_copy_count.
create or replace function public.increment_view_count(prompt_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid := increment_view_count.prompt_id;
  actor text;
  recent_anonymous integer;
begin
  if not exists (
    select 1 from public.prompts p
     where p.id = target
       and p.user_id is distinct from auth.uid()
  ) then
    return;
  end if;

  actor := public.prompt_counter_actor();

  if actor like 'ip:%' then
    select count(*) into recent_anonymous
      from public.prompt_counter_events e
     where e.prompt_id = target
       and e.kind = 'view'
       and e.actor like 'ip:%'
       and e.counted_at > now() - interval '1 hour';

    if recent_anonymous >= 30 then
      return;
    end if;
  end if;

  if public.claim_prompt_counter(target, 'view', actor, interval '30 minutes') then
    update public.prompts p
       set view_count = p.view_count + 1
     where p.id = target;
  end if;
end;
$$;

commit;

-- --------------------------------------------------------------------------
-- 20261021020000_moderate_profile_images.sql
-- --------------------------------------------------------------------------

-- Profile photos and banners are checked by moderation when uploaded.
--
-- Prompts have been checked since 20261007020000, but a profile photo or
-- banner never was. They cannot be checked from the profiles row: a new
-- photo replaces the file at the same address ({user id}/avatar.jpg), so the
-- row need not change at all. So this watches storage itself. Every write to
-- avatars or banners by a signed in user asks the moderate-profile-image
-- Edge Function to look at the file, the same way request_push asks send-push
-- (20261021010000), with the address and secret from Vault.
--
-- Each check costs a call to OpenAI and may post to Discord, so a person can
-- write at most 10 profile pictures a day between the two buckets. The 11th
-- upload is refused with P0001.
--
-- Writes with no signed in user (the dashboard, the Edge Functions' own
-- clean up) are not checked or counted. Where Vault or pg_net is missing
-- (CI, a local database) the limit still applies and the call is skipped.

begin;

create table if not exists public.profile_image_events (
  id         bigint generated always as identity primary key,
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists profile_image_events_user_idx
  on public.profile_image_events (user_id, created_at desc);

alter table public.profile_image_events enable row level security;
revoke all on public.profile_image_events from anon, authenticated;

create or replace function public.request_profile_image_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  made     integer;
  base_url text;
  secret   text;
begin
  if uid is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtext('profile_images:' || uid::text));

  delete from public.profile_image_events
   where user_id = uid
     and created_at < now() - interval '2 days';

  select count(*) into made
    from public.profile_image_events
   where user_id = uid
     and created_at >= now() - interval '24 hours';

  if made >= 10 then
    raise exception 'Daily limit on profile pictures reached. Try again tomorrow.'
      using errcode = 'P0001';
  end if;

  insert into public.profile_image_events (user_id) values (uid);

  if to_regclass('vault.decrypted_secrets') is null
     or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return null;
  end if;

  select s.decrypted_secret into base_url
    from vault.decrypted_secrets s where s.name = 'paro_functions_url';
  select s.decrypted_secret into secret
    from vault.decrypted_secrets s where s.name = 'paro_webhook_secret';
  if base_url is null or secret is null then
    return null;
  end if;

  perform net.http_post(
    url := base_url || '/moderate-profile-image',
    body := jsonb_build_object('bucket', new.bucket_id, 'name', new.name),
    params := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', secret
    ),
    timeout_milliseconds := 10000
  );

  return null;
end;
$$;

revoke all on function public.request_profile_image_check() from public, anon, authenticated;

drop trigger if exists check_new_profile_image on storage.objects;
create trigger check_new_profile_image
  after insert on storage.objects
  for each row
  when (new.bucket_id in ('avatars', 'banners'))
  execute function public.request_profile_image_check();

-- Replacing a photo in place is an update that gives the object a new
-- version. Other updates (metadata touched by Storage itself) are not new
-- pictures. Only where the column exists: CI's stand-in table has no version.
drop trigger if exists check_replaced_profile_image on storage.objects;
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'storage' and table_name = 'objects' and column_name = 'version'
  ) then
    create trigger check_replaced_profile_image
      after update on storage.objects
      for each row
      when (new.bucket_id in ('avatars', 'banners') and new.version is distinct from old.version)
      execute function public.request_profile_image_check();
  end if;
end $$;

commit;

-- --------------------------------------------------------------------------
-- 20261021030000_profile_image_owner.sql
-- --------------------------------------------------------------------------

-- Profile picture checks: find the uploader from the file, not the session.
--
-- 20261021020000 took the uploader from auth.uid(), and skipped writes with
-- no signed in user. But Storage checks the upload as the user and then
-- writes the file over its own connection, where auth.uid() is empty, so
-- every real upload was skipped. Storage records who uploaded a file in
-- owner_id (owner on older projects), which is used here when there is no
-- session. A file with neither, such as one added in the dashboard, is still
-- skipped.

begin;

create or replace function public.request_profile_image_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Read through jsonb, so a Storage without one of the columns still works.
  uid      uuid := coalesce(
    auth.uid(),
    nullif(to_jsonb(new) ->> 'owner_id', '')::uuid,
    nullif(to_jsonb(new) ->> 'owner', '')::uuid
  );
  made     integer;
  base_url text;
  secret   text;
begin
  if uid is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtext('profile_images:' || uid::text));

  delete from public.profile_image_events
   where user_id = uid
     and created_at < now() - interval '2 days';

  select count(*) into made
    from public.profile_image_events
   where user_id = uid
     and created_at >= now() - interval '24 hours';

  if made >= 10 then
    raise exception 'Daily limit on profile pictures reached. Try again tomorrow.'
      using errcode = 'P0001';
  end if;

  insert into public.profile_image_events (user_id) values (uid);

  if to_regclass('vault.decrypted_secrets') is null
     or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return null;
  end if;

  select s.decrypted_secret into base_url
    from vault.decrypted_secrets s where s.name = 'paro_functions_url';
  select s.decrypted_secret into secret
    from vault.decrypted_secrets s where s.name = 'paro_webhook_secret';
  if base_url is null or secret is null then
    return null;
  end if;

  perform net.http_post(
    url := base_url || '/moderate-profile-image',
    body := jsonb_build_object('bucket', new.bucket_id, 'name', new.name),
    params := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', secret
    ),
    timeout_milliseconds := 10000
  );

  return null;
end;
$$;

revoke all on function public.request_profile_image_check() from public, anon, authenticated;

commit;

-- --------------------------------------------------------------------------
-- 20261031000000_clean_prompt_tags.sql
-- --------------------------------------------------------------------------

-- Fix spelling and duplicate forms in the tags on existing prompts.
--
-- Tags are free text, so `asthetic` and `aesthetic` counted as different tags:
-- those prompts were missing from the aesthetic filter and from matches under
-- More like this. Only typos, plurals and hyphen variants of the same word are
-- merged. Different words that mean similar things (women and lady, photo and
-- picture) are left alone. This does not stop new typos being entered.
--
-- A prompt's tags changing normally sets off moderation, which costs an OpenAI
-- call and can post to Discord. No new words are being added here, so nothing
-- needs checking and triggers on prompts are off for this update. That also
-- leaves updated_at alone, since nobody edited these prompts.

begin;

alter table public.prompts disable trigger user;

with aliases(typo, tag) as (
  values
    ('asthetic', 'aesthetic'),
    ('desin', 'design'),
    ('phtoshoot', 'photoshoot'),
    ('vontage', 'vintage'),
    ('bollywoood', 'bollywood'),
    ('corousel', 'carousel'),
    ('80s era', '80s-era'),
    ('vangogh', 'van-gogh'),
    ('movies', 'movie'),
    ('photos', 'photo'),
    ('pictures', 'picture'),
    ('car', 'cars'),
    ('effect', 'effects'),
    ('ladies', 'lady')
)
update public.prompts p
   set tags = (
     -- Keeps the original order, and one copy if a prompt had both spellings.
     select array_agg(merged.tag order by merged.position)
       from (
         select coalesce(a.tag, t.tag) as tag, min(t.position) as position
           from unnest(p.tags) with ordinality as t(tag, position)
           left join aliases a on a.typo = t.tag
          group by 1
       ) merged
   )
 where p.tags && (select array_agg(typo) from aliases);

alter table public.prompts enable trigger user;

commit;

-- --------------------------------------------------------------------------
-- 20261122000000_creator_accounts.sql
-- --------------------------------------------------------------------------

-- Creator accounts, step 1 of invite-only posting.
--
-- Posting is going to be for approved creators only. This migration adds who
-- is a creator and a record of every change to it, and makes the three
-- day-one creators. It does NOT change who can post: the daily limit and the
-- verified exception stay exactly as they are. Posting is restricted later,
-- in its own migration, once the app and website show the Apply page.
--
--   profiles.is_creator     can post once posting is invite-only. Separate
--                           from `verified`, which is the blue tick and no
--                           daily limit
--   profiles.creator_since  when the current grant was made. Null while not a
--                           creator, and set again on reinstatement
--   creator_events          every grant and revoke: who, what, when, by whom
--                           and why. Never edited, never deleted by hand
--
-- Nobody can make themselves a creator. Clients may only write the profile
-- columns listed in 20260922120000, which these are not in. Changes go through
-- grant_creator and revoke_creator, run from the SQL editor:
--
--   select public.grant_creator('riya', 'Approved from the form', 'akshat');
--   select public.revoke_creator('riya', 'Posted spam', 'akshat');
--
-- The SQL editor connects as the same admin user for everyone, so the
-- database cannot tell admins apart by itself; `actor` is how each one signs
-- the change.

-- ---------------------------------------------------------------------------
-- 1. The columns
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists is_creator boolean not null default false,
  add column if not exists creator_since timestamptz;

-- ---------------------------------------------------------------------------
-- 2. The record of changes
-- ---------------------------------------------------------------------------

create table if not exists public.creator_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null check (action in ('grant', 'revoke')),
  actor text not null check (char_length(actor) between 1 and 100),
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists creator_events_user_idx
  on public.creator_events (user_id, created_at desc);

-- Admins only: no policies and no grants, so the API sees nothing at all.
alter table public.creator_events enable row level security;
revoke all on public.creator_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Logging every change, whoever makes it
-- ---------------------------------------------------------------------------

-- Fires on any change to is_creator, including one typed straight into the
-- table editor, so nothing slips past the record. grant_creator and
-- revoke_creator pass the actor and reason through two settings that only
-- last for their own transaction.
create or replace function public.log_creator_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_creator is not distinct from old.is_creator then
    -- creator_since only moves with a grant or a revoke.
    new.creator_since := old.creator_since;
    return new;
  end if;

  new.creator_since := case when new.is_creator then now() else null end;

  insert into public.creator_events (user_id, action, actor, reason)
  values (
    new.id,
    case when new.is_creator then 'grant' else 'revoke' end,
    left(coalesce(nullif(current_setting('paro.creator_actor', true), ''), session_user::text), 100),
    nullif(current_setting('paro.creator_reason', true), '')
  );

  return new;
end;
$$;

revoke all on function public.log_creator_change() from public, anon, authenticated;

drop trigger if exists log_creator_change on public.profiles;
create trigger log_creator_change
  before update of is_creator, creator_since on public.profiles
  for each row execute function public.log_creator_change();

-- ---------------------------------------------------------------------------
-- 4. Granting and revoking
-- ---------------------------------------------------------------------------

-- Looks a username up, with or without the @. Raises if there is none.
create or replace function public.creator_target(target_username text)
returns public.profiles
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  found public.profiles;
begin
  select * into found
  from public.profiles
  where username = lower(ltrim(btrim(target_username), '@'));

  if found.id is null then
    raise exception 'No account with the username %', target_username
      using errcode = 'P0002';
  end if;

  return found;
end;
$$;

create or replace function public.grant_creator(
  target_username text,
  reason text default null,
  actor text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles := public.creator_target(target_username);
begin
  if target.is_creator then
    raise exception '@% is already a creator', target.username
      using errcode = 'P0001';
  end if;

  perform set_config('paro.creator_actor', coalesce(nullif(btrim(actor), ''), session_user::text), true);
  perform set_config('paro.creator_reason', coalesce(btrim(reason), ''), true);
  update public.profiles set is_creator = true where id = target.id;
  perform set_config('paro.creator_actor', '', true);
  perform set_config('paro.creator_reason', '', true);
end;
$$;

create or replace function public.revoke_creator(
  target_username text,
  reason text default null,
  actor text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.profiles := public.creator_target(target_username);
begin
  if not target.is_creator then
    raise exception '@% is not a creator', target.username
      using errcode = 'P0001';
  end if;

  perform set_config('paro.creator_actor', coalesce(nullif(btrim(actor), ''), session_user::text), true);
  perform set_config('paro.creator_reason', coalesce(btrim(reason), ''), true);
  update public.profiles set is_creator = false where id = target.id;
  perform set_config('paro.creator_actor', '', true);
  perform set_config('paro.creator_reason', '', true);
end;
$$;

-- Admins only. Supabase grants new functions to anon and authenticated by
-- default, so that is taken back explicitly.
revoke all on function public.creator_target(text) from public, anon, authenticated;
revoke all on function public.grant_creator(text, text, text) from public, anon, authenticated;
revoke all on function public.revoke_creator(text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The day-one creators
-- ---------------------------------------------------------------------------

-- @parostudio, the official account, which stays verified as well, and the two
-- strongest contributors. Skipped quietly where the account does not exist,
-- as in CI, or is already a creator, so this can be run again.
do $$
declare
  name text;
begin
  foreach name in array array['parostudio', 'klprakhar', 'cliq'] loop
    if exists (select 1 from public.profiles where username = name and not is_creator) then
      perform public.grant_creator(name, 'Day-one creator', 'akshat');
    end if;
  end loop;
end;
$$;

-- --------------------------------------------------------------------------
-- 20261127000000_google_only_signups.sql
-- --------------------------------------------------------------------------

-- Keep new accounts Google only, with one exception for Google Play review.
--
-- Google Play's reviewers could not sign in: Google asks "verify it's you"
-- when an account is used on a new phone, and their test phones are always
-- new. So the app gets a hidden email and password sign in, for one review
-- account. That needs Supabase's email provider switched on, which on its own
-- would let anyone create an email account through the API.
--
-- This hook stops that. Supabase Auth calls it before creating any user, and
-- it refuses email and phone sign ups unless the address is on the list
-- below. Google sign ups, and signing in to existing accounts, are untouched.
--
-- It does nothing until it is switched on in the dashboard:
-- Authentication > Hooks > Before User Created > Postgres >
-- public.hook_before_user_created. Switch it on BEFORE enabling the email
-- provider, so there is never a moment when email sign ups are open.

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  provider text := coalesce(event #>> '{user,app_metadata,provider}', '');
  email text := lower(btrim(coalesce(event #>> '{user,email}', '')));
begin
  -- The accounts allowed to sign in with an email and password. Only Google
  -- Play's review account. It is created by hand in the dashboard, already
  -- confirmed, so the address never needs a real inbox.
  if email = any (array['playreview@parostudios.in']) then
    return '{}'::jsonb;
  end if;

  if provider in ('email', 'phone') then
    return jsonb_build_object(
      'error', jsonb_build_object(
        'http_code', 403,
        'message', 'Paro accounts are created with Google. Use Continue with Google.'
      )
    );
  end if;

  -- Google, and anything else: allowed, so a surprise in the event's shape
  -- can never lock people out of signing up with Google.
  return '{}'::jsonb;
end;
$$;

-- Only Supabase Auth may call it.
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- --------------------------------------------------------------------------
-- 20261129000000_creator_only_posting.sql
-- --------------------------------------------------------------------------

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

-- --------------------------------------------------------------------------
-- 20261208000000_prompt_thumbnails.sql
-- --------------------------------------------------------------------------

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

-- --------------------------------------------------------------------------
-- After running this
-- --------------------------------------------------------------------------
--
-- 1. Authentication -> Providers: enable Email. Enable Google if you want to
--    test Google sign in, otherwise email and password is enough.
-- 2. Settings -> API: copy the Project URL and the anon key into .env.local.
-- 3. npm run dev, create an account, and you should land on /complete-profile.
--
-- To set yourself as verified so the badge shows up, run this in the SQL
-- Editor. It is the only way, the app cannot write that column:
--   update public.profiles set verified = true where username = 'your_username';
