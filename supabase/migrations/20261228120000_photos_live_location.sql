-- Profile pictures, live location sharing during parent-set times, and switching off cars/routes.

-- ===========================================================================
-- 1. Profile pictures (private storage bucket, family-only)
-- ===========================================================================
alter table family_planner.family_members
  add column avatar_path text check (avatar_path is null or char_length(avatar_path) <= 200),
  add column avatar_updated_at timestamptz;
grant update (avatar_path, avatar_updated_at) on family_planner.family_members to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-avatars', 'family-avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Path: <family_id>/<user_id>.jpg
create policy "family can view avatars" on storage.objects for select to authenticated
  using (bucket_id = 'family-avatars' and family_planner.is_family_member(((storage.foldername(name))[1])::uuid));

create policy "parents or self (not children) upload avatars" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'family-avatars' and (
      family_planner.is_family_parent(((storage.foldername(name))[1])::uuid)
      or (split_part(storage.filename(name), '.', 1) = (select auth.uid())::text and exists (
            select 1 from family_planner.family_members m
            where m.family_id = ((storage.foldername(name))[1])::uuid and m.user_id = (select auth.uid()) and m.role <> 'child'))
    )
  );
create policy "parents or self (not children) replace avatars" on storage.objects for update to authenticated
  using (
    bucket_id = 'family-avatars' and (
      family_planner.is_family_parent(((storage.foldername(name))[1])::uuid)
      or (split_part(storage.filename(name), '.', 1) = (select auth.uid())::text and exists (
            select 1 from family_planner.family_members m
            where m.family_id = ((storage.foldername(name))[1])::uuid and m.user_id = (select auth.uid()) and m.role <> 'child'))
    )
  );
create policy "parents or self (not children) remove avatars" on storage.objects for delete to authenticated
  using (
    bucket_id = 'family-avatars' and (
      family_planner.is_family_parent(((storage.foldername(name))[1])::uuid)
      or (split_part(storage.filename(name), '.', 1) = (select auth.uid())::text and exists (
            select 1 from family_planner.family_members m
            where m.family_id = ((storage.foldername(name))[1])::uuid and m.user_id = (select auth.uid()) and m.role <> 'child'))
    )
  );

-- Children's pictures are set by parents only (extends the member guard).
create or replace function family_planner.guard_member_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_parent boolean;
  v_invited boolean;
begin
  if new.family_id <> old.family_id or new.user_id <> old.user_id then
    raise exception 'family_id and user_id cannot be changed';
  end if;
  if v_uid is null then
    return new;
  end if;
  v_parent := family_planner.is_family_parent(old.family_id);

  v_invited := new.role is distinct from old.role and old.user_id = v_uid and exists (
    select 1 from family_planner.invites i
    join auth.users u on u.id = v_uid and lower(u.email) = lower(i.email) and u.email_confirmed_at is not null
    where i.family_id = old.family_id and i.accepted_at is null and i.role = new.role
  );

  if not v_parent and (
       (new.role is distinct from old.role and not v_invited)
       or new.event_permission is distinct from old.event_permission
       or new.can_assign_cars is distinct from old.can_assign_cars
       or new.can_edit_profile is distinct from old.can_edit_profile
     ) then
    raise exception 'Only parents can change roles and permissions';
  end if;
  if not v_parent and (
       new.display_name is distinct from old.display_name
       or new.nickname is distinct from old.nickname
       or new.color is distinct from old.color
     ) and (old.user_id <> v_uid or not old.can_edit_profile) then
    raise exception 'A parent has locked your name, nickname and colour';
  end if;
  if not v_parent and (new.avatar_path is distinct from old.avatar_path or new.avatar_updated_at is distinct from old.avatar_updated_at)
     and (old.user_id <> v_uid or old.role = 'child') then
    raise exception 'Only parents can change children''s pictures';
  end if;
  if new.family_confirmed is distinct from old.family_confirmed and old.user_id <> v_uid then
    raise exception 'Only that person can answer this';
  end if;
  if new.role is distinct from old.role and old.role = 'parent' and not exists (
    select 1 from family_planner.family_members m
    where m.family_id = old.family_id and m.role = 'parent' and m.user_id <> old.user_id
  ) then
    raise exception 'The family needs at least one parent';
  end if;
  return new;
