-- Public / private events, and invites that count as "going" unless the person declines.

-- 1. Visibility
alter table family_planner.events
  add column visibility text not null default 'public' check (visibility in ('public', 'private'));

-- Private events: only the owner, the person it's for, the driver and invitees (not declined) see them.
-- Parents also see a private event while it waits for their approval.
drop policy "members can view" on family_planner.events;
create policy "members can view" on family_planner.events for select to authenticated
  using (
    family_planner.is_family_member(family_id)
    and (
      (visibility = 'public' and (
         status = 'approved' or created_by = (select auth.uid())
         or family_planner.is_family_parent(family_id) or family_planner.is_event_invitee(id)))
      or
      (visibility = 'private' and (
         created_by = (select auth.uid()) or assigned_to = (select auth.uid()) or driver_id = (select auth.uid())
         or family_planner.is_event_invitee(id)
         or (status <> 'approved' and family_planner.is_family_parent(family_id))))
    )
  );

-- 2. Invites: you're in as soon as you're invited; you can decline (and change your mind).
update family_planner.event_invites set status = 'accepted', responded_at = coalesce(responded_at, now()) where status = 'pending';

create or replace function family_planner.guard_event_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event family_planner.events;
begin
  select * into v_event from family_planner.events e where e.id = new.event_id;
  if tg_op = 'INSERT' then
    if v_event.id is null or v_event.family_id <> new.family_id then
      raise exception 'Event not found';
    end if;
    if not exists (select 1 from family_planner.family_members m where m.family_id = new.family_id and m.user_id = new.user_id) then
      raise exception 'You can only invite people in your family';
    end if;
    if new.user_id = v_event.created_by then
      raise exception 'The owner is already part of this event';
    end if;
    new.status := 'accepted';
    new.invited_by := coalesce(auth.uid(), new.invited_by);
    new.responded_at := null;
    return new;
  end if;
  if new.event_id <> old.event_id or new.user_id <> old.user_id or new.family_id <> old.family_id then
    raise exception 'Invites cannot be moved';
  end if;
  if new.status = 'pending' then
    raise exception 'Invites are either going or declined';
  end if;
  if new.status is distinct from old.status then
    new.responded_at := now();
  end if;
  return new;
end;
$$;

create or replace function family_planner.on_event_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_owner uuid;
begin
  select e.title, e.created_by into v_title, v_owner from family_planner.events e where e.id = new.event_id;
  if tg_op = 'INSERT' then
    perform family_planner.notify(new.user_id, new.family_id, 'event_invite',
      family_planner.member_name(new.family_id, new.invited_by) || ' invited you to: ' || v_title,
      'It''s on your calendar. Open it to see the details — you can decline there.', '/calendar/');
  elsif new.status is distinct from old.status then
    perform family_planner.notify(coalesce(new.invited_by, v_owner), new.family_id, 'event_invite',
      family_planner.member_name(new.family_id, new.user_id)
        || case when new.status = 'declined' then ' declined: ' else ' is going again: ' end || v_title,
      null, '/calendar/');
  end if;
  return new;
end;
$$;
revoke execute on function family_planner.guard_event_invite(), family_planner.on_event_invite() from public, anon, authenticated;
