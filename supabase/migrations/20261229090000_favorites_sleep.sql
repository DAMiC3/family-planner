-- Personal favourites, the family sleep schedule, and the weekly "where are you sleeping?" ask.

-- ===========================================================================
-- 1. Favourites (private to each person)
-- ===========================================================================
create table family_planner.favorites (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category   text not null check (category in ('event', 'shopping', 'meal', 'task', 'activity', 'sleep')),
  value      text not null check (char_length(btrim(value)) between 1 and 200),
  created_at timestamptz not null default now()
);
create unique index favorites_unique_idx on family_planner.favorites (user_id, category, lower(btrim(value)));

alter table family_planner.favorites enable row level security;
create policy "own favourites only" on family_planner.favorites for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, delete on family_planner.favorites to authenticated;
grant all on family_planner.favorites to service_role;

-- ===========================================================================
-- 2. Sleep schedule: where each person sleeps each night
-- ===========================================================================
create table family_planner.sleep_entries (
  family_id  uuid not null references family_planner.families (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  date       date not null,
  place_name text not null check (char_length(btrim(place_name)) between 1 and 100),
  address    text check (address is null or char_length(address) <= 300),
  lat        double precision check (lat is null or lat between -90 and 90),
  lng        double precision check (lng is null or lng between -180 and 180),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (family_id, user_id, date),
  check ((lat is null) = (lng is null))
);
create index sleep_entries_family_date_idx on family_planner.sleep_entries (family_id, date);
create index sleep_entries_user_idx on family_planner.sleep_entries (user_id);
create index sleep_entries_updated_by_idx on family_planner.sleep_entries (updated_by);

alter table family_planner.sleep_entries enable row level security;
create policy "family sees sleep schedule" on family_planner.sleep_entries for select to authenticated
  using (family_planner.is_family_member(family_id));
-- You fill in your own nights; parents can fill them in for anyone in the family.
create policy "add own sleep (or parents)" on family_planner.sleep_entries for insert to authenticated
  with check (
    family_planner.is_family_member(family_id)
    and exists (select 1 from family_planner.family_members m where m.family_id = sleep_entries.family_id and m.user_id = sleep_entries.user_id)
    and (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id))
  );
create policy "change own sleep (or parents)" on family_planner.sleep_entries for update to authenticated
  using (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id))
  with check (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id));
create policy "remove own sleep (or parents)" on family_planner.sleep_entries for delete to authenticated
  using (user_id = (select auth.uid()) or family_planner.is_family_parent(family_id));
grant select, insert, update, delete on family_planner.sleep_entries to authenticated;
grant all on family_planner.sleep_entries to service_role;

create or replace function family_planner.stamp_sleep_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger sleep_entries_stamp before insert or update on family_planner.sleep_entries
  for each row execute function family_planner.stamp_sleep_entry();
create trigger sleep_entries_log_change after insert or update or delete on family_planner.sleep_entries
  for each row execute function family_planner.log_change();

alter table family_planner.sleep_entries replica identity full;
alter publication supabase_realtime add table family_planner.sleep_entries;

-- ===========================================================================
-- 3. Weekly ask (every Wednesday from 09:00 family time) for a period parents choose
-- ===========================================================================
alter table family_planner.families
  add column sleep_ask_period text check (sleep_ask_period in ('weekend', 'next7', 'nextweek')),
  add column sleep_ask_last_sent date;
grant update (sleep_ask_period) on family_planner.families to authenticated;

-- Period asked about on Wednesday `p_wed`: weekend = Fri–Sun, next7 = Thu–next Wed, nextweek = Mon–Sun.
create or replace function family_planner.sleep_period(p_period text, p_wed date)
returns table (start_date date, end_date date)
language sql
immutable
set search_path = ''
as $$
  select case p_period when 'weekend' then p_wed + 2 when 'next7' then p_wed + 1 else p_wed + 5 end,
         case p_period when 'weekend' then p_wed + 4 when 'next7' then p_wed + 7 else p_wed + 11 end;
$$;

create or replace function family_planner.send_sleep_asks()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  f record;
  v_local timestamp;
  v_start date;
  v_end date;
  n integer := 0;
begin
  for f in select * from family_planner.families where sleep_ask_period is not null loop
    v_local := now() at time zone f.timezone;
    continue when extract(dow from v_local) <> 3 or extract(hour from v_local) < 9;
    continue when f.sleep_ask_last_sent = v_local::date;
    select p.start_date, p.end_date into v_start, v_end from family_planner.sleep_period(f.sleep_ask_period, v_local::date) p;
    perform family_planner.notify(m.user_id, f.id, 'sleep_ask',
      'Where are you sleeping? 🛏️',
      'Fill in your sleep info for ' || to_char(v_start, 'Dy FMDD Mon') || ' – ' || to_char(v_end, 'Dy FMDD Mon') || '.',
      '/sleep/')
    from family_planner.family_members m where m.family_id = f.id;
    update family_planner.families set sleep_ask_last_sent = v_local::date where id = f.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function family_planner.send_sleep_asks() from public, anon, authenticated;
revoke execute on function family_planner.stamp_sleep_entry() from public, anon, authenticated;

select cron.schedule('family-planner-sleep-asks', '7 * * * *', 'select family_planner.send_sleep_asks()');
