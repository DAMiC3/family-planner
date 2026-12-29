-- Fix: tidying the people list reordered it on every save, so ticking off a shared task looked like
-- "changing who's on it". Only tidy when the list really changes, and keep the original order.
create or replace function family_planner.check_task_people()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.assigned_to := null; -- the old single-person column is no longer used
  if tg_op = 'UPDATE' and new.assignees is not distinct from old.assignees then
    return new;
  end if;
  new.assignees := coalesce(array(
    select x from unnest(new.assignees) with ordinality t(x, i)
    where x is not null group by x order by min(i)
  ), '{}');
  if exists (
    select 1 from unnest(new.assignees) a
    where not exists (select 1 from family_planner.family_members m where m.family_id = new.family_id and m.user_id = a)
  ) then
    raise exception 'Tasks can only be given to people in your family';
  end if;
  return new;
end;
$$;
revoke execute on function family_planner.check_task_people() from public, anon, authenticated;