end;
$$;

-- ===========================================================================
-- 2. Location sharing times (set by parents) and live locations
-- ===========================================================================
create table family_planner.location_windows (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references family_planner.families (id) on delete cascade,
  days       smallint[] check (days is null or days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  start_time time not null,
  end_time   time not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index location_windows_family_idx on family_planner.location_windows (family_id);
create index location_windows_created_by_idx on family_planner.location_windows (created_by);

alter table family_planner.location_windows enable row level security;
create policy "members see sharing times" on family_planner.location_windows for select to authenticated
  using (family_planner.is_family_member(family_id));
create policy "parents add sharing times" on family_planner.location_windows for insert to authenticated
  with check (family_planner.is_family_parent(family_id));
create policy "parents change sharing times" on family_planner.location_windows for update to authenticated
  using (family_planner.is_family_parent(family_id)) with check (family_planner.is_family_parent(family_id));
create policy "parents remove sharing times" on family_planner.location_windows for delete to authenticated
  using (family_planner.is_family_parent(family_id));
grant select, insert, update, delete on family_planner.location_windows to authenticated;
grant all on family_planner.location_windows to service_role;

-- Is it a sharing time right now (in the family's timezone)?
create or replace function family_planner.can_share_location(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with now_local as (
    select now() at time zone f.timezone as t from family_planner.families f where f.id = p_family_id
  )
  select exists (
    select 1 from family_planner.location_windows w, now_local n
    where w.family_id = p_family_id
      and (w.days is null or extract(dow from n.t)::smallint = any (w.days))
      and (
        (w.start_time <= w.end_time and n.t::time >= w.start_time and n.t::time < w.end_time)
        or (w.start_time > w.end_time and (n.t::time >= w.start_time or n.t::time < w.end_time))
      )
  );
$$;

create table family_planner.member_locations (
  family_id  uuid not null references family_planner.families (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  accuracy   real check (accuracy is null or accuracy >= 0),
  updated_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index member_locations_user_idx on family_planner.member_locations (user_id);

alter table family_planner.member_locations enable row level security;
-- Locations are only visible (and only sent) during sharing times.
create policy "family sees locations during sharing times" on family_planner.member_locations for select to authenticated
  using (family_planner.is_family_member(family_id) and family_planner.can_share_location(family_id));
create policy "share own location during sharing times" on family_planner.member_locations for insert to authenticated
  with check (user_id = (select auth.uid()) and family_planner.is_family_member(family_id) and family_planner.can_share_location(family_id));
create policy "update own location during sharing times" on family_planner.member_locations for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and family_planner.can_share_location(family_id));
create policy "remove own location" on family_planner.member_locations for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, update, delete on family_planner.member_locations to authenticated;
grant all on family_planner.member_locations to service_role;

alter table family_planner.member_locations replica identity full;
alter table family_planner.location_windows replica identity full;
alter publication supabase_realtime add table family_planner.member_locations, family_planner.location_windows;

create trigger location_windows_log_change after insert or update or delete on family_planner.location_windows
  for each row execute function family_planner.log_change();

revoke execute on function family_planner.can_share_location(uuid) from public, anon;
grant execute on function family_planner.can_share_location(uuid) to authenticated, service_role;

-- ===========================================================================
-- 3. Cars and routes are no longer used: stop the automation (data is kept)
-- ===========================================================================
select cron.unschedule('family-planner-default-cars');
drop trigger if exists events_sync_car_task on family_planner.events;
update family_planner.tasks set completed_at = now() where event_id is not null and completed_at is null;
