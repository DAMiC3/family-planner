-- Only ask people who still have nights to fill in (someone who already filled in every asked night gets no message).
create or replace function family_planner.send_sleep_request(p_request family_planner.sleep_requests)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date;
begin
  select (now() at time zone f.timezone)::date into v_today from family_planner.families f where f.id = p_request.family_id;
  perform family_planner.notify(m.user_id, p_request.family_id, 'sleep_ask',
    'Where are you sleeping? 🛏️',
    'Fill in your sleep info for ' || to_char(p_request.start_date, 'Dy FMDD Mon')
      || case when p_request.end_date > p_request.start_date then ' – ' || to_char(p_request.end_date, 'Dy FMDD Mon') else '' end || '.',
    '/sleep/')
  from family_planner.family_members m
  where m.family_id = p_request.family_id
    and (p_request.user_ids is null or m.user_id = any (p_request.user_ids))
    -- at least one asked night (not already over) still missing for this person
    and exists (
      select 1 from generate_series(greatest(p_request.start_date, v_today), p_request.end_date, interval '1 day') g(night)
      where not exists (
        select 1 from family_planner.sleep_entries s
        where s.family_id = p_request.family_id and s.user_id = m.user_id and s.date = g.night::date
      )
    );
  update family_planner.sleep_requests set notified_at = now() where id = p_request.id;
end;
$$;
revoke execute on function family_planner.send_sleep_request(family_planner.sleep_requests) from public, anon, authenticated;
