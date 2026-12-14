-- accept_invite may upgrade the role of someone who already joined with the family code:
-- allow a role change by a non-parent only when it matches a still-open email invite for them.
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
