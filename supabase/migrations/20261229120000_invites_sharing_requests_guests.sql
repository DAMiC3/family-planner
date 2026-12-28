-- Tick-who's-going events, per-person repeating/once-off sharing times, sleep requests and guests.

-- ===========================================================================
-- 1. Events: the creator can make an event just for other people
-- ===========================================================================
alter table family_planner.events add column owner_going boolean not null default true;

-- Old "for everyone" events (nobody specific) become events everyone is ticked on.
alter table family_planner.event_invites disable trigger user;
insert into family_planner.event_invites (event_id, user_id, family_id, status, invited_by)
select e.id, m.user_id, e.family_id, 'accepted', e.created_by
from family_planner.events e
join family_planner.family_members m on m.family_id = e.family_id and m.user_id <> e.created_by
where e.kind = 'event' and e.assigned_to is null and e.visibility = 'public' and e.starts_at > now()
  and not exists (select 1 from family_planner.event_invites i where i.event_id = e.id)
on conflict do nothing;
alter table family_planner.event_invites enable trigger user;

-- Only the person who made an event decides whether it's public or private.
create or replace function family_planner.guard_event_visibility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.visibility is distinct from old.visibility and old.created_by is distinct from auth.uid() then
    raise exception 'Only the person who made this event can make it public or private';
  end if;
  return new;
end;
$$;
create trigger events_guard_visibility before update on family_planner.events
  for each row execute function family_planner.guard_event_visibility();
revoke execute on function family_planner.guard_event_visibility() from public, anon, authenticated;

-- ===========================================================================
-- 2. Sharing times: repeating (days) or once-off (a date), for chosen people
-- ===========================================================================
alter table family_planner.location_windows
  add column date date,
  add column user_ids uuid[] check (user_ids is null or cardinality(user_ids) between 1 and 50),
  add constraint location_windows_repeat_or_once check (date is null or days is null);

create or replace function family_planner.can_share_location(p_family_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with n as (select now() at time zone f.timezone as t from family_planner.families f where f.id = p_family_id)
  select exists (
    select 1 from family_planner.location_windows w, n
    where w.family_id = p_family_id
      and (w.user_ids is null or p_user_id = any (w.user_ids))
      and (
        -- e.g. 07:00–18:00 on that day
        (w.start_time <= w.end_time and n.t::time >= w.start_time and n.t::time < w.end_time
          and case when w.date is not null then n.t::date = w.date
                   else w.days is null or extract(dow from n.t)::smallint = any (w.days) end)
        -- e.g. 20:00–06:00: the evening belongs to that day, the early morning to the next
        or (w.start_time > w.end_time and (
             (n.t::time >= w.start_time
               and case when w.date is not null then n.t::date = w.date
                        else w.days is null or extract(dow from n.t)::smallint = any (w.days) end)
          or (n.t::time < w.end_time
               and case when w.date is not null then n.t::date = w.date + 1
                        else w.days is null or ((extract(dow from n.t)::int + 6) % 7)::smallint = any (w.days) end)))
      )
  );
$$;
revoke execute on function family_planner.can_share_location(uuid, uuid) from public, anon;
grant execute on function family_planner.can_share_location(uuid, uuid) to authenticated, service_role;

drop policy "family sees locations during sharing times" on family_planner.member_locations;
drop policy "share own location during sharing times" on family_planner.member_locations;
drop policy "update own location during sharing times" on family_planner.member_locations;
create policy "family sees locations during sharing times" on family_planner.member_locations for select to authenticated
  using (family_planner.is_family_member(family_id) and family_planner.can_share_location(family_id, user_id));
create policy "share own location during sharing times" on family_planner.member_locations for insert to authenticated
  with check (user_id = (select auth.uid()) and family_planner.is_family_member(family_id) and family_planner.can_share_location(family_id, user_id));
create policy "update own location during sharing times" on family_planner.member_locations for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and family_planner.can_share_location(family_id, user_id));
drop function family_planner.can_share_location(uuid);

-- ===========================================================================
-- 3. Sleep: guests on a night, sleep requests, Wednesday message only when requested
-- ===========================================================================
alter table family_planner.favorites drop constraint favorites_category_check;
alter table family_planner.favorites add constraint favorites_category_check
  check (category in ('event', 'shopping', 'meal', 'task', 'activity', 'sleep', 'guest'));

