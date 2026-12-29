-- Pick-up (end) location on events, due times on tasks, parents-only task creation with "pick up",
-- and task templates per activity ("tasks that make an activity happen").

-- 1. Events: where it ends (can differ from the drop-off)
alter table family_planner.events
  add column end_location text check (end_location is null or char_length(end_location) <= 200),
  add column end_lat double precision check (end_lat is null or end_lat between -90 and 90),
  add column end_lng double precision check (end_lng is null or end_lng between -180 and 180),
  add constraint events_end_point check ((end_lat is null) = (end_lng is null));

-- 2. Tasks: a due time, parents create/delete, anyone can tick off or pick up an open task
alter table family_planner.tasks add column due_at timestamptz;
grant insert (due_at), update (due_at) on family_planner.tasks to authenticated;

drop policy "members can insert" on family_planner.tasks;
create policy "parents add tasks" on family_planner.tasks for insert to authenticated
  with check (family_planner.is_family_parent(family_id));
drop policy "members can delete" on family_planner.tasks;
create policy "parents delete tasks" on family_planner.tasks for delete to authenticated
  using (family_planner.is_family_parent(family_id));
drop policy "members can update" on family_planner.tasks;
create policy "parents, assignees and pick-ups can update" on family_planner.tasks for update to authenticated
  using (
    family_planner.can_write(family_id, 'tasks')
    and (family_planner.is_family_parent(family_id) or assigned_to = (select auth.uid()) or assigned_to is null)
  )
  with check (
    family_planner.can_write(family_id, 'tasks')
    and (family_planner.is_family_parent(family_id) or assigned_to = (select auth.uid()))
  );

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
  if new.assigned_to is distinct from old.assigned_to
     and not (old.assigned_to is null and new.assigned_to = v_uid) then
    raise exception 'You can only pick up an open task for yourself';
  end if;
  if new.completed_by is distinct from old.completed_by and new.completed_by is not null and new.completed_by <> v_uid then
    raise exception 'You can only tick off tasks yourself';
  end if;
  return new;
end;
$$;
create trigger tasks_guard_update before update on family_planner.tasks
  for each row execute function family_planner.guard_task_update();
revoke execute on function family_planner.guard_task_update() from public, anon, authenticated;

-- 3. Tasks that make an activity happen (family-wide, set up by parents)
create table family_planner.activity_task_templates (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references family_planner.families (id) on delete cascade,
  activity    text not null check (char_length(btrim(activity)) between 1 and 200),
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  assigned_to uuid references auth.users (id) on delete set null,
  due_when    text not null default 'before_start' check (due_when in ('day_before', 'before_start', 'by_end')),
  position    integer not null default 0,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index activity_task_templates_family_idx on family_planner.activity_task_templates (family_id, lower(btrim(activity)));
create index activity_task_templates_assigned_idx on family_planner.activity_task_templates (assigned_to);
create index activity_task_templates_created_by_idx on family_planner.activity_task_templates (created_by);

alter table family_planner.activity_task_templates enable row level security;
create policy "members see activity tasks" on family_planner.activity_task_templates for select to authenticated
  using (family_planner.is_family_member(family_id));
create policy "parents add activity tasks" on family_planner.activity_task_templates for insert to authenticated
  with check (family_planner.is_family_parent(family_id)
    and (assigned_to is null or exists (select 1 from family_planner.family_members m where m.family_id = activity_task_templates.family_id and m.user_id = assigned_to)));
create policy "parents change activity tasks" on family_planner.activity_task_templates for update to authenticated
  using (family_planner.is_family_parent(family_id))
  with check (family_planner.is_family_parent(family_id)
    and (assigned_to is null or exists (select 1 from family_planner.family_members m where m.family_id = activity_task_templates.family_id and m.user_id = assigned_to)));
create policy "parents remove activity tasks" on family_planner.activity_task_templates for delete to authenticated
  using (family_planner.is_family_parent(family_id));
grant select, delete on family_planner.activity_task_templates to authenticated;
grant insert (family_id, activity, title, assigned_to, due_when, position) on family_planner.activity_task_templates to authenticated;
grant update (activity, title, assigned_to, due_when, position) on family_planner.activity_task_templates to authenticated;
grant all on family_planner.activity_task_templates to service_role;

alter table family_planner.activity_task_templates replica identity full;
alter publication supabase_realtime add table family_planner.activity_task_templates;
create trigger activity_task_templates_log_change after insert or update or delete on family_planner.activity_task_templates
  for each row execute function family_planner.log_change();
