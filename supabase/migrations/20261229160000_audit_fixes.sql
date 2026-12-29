-- Fixes from the full app audit.

-- 1. History never shows private events (or who's invited to them).
create or replace function family_planner.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_family uuid;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return null;
  end if;
  v_row := coalesce(v_new, v_old);
  if tg_table_name = 'events' and (coalesce(v_new ->> 'visibility', '') = 'private' or coalesce(v_old ->> 'visibility', '') = 'private') then
    return null;
  end if;
  if tg_table_name = 'event_invites' and exists (
    select 1 from family_planner.events e where e.id = (v_row ->> 'event_id')::uuid and e.visibility = 'private'
  ) then
    return null;
  end if;
  v_family := case when tg_table_name = 'families' then (v_row ->> 'id')::uuid else (v_row ->> 'family_id')::uuid end;
  if v_family is null or not exists (select 1 from family_planner.families f where f.id = v_family) then
    return null;
  end if;
  insert into family_planner.change_log (family_id, table_name, row_id, action, changed_by, old_data, new_data)
  values (
    v_family, tg_table_name,
    coalesce(v_row ->> 'id', (v_row ->> 'family_id') || ':' || (v_row ->> 'user_id')),
    lower(tg_op), auth.uid(), v_old, v_new);
  return null;
end;
$$;
delete from family_planner.change_log
where (table_name = 'events' and (new_data ->> 'visibility' = 'private' or old_data ->> 'visibility' = 'private'))
   or (table_name = 'event_invites' and exists (
        select 1 from family_planner.events e
        where e.id = coalesce(new_data ->> 'event_id', old_data ->> 'event_id')::uuid and e.visibility = 'private'));

-- 2. Who's invited is only visible to people who can see the event itself.
drop policy "members can view event invites" on family_planner.event_invites;
create policy "members can view event invites" on family_planner.event_invites for select to authenticated
  using (family_planner.is_family_member(family_id) and exists (select 1 from family_planner.events e where e.id = event_id));

-- 3. Someone who declined a private event can still see it (so "I'm going after all" works).
create or replace function family_planner.was_invited(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from family_planner.event_invites i where i.event_id = p_event_id and i.user_id = auth.uid());
$$;
revoke execute on function family_planner.was_invited(uuid) from public, anon;
grant execute on function family_planner.was_invited(uuid) to authenticated;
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
         or family_planner.was_invited(id)
         or (status <> 'approved' and family_planner.is_family_parent(family_id))))
    )
  );

-- 4. Only the creator or a parent can untick the creator (an invited co-owner can't).
create or replace function family_planner.guard_event_visibility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.visibility is distinct from old.visibility and old.created_by is distinct from auth.uid() then
    raise exception 'Only the person who made this event can make it public or private';
  end if;
  if auth.uid() is not null and new.owner_going is distinct from old.owner_going
     and old.created_by is distinct from auth.uid() and not family_planner.is_family_parent(old.family_id) then
    raise exception 'Only the person who made this event (or a parent) can change whether they''re going';
  end if;
  return new;
end;
$$;

-- 5. Sleep entries can't be moved to another family, and ex-members can't edit old rows.
drop policy "change own sleep (or parents)" on family_planner.sleep_entries;
create policy "change own sleep (or parents)" on family_planner.sleep_entries for update to authenticated
  using (family_planner.is_family_member(family_id) and (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id)))
  with check (
    family_planner.is_family_member(family_id)
    and exists (select 1 from family_planner.family_members m where m.family_id = sleep_entries.family_id and m.user_id = sleep_entries.user_id)
    and (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id))
  );
drop policy "remove own sleep (or parents)" on family_planner.sleep_entries;
create policy "remove own sleep (or parents)" on family_planner.sleep_entries for delete to authenticated
  using (family_planner.is_family_member(family_id) and (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id)));

-- 6. Location times come from the server clock, not the phone's.
create or replace function family_planner.stamp_location()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger member_locations_stamp before insert or update on family_planner.member_locations
  for each row execute function family_planner.stamp_location();
revoke execute on function family_planner.stamp_location() from public, anon, authenticated;

-- 7. House rules that run past midnight: the early-morning part belongs to the day the rule starts.
create or replace function family_planner.can_write(p_family_id uuid, p_area family_planner.rule_area)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role family_planner.member_role;
  v_local timestamp;
begin
  select m.role into v_role from family_planner.family_members m
   where m.family_id = p_family_id and m.user_id = v_uid;
  if v_role is null then
    return false;
  end if;
  if v_role = 'parent' then
    return true;
  end if;
  select now() at time zone f.timezone into v_local from family_planner.families f where f.id = p_family_id;

  return not exists (
    select 1 from family_planner.member_rules r,
      lateral (select case when r.start_time > r.end_time and v_local::time < r.end_time then v_local - interval '1 day' else v_local end as d) eff
    where r.family_id = p_family_id
      and (r.area = 'everything' or r.area = p_area)
      and (r.target_user = v_uid or (r.target_user is null and (r.target_role is null or r.target_role = v_role)))
      and (r.days is null or extract(dow from eff.d)::smallint = any (r.days))
      and (r.start_date is null or eff.d::date >= r.start_date)
      and (r.end_date is null or eff.d::date <= r.end_date)
      and (
        r.start_time is null
        or (r.start_time <= r.end_time and v_local::time >= r.start_time and v_local::time < r.end_time)
        or (r.start_time > r.end_time and (v_local::time >= r.start_time or v_local::time < r.end_time))
      )
  );
end;
$$;