alter table family_planner.sleep_entries
  add column guests text[] not null default '{}'
  check (cardinality(guests) <= 20 and char_length(array_to_string(guests, ',')) <= 1500);

create table family_planner.sleep_requests (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references family_planner.families (id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  user_ids    uuid[] check (user_ids is null or cardinality(user_ids) between 1 and 50),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  notified_at timestamptz,
  check (end_date >= start_date and end_date - start_date <= 31)
);
create index sleep_requests_family_idx on family_planner.sleep_requests (family_id, end_date);
create index sleep_requests_created_by_idx on family_planner.sleep_requests (created_by);

alter table family_planner.sleep_requests enable row level security;
create policy "members see sleep requests" on family_planner.sleep_requests for select to authenticated
  using (family_planner.is_family_member(family_id));
create policy "parents add sleep requests" on family_planner.sleep_requests for insert to authenticated
  with check (family_planner.is_family_parent(family_id) and start_date >= (now() at time zone 'UTC')::date - 1);
create policy "parents remove sleep requests" on family_planner.sleep_requests for delete to authenticated
  using (family_planner.is_family_parent(family_id));
grant select, delete on family_planner.sleep_requests to authenticated;
grant insert (family_id, start_date, end_date, user_ids) on family_planner.sleep_requests to authenticated;
grant all on family_planner.sleep_requests to service_role;

alter table family_planner.sleep_requests replica identity full;
alter publication supabase_realtime add table family_planner.sleep_requests;
create trigger sleep_requests_log_change after insert or update or delete on family_planner.sleep_requests
  for each row execute function family_planner.log_change();

-- Send "Where are you sleeping?" to the people a request is for, once.
create or replace function family_planner.send_sleep_request(p_request family_planner.sleep_requests)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform family_planner.notify(m.user_id, p_request.family_id, 'sleep_ask',
    'Where are you sleeping? 🛏️',
    'Fill in your sleep info for ' || to_char(p_request.start_date, 'Dy FMDD Mon')
      || case when p_request.end_date > p_request.start_date then ' – ' || to_char(p_request.end_date, 'Dy FMDD Mon') else '' end || '.',
    '/sleep/')
  from family_planner.family_members m
  where m.family_id = p_request.family_id and (p_request.user_ids is null or m.user_id = any (p_request.user_ids));
  update family_planner.sleep_requests set notified_at = now() where id = p_request.id;
end;
$$;

-- A request that starts before next Wednesday's message would go out is sent straight away.
create or replace function family_planner.on_sleep_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_next_wed date;
begin
  select (now() at time zone f.timezone)::date into v_today from family_planner.families f where f.id = new.family_id;
  v_next_wed := v_today + ((3 - extract(dow from v_today)::int + 7) % 7);
  if v_next_wed = v_today then v_next_wed := v_today + 7; end if;
  if new.start_date <= v_next_wed then
    perform family_planner.send_sleep_request(new);
  end if;
  return null;
end;
$$;
create trigger sleep_requests_notify after insert on family_planner.sleep_requests
  for each row execute function family_planner.on_sleep_request();

-- Every Wednesday from 09:00 (family time): only requests for the coming week, and only once.
create or replace function family_planner.send_sleep_asks()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r family_planner.sleep_requests;
  n integer := 0;
begin
  for r in
    select q.* from family_planner.sleep_requests q
    join family_planner.families f on f.id = q.family_id
    where q.notified_at is null
      and extract(dow from now() at time zone f.timezone) = 3
      and extract(hour from now() at time zone f.timezone) >= 9
      and q.start_date <= (now() at time zone f.timezone)::date + 7
      and q.end_date >= (now() at time zone f.timezone)::date
  loop
    perform family_planner.send_sleep_request(r);
    n := n + 1;
  end loop;
  return n;
end;
$$;
update family_planner.families set sleep_ask_period = null where sleep_ask_period is not null;
revoke execute on function family_planner.send_sleep_request(family_planner.sleep_requests), family_planner.on_sleep_request(), family_planner.send_sleep_asks()
  from public, anon, authenticated;
