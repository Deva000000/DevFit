-- Read-only weekly summary for the trainer dashboard. Additive: no existing
-- table, function or saved record changes. The app keeps working without it.
set lock_timeout = '3s';
set statement_timeout = '20s';

-- Last seven Malaysia-time days for each active client of one trainer. Every
-- value honours the client's own sharing switches and sharing start date, and
-- only daily totals leave the database: no food names, sets or notes.
create or replace function public.devfit_coach_overview(p_actor text) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  first_day date := (now() at time zone 'Asia/Kuala_Lumpur')::date-6;
  l record; wk jsonb; nu jsonb; ci jsonb; raw jsonb; week jsonb; items jsonb := '[]';
begin
  if not exists(select 1 from public.devfit_subscribers where email=p_actor and approved is true)
    or not exists(select 1 from devfit_coach_private.profiles where email=p_actor and enabled is true) then
    return jsonb_build_object('status','forbidden');
  end if;
  for l in
    select v.*,a.start_date,coalesce(nullif(btrim(a.name),''),v.invited_email) name,
      (select (max(r.created_at) at time zone 'Asia/Kuala_Lumpur')::date from devfit_coach_private.reviews r where r.link=v.id) last_review
    from devfit_coach_private.links v
      join public.devfit_subscribers a on a.email=v.client and a.approved is true
    where v.coach=p_actor and v.state='active' order by v.created_at limit 50
  loop
    wk:=null; nu:=null; ci:=null;
    -- Cut each document down to the week once, then read days from the slice.
    if l.shared_from is not null and l.workouts then
      select data into raw from public.devfit_data where email=l.client and data_type='workouts';
      select jsonb_build_object('sessions',coalesce(jsonb_agg(s),'[]')) into wk from (
        select s from jsonb_array_elements(devfit_coach_private.arr(raw->'sessions')) s
        union all
        select s from jsonb_array_elements(devfit_coach_private.arr(raw->'cycleArchive')) a
          cross join lateral jsonb_array_elements(devfit_coach_private.arr(a->'sessions')) s
      ) z where s->>'date' between first_day::text and today::text;
    end if;
    if l.shared_from is not null and l.nutrition then
      select case when jsonb_typeof(data->'days')='object' then data->'days' else '{}'::jsonb end into raw
        from public.devfit_data where email=l.client and data_type='nutrition';
      select jsonb_build_object('days',coalesce(jsonb_object_agg(k,raw->k) filter(where raw ? k),'{}')) into nu
        from (select (first_day+i)::text k from generate_series(0,6) i) z;
    end if;
    if l.shared_from is not null and l.checkins then
      select jsonb_build_object('programs',data->'programs','activeProgramId',data->'activeProgramId','programStart',data->'programStart',
        'bw',data->'bw','steps',data->'steps','sleep',data->'sleep') into ci
        from public.devfit_data where email=l.client and data_type='progress';
    end if;
    select jsonb_agg(jsonb_build_object('day',z.dt,
      'trained',case when z.open and l.workouts then devfit_coach_private.logged(wk,z.dt) end,
      'kcal',z.food->'kcal','protein',z.food->'protein',
      'weight',z.checks->'weight','steps',z.checks->'steps','sleep',z.checks->'sleep') order by z.dt) into week
    from (
      select d.dt,d.open,
        case when d.open and l.nutrition then devfit_coach_private.macros(nu,d.dt) end food,
        case when d.open and l.checkins then devfit_coach_private.checkin(ci,d.dt,l.start_date) end checks
      from (select first_day+i dt,coalesce(first_day+i>=l.shared_from,false) open from generate_series(0,6) i) d
    ) z;
    items:=items||jsonb_build_array(jsonb_build_object('id',l.id,'name',l.name,'revision',l.revision,'planDay',l.plan_day,
      'sharedFrom',l.shared_from,'scopes',jsonb_build_object('workouts',l.workouts,'nutrition',l.nutrition,'checkins',l.checkins),
      'lastReview',l.last_review,'days',week,
      'plan',jsonb_build_object(
        'training',(select coalesce(jsonb_agg(jsonb_array_length(devfit_coach_private.arr(d->'exercises'))>0 order by n),'[]')
          from jsonb_array_elements(devfit_coach_private.arr(l.plan->'schedule')) with ordinality x(d,n)),
        'kcal',l.plan#>'{nutrition,kcal}','protein',l.plan#>'{nutrition,protein}',
        'steps',l.plan->'steps','sleepMinutes',l.plan->'sleepMinutes')));
  end loop;
  return jsonb_build_object('status','ok','today',today,'clients',items);
end $$;
revoke all on function public.devfit_coach_overview(text) from public,anon,authenticated;
grant execute on function public.devfit_coach_overview(text) to service_role;
