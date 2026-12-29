-- Several people per task, and activity tasks due X minutes before/after the start or end of the event.

-- 1. Tasks: a list of people (empty = anyone can pick it up)
alter table family_planner.tasks add column assignees uuid[] not null default '{}' check (cardinality(assignees) <= 50);
update family_planner.tasks set assignees = array[assigned_to] where assigned_to is not null;
create index tasks_assignees_idx on family_planner.tasks using gin (assignees);
grant insert (assignees), update (assignees) on family_planner.tasks to authenticated;

drop policy "parents, assignees and pick-ups can update" on family_planner.tasks;
create policy "parents, assignees and pick-ups can update" on family_planner.tasks for update to authenticated
  using (
    family_planner.can_write(family_id, 'tasks')
    and (family_planner.is_family_parent(family_id) or (select auth.uid()) = any (assignees) or cardinality(assignees) = 0)
  )
  with check (
    family_planner.can_write(family_id, 'tasks')
    and (family_planner.is_family_parent(family_id) or (select auth.uid()) = any (assignees))
  );

-- Everyone on a task must be in the family.
create or replace function family_planner.check_task_people()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.assignees := array(select distinct x from unnest(new.assignees) x where x is not null);
  if exists (
    select 1 from unnest(new.assignees) a
    where not exists (select 1 from family_planner.family_members m where m.family_id = new.family_id and m.user_id = a)
  ) then
    raise exception 'Tasks can only be given to people in your family';
  end if;
  new.assigned_to := null; -- the old single-person column is no longer used
  return new;
end;
$$;
create trigger tasks_check_people before insert or update on family_planner.tasks
  for each row execute function family_planner.check_task_people();
revoke execute on function family_planner.check_task_people() from public, anon, authenticated;

create or replace function family_planner.guard_task_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or family_planner.is_family_parent(old.family_id) then
    return new;
  end if;
  if new.title is distinct from old.title or new.notes is distinct from old.notes
     or new.due_date is distinct from old.due_date or new.due_at is distinct from old.due_at
     or new.points is distinct from old.points or new.event_id is distinct from old.event_id
     or new.family_id is distinct from old.family_id or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Only parents can change tasks';
  end if;
  if new.assignees is distinct from old.assignees
     and not (cardinality(old.assignees) = 0 and new.assignees = array[v_uid]) then
    raise exception 'You can only pick up an open task for yourself';
  end if;
  if new.completed_by is distinct from old.completed_by and new.completed_by is not null and new.completed_by <> v_uid then
    raise exception 'You can only tick off tasks yourself';
  end if;
  return new;
end;
$$;

-- Notify everyone newly on a task (not the person who did it).
create or replace function family_planner.on_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform family_planner.notify(a, new.family_id, 'task',
    'New task for you: ' || new.title, 'From ' || family_planner.member_name(new.family_id, auth.uid()), '/tasks/')
  from unnest(new.assignees) a
  where a is distinct from auth.uid()
    and (tg_op = 'INSERT' or not (a = any (old.assignees)));
  return new;
end;
$$;
drop trigger if exists tasks_notify on family_planner.tasks;
create trigger tasks_notify after insert or update of assignees on family_planner.tasks
  for each row execute function family_planner.on_task_change();

-- 2. Activity tasks: several people, and "X minutes before/after the start or end"
alter table family_planner.activity_task_templates
  add column assignees uuid[] not null default '{}' check (cardinality(assignees) <= 50),
  add column anchor text not null default 'start' check (anchor in ('start', 'end')),
  add column offset_minutes integer not null default 0 check (offset_minutes between -43200 and 43200);
update family_planner.activity_task_templates set
  assignees = case when assigned_to is null then '{}' else array[assigned_to] end,
  anchor = case when due_when = 'by_end' then 'end' else 'start' end,
  offset_minutes = case when due_when = 'day_before' then -1440 else 0 end;
grant insert (assignees, anchor, offset_minutes), update (assignees, anchor, offset_minutes) on family_planner.activity_task_templates to authenticated;

drop policy "parents add activity tasks" on family_planner.activity_task_templates;
create policy "parents add activity tasks" on family_planner.activity_task_templates for insert to authenticated
  with check (family_planner.is_family_parent(family_id)
    and not exists (select 1 from unnest(assignees) a where not exists (
      select 1 from family_planner.family_members m where m.family_id = activity_task_templates.family_id and m.user_id = a)));
drop policy "parents change activity tasks" on family_planner.activity_task_templates;
create policy "parents change activity tasks" on family_planner.activity_task_templates for update to authenticated
  using (family_planner.is_family_parent(family_id))
  with check (family_planner.is_family_parent(family_id)
    and not exists (select 1 from unnest(assignees) a where not exists (
      select 1 from family_planner.family_members m where m.family_id = activity_task_templates.family_id and m.user_id = a)));
