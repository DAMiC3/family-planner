-- The old "assign a car" feature allowed one task per event. Activities send several tasks per event.
drop index if exists family_planner.tasks_one_per_event;
create index if not exists tasks_event_idx on family_planner.tasks (event_id) where event_id is not null;
