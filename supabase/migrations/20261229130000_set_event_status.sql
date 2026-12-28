-- Approving a child's PRIVATE event hides it from the parent the moment it's approved, which a plain
-- UPDATE can't do under row-level security. Parents approve/decline through this checked function instead.
create or replace function family_planner.set_event_status(p_event_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_family uuid;
begin
  if p_status not in ('approved', 'declined') then
    raise exception 'Choose approve or decline';
  end if;
  select e.family_id into v_family from family_planner.events e where e.id = p_event_id;
  if v_family is null then
    raise exception 'That event no longer exists';
  end if;
  if not family_planner.is_family_parent(v_family) then
    raise exception 'Only parents can approve events';
  end if;
  update family_planner.events set status = p_status where id = p_event_id;
end;
$$;
revoke execute on function family_planner.set_event_status(uuid, text) from public, anon;
grant execute on function family_planner.set_event_status(uuid, text) to authenticated;
