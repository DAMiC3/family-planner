-- Fixes from the full app review.

-- 1. Live updates for family/member changes (permissions, nicknames, roles, new members, timezone).
alter publication supabase_realtime add table family_planner.family_members, family_planner.families;

-- 2. Deletes must reach other phones even though subscriptions filter on family_id:
--    send the whole old row with each change.
alter table family_planner.events replica identity full;
alter table family_planner.tasks replica identity full;
alter table family_planner.shopping_items replica identity full;
alter table family_planner.meals replica identity full;
alter table family_planner.activity_requests replica identity full;
alter table family_planner.activity_votes replica identity full;
alter table family_planner.event_invites replica identity full;
alter table family_planner.member_rules replica identity full;
alter table family_planner.cars replica identity full;
alter table family_planner.notifications replica identity full;
alter table family_planner.family_members replica identity full;
alter table family_planner.families replica identity full;

-- 3. A declined event goes back to "waiting for approval" when its owner changes it
--    (parents can also approve a declined event directly).
create or replace function family_planner.guard_event_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_parent boolean;
  v_perm text;
begin
  if v_uid is null then
    return new;
  end if;
  v_parent := family_planner.is_family_parent(new.family_id);
  select m.event_permission into v_perm from family_planner.family_members m
   where m.family_id = new.family_id and m.user_id = v_uid;

  if tg_op = 'INSERT' then
    if v_parent then
      new.status := 'approved';
    elsif v_perm = 'blocked' then
      raise exception 'A parent has turned off adding events for you';
    else
      new.status := case when v_perm = 'approval' then 'pending' else 'approved' end;
    end if;
    return new;
  end if;

  if new.created_by is distinct from old.created_by or new.family_id <> old.family_id then
    raise exception 'The owner of an event cannot be changed';
  end if;
  if not v_parent then
    if new.status is distinct from old.status then
      raise exception 'Only parents can approve or decline events';
    end if;
    if new.invitees_can_edit is distinct from old.invitees_can_edit and old.created_by <> v_uid then
      raise exception 'Only the event owner can change who may edit it';
    end if;
    if (
         new.title, new.starts_at, new.ends_at, new.all_day, new.location, new.lat, new.lng, new.description, new.assigned_to
       ) is distinct from (
         old.title, old.starts_at, old.ends_at, old.all_day, old.location, old.lat, old.lng, old.description, old.assigned_to
       ) and (old.status = 'declined' or (v_perm = 'approval' and old.status = 'approved')) then
      new.status := 'pending';
    end if;
  end if;
  return new;
end;
$$;

-- 4. An email invite's role wins even if the person already joined with the family code.
create or replace function family_planner.accept_invite(p_invite_id uuid, p_display_name text)
returns family_planner.families
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_invite family_planner.invites;
  v_family family_planner.families;
begin
  select u.email into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Confirm your email address first';
  end if;
  select * into v_invite from family_planner.invites i
   where i.id = p_invite_id and i.accepted_at is null and lower(i.email) = lower(v_email);
  if v_invite.id is null then
    raise exception 'Invite not found';
  end if;
  insert into family_planner.family_members (family_id, user_id, display_name, role)
  values (v_invite.family_id, v_uid, trim(p_display_name), v_invite.role)
  on conflict (family_id, user_id) do update set role = excluded.role;
  update family_planner.invites set accepted_at = now() where id = v_invite.id;
  select * into v_family from family_planner.families where id = v_invite.family_id;
  return v_family;
end;
$$;

-- 5. "Assign a car" tasks: only when the family has cars, never for all-day events,
--    and closed automatically once the trip is in the past.
create or replace function family_planner.sync_car_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent uuid;
  v_tz text;
begin
  if new.kind = 'event' and new.status = 'approved' and new.lat is not null and not new.all_day
     and new.car_id is null and new.starts_at > now()
     and exists (select 1 from family_planner.cars c where c.family_id = new.family_id) then
    if exists (select 1 from family_planner.tasks t where t.event_id = new.id) then
      update family_planner.tasks
         set completed_at = null, completed_by = null
       where event_id = new.id and completed_at is not null;
    else
      select m.user_id into v_parent from family_planner.family_members m
       where m.family_id = new.family_id and m.role = 'parent'
       order by (m.user_id = new.created_by) desc, m.joined_at
       limit 1;
      select f.timezone into v_tz from family_planner.families f where f.id = new.family_id;
      if v_parent is not null then
        insert into family_planner.tasks (family_id, title, notes, due_date, assigned_to, event_id, created_by)
        values (new.family_id, left('Assign a car: ' || new.title, 200),
                'This trip has no car yet — pick one on the Map tab or in the event.',
                (new.starts_at at time zone v_tz)::date, v_parent, new.id, v_parent);
      end if;
    end if;
  else
    update family_planner.tasks
       set completed_at = now(), completed_by = auth.uid()
     where event_id = new.id and completed_at is null;
  end if;
  return new;
end;
$$;

create or replace function family_planner.auto_assign_default_cars()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update family_planner.events e
     set car_id = c.id
    from family_planner.cars c
    join family_planner.families f on f.id = c.family_id
   where c.family_id = e.family_id
     and c.is_default
     and e.car_id is null
     and e.kind = 'event'
     and e.status = 'approved'
     and e.lat is not null
     and not e.all_day
     and e.starts_at > now()
     and coalesce(e.leave_by, e.arrive_by, e.starts_at) <= now() + make_interval(hours => f.car_auto_assign_hours);
  get diagnostics n = row_count;

  -- Close "Assign a car" tasks for trips that have already started.
  update family_planner.tasks t
     set completed_at = now()
    from family_planner.events e
   where t.event_id = e.id and t.completed_at is null and e.starts_at <= now();
  return n;
end;
$$;
revoke execute on function family_planner.auto_assign_default_cars(), family_planner.sync_car_task(),
  family_planner.guard_event_write() from public, anon, authenticated;

-- Tidy existing open car tasks that no longer apply (all-day events or families without cars).
update family_planner.tasks t
   set completed_at = now()
  from family_planner.events e
 where t.event_id = e.id and t.completed_at is null
   and (e.all_day or e.starts_at <= now()
        or not exists (select 1 from family_planner.cars c where c.family_id = e.family_id));
