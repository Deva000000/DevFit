-- Coach data is not served directly by PostgREST. Existing app data and Pro
-- entitlements are never mutated by coaching operations.
set lock_timeout = '3s';
set statement_timeout = '20s';
create schema devfit_coach_private;
revoke all on schema devfit_coach_private from public, anon, authenticated, service_role;

create table devfit_coach_private.profiles (
  email text primary key references public.devfit_subscribers(email) on delete cascade,
  enabled boolean not null default true,
  seats integer not null default 10 check(seats between 1 and 50),
  team text not null default '' check(length(team)<=60),
  contact_email text not null default '' check(length(contact_email)<=254),
  phone text not null default '' check(length(phone)<=16),
  updated_at timestamptz not null default now()
);
create table devfit_coach_private.links (
  id uuid primary key default gen_random_uuid(),
  coach text not null references devfit_coach_private.profiles(email) on delete cascade,
  invited_email text not null check(length(invited_email)<=254),
  client text references public.devfit_subscribers(email) on delete cascade,
  state text not null default 'invited' check(state in ('invited','active','ended')),
  expires_at timestamptz not null default now()+interval '7 days',
  shared_from date,
  workouts boolean not null default false,
  nutrition boolean not null default false,
  checkins boolean not null default false,
  plan jsonb not null default '{}' check(jsonb_typeof(plan)='object' and octet_length(plan::text)<=24000),
  revision integer not null default 0,
  plan_day date,
  created_at timestamptz not null default now(),
  check (coach<>invited_email and (client is null or client=invited_email)
    and (state<>'active' or client is not null))
);
create index coach_links_coach_state on devfit_coach_private.links(coach,state);
create index coach_links_client on devfit_coach_private.links(client);
create index coach_links_inbox on devfit_coach_private.links(invited_email,expires_at) where state='invited';
create unique index coach_one_active_link on devfit_coach_private.links(client) where state='active';
create unique index coach_one_open_invite on devfit_coach_private.links(coach,invited_email) where state='invited';
create table devfit_coach_private.reviews (
  link uuid not null references devfit_coach_private.links(id) on delete cascade,
  id uuid not null,
  day date not null,
  note text not null check(length(note) between 1 and 2000),
  created_at timestamptz not null default now(),
  primary key(link,id)
);
create index coach_reviews_latest on devfit_coach_private.reviews(link,created_at desc);
alter table devfit_coach_private.profiles enable row level security;
alter table devfit_coach_private.links enable row level security;
alter table devfit_coach_private.reviews enable row level security;
revoke all on all tables in schema devfit_coach_private from public,anon,authenticated,service_role;

create function devfit_coach_private.arr(v jsonb) returns jsonb
language sql immutable set search_path=pg_catalog as $$
  select case when jsonb_typeof(v)='array' then v else '[]'::jsonb end
$$;
create function devfit_coach_private.num(v text, lo numeric, hi numeric) returns numeric
language sql immutable set search_path=pg_catalog as $$
  select case when v ~ '^-?[0-9]{1,8}(\.[0-9]{1,8})?$'
    then case when v::numeric between lo and hi then v::numeric end end
$$;
create function devfit_coach_private.day(v text) returns date
language plpgsql immutable set search_path=pg_catalog as $$
begin
  if v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return v::date; end if;
  return null;
exception when datetime_field_overflow or invalid_datetime_format then return null;
end $$;

-- Known saved set fields only: never send whole workout plans, notes or logs for another day.
create function devfit_coach_private.training(doc jsonb, dt date) returns jsonb
language sql stable set search_path=pg_catalog as $$
 with sessions as (
   select s,0 source from jsonb_array_elements(devfit_coach_private.arr(doc->'sessions')) s where s->>'date'=dt::text
   union all
   select s,1 source from jsonb_array_elements(devfit_coach_private.arr(doc->'cycleArchive')) a
     cross join lateral jsonb_array_elements(devfit_coach_private.arr(a->'sessions')) s where s->>'date'=dt::text
 ), distinct_sessions as (
   select distinct on (coalesce(s->>'workoutId',s::text)) s from sessions
   order by coalesce(s->>'workoutId',s::text), source,
     case when s->>'mts' ~ '^[0-9]{1,16}$' then (s->>'mts')::bigint else 0 end desc
 ), exercises as (
   select left(coalesce(nullif(btrim(l->>'name'),''),nullif(btrim(old_name.name),''),'Exercise'),100) as name,
     left(coalesce(nullif(btrim(s->>'workoutName'),''),nullif(btrim(s->>'name'),''),'Workout'),100) as workout,
     z.sets
   from distinct_sessions cross join lateral jsonb_array_elements(devfit_coach_private.arr(s->'logs')) l
   left join lateral (
     select e->>'name' name from jsonb_array_elements(devfit_coach_private.arr(doc#>'{plan,workouts}')) w
        cross join lateral jsonb_array_elements(devfit_coach_private.arr(w->'exercises')) e
     where w->>'id'=s->>'workoutId' and e->>'id'=l->>'exId' limit 1
   ) old_name on true
   cross join lateral (
     select jsonb_agg(jsonb_strip_nulls(to_jsonb(t) - 'ord') order by ord) as sets from (
       select devfit_coach_private.num(x->>'reps',1,10000) reps,devfit_coach_private.num(x->>'weight',0,2000) weight,
         devfit_coach_private.num(x->>'min',0.01,1440) min,devfit_coach_private.num(x->>'km',0.01,1000) km,ord
       from jsonb_array_elements(devfit_coach_private.arr(l->'sets')) with ordinality a(x,ord) limit 100
     ) t where reps is not null or min is not null or km is not null
   ) z where z.sets is not null limit 100
 )
 select coalesce(jsonb_agg(to_jsonb(exercises)),'[]'::jsonb) from exercises
$$;
create function devfit_coach_private.macros(doc jsonb, dt date) returns jsonb
language sql stable set search_path=pg_catalog as $$
 select case when count(*)>0 then jsonb_build_object(
  'kcal',round(coalesce(sum(devfit_coach_private.num(i->>'cal',0,50000)),0)),
  'protein',round(coalesce(sum(devfit_coach_private.num(i->>'p',0,10000)),0)),
  'carbs',round(coalesce(sum(devfit_coach_private.num(i->>'c',0,10000)),0)),
  'fat',round(coalesce(sum(devfit_coach_private.num(i->>'f',0,10000)),0)),
  'items',count(*)) end
 from jsonb_array_elements(devfit_coach_private.arr(doc->'days'->(dt::text)->'meals')) m
 cross join lateral jsonb_array_elements(devfit_coach_private.arr(m->'items')) i
 where jsonb_typeof(i)='object'
$$;
create function devfit_coach_private.logged(doc jsonb, dt date) returns boolean
language sql stable set search_path=pg_catalog as $$
 select exists(
   select 1 from (
     select s from jsonb_array_elements(devfit_coach_private.arr(doc->'sessions')) s where s->>'date'=dt::text
     union all
     select s from jsonb_array_elements(devfit_coach_private.arr(doc->'cycleArchive')) a
       cross join lateral jsonb_array_elements(devfit_coach_private.arr(a->'sessions')) s where s->>'date'=dt::text
   ) days
   cross join lateral jsonb_array_elements(devfit_coach_private.arr(s->'logs')) l
   cross join lateral jsonb_array_elements(devfit_coach_private.arr(l->'sets')) st
   where devfit_coach_private.num(st->>'reps',1,10000)>0
      or devfit_coach_private.num(st->>'min',0.01,1440)>0
      or devfit_coach_private.num(st->>'km',0.01,1000)>0
 )
$$;
create function devfit_coach_private.checkin(doc jsonb, dt date, fallback date) returns jsonb
language sql stable set search_path=pg_catalog as $$
 with programs as (
  select p, devfit_coach_private.day(p->>'start') anchor,
   case when p->>'id'=doc->>'activeProgramId' then 1 else 0 end as priority
  from jsonb_array_elements(devfit_coach_private.arr(doc->'programs')) p
  union all select doc,coalesce(devfit_coach_private.day(doc->>'programStart'),fallback),2
 ), offsets as (
  select p,priority, dt-(anchor-(extract(isodow from anchor)::int-1)) i,anchor from programs where dt>=anchor
 ), metrics as (
  select priority,anchor,
   devfit_coach_private.num(p->'bw'->(i/7)->>(i%7),1,1000) weight,
   devfit_coach_private.num(p->'steps'->(i/7)->>(i%7),0,300000) steps,
   devfit_coach_private.num(p->'sleep'->(i/7)->>(i%7),0,24) sleep
  from offsets
 )
 select jsonb_build_object('weight',(array_agg(weight order by priority desc,anchor desc) filter(where weight is not null))[1],
   'steps',(array_agg(steps order by priority desc,anchor desc) filter(where steps is not null))[1],
   'sleep',(array_agg(sleep order by priority desc,anchor desc) filter(where sleep is not null))[1])
 from metrics
$$;

create function public.devfit_coach_owner(p_email text,p_enabled boolean,p_seats integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare profile devfit_coach_private.profiles%rowtype;
begin
  if p_enabled is null then
    if not exists(select 1 from public.devfit_subscribers where email=p_email and approved is true) then
      return jsonb_build_object('status','account_unavailable');
    end if;
    select * into profile from devfit_coach_private.profiles where email=p_email;
    return jsonb_build_object('status','ok','enabled',coalesce(profile.enabled,false),'seats',coalesce(profile.seats,10),'team',coalesce(profile.team,''));
  end if;
  if p_seats is null or p_seats not between 1 and 50 then return jsonb_build_object('status','invalid'); end if;
  if p_enabled and not exists(select 1 from public.devfit_subscribers where email=p_email and approved is true) then
    return jsonb_build_object('status','account_unavailable');
  end if;
  if p_enabled then
    insert into devfit_coach_private.profiles(email,enabled,seats) values(p_email,true,p_seats)
      on conflict(email) do update set enabled=true,seats=excluded.seats,updated_at=now() returning * into profile;
  else
    update devfit_coach_private.profiles set enabled=false,updated_at=now() where email=p_email returning * into profile;
    update devfit_coach_private.links set state='ended',shared_from=null,workouts=false,nutrition=false,checkins=false where coach=p_email and state<>'ended';
  end if;
  return jsonb_build_object('status','ok','enabled',coalesce(profile.enabled,false),'seats',coalesce(profile.seats,10),'team',coalesce(profile.team,''));
end $$;
revoke all on function public.devfit_coach_owner(text,boolean,integer) from public,anon,authenticated;
grant execute on function public.devfit_coach_owner(text,boolean,integer) to service_role;

create function public.devfit_coach_workspace(p_actor text,p_op text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  t devfit_coach_private.profiles%rowtype;
  l devfit_coach_private.links%rowtype;
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  dt date := coalesce(devfit_coach_private.day(p_args->>'day'),(now() at time zone 'Asia/Kuala_Lumpur')::date);
  link_id uuid; review_id uuid; target text; items jsonb; incoming jsonb;
  training jsonb; macros jsonb; checkin jsonb; freshness jsonb; is_coach boolean; v_shared boolean;
  wk boolean; nu boolean; ci boolean;
begin
  if not exists(select 1 from public.devfit_subscribers where email=p_actor and approved is true) then
    return jsonb_build_object('status','forbidden');
  end if;
  select * into t from devfit_coach_private.profiles where email=p_actor and enabled is true;
  is_coach:=found;
  if dt>today or dt<today-90 then return jsonb_build_object('status','invalid'); end if;
  if p_args ? 'id' then link_id:=(p_args->>'id')::uuid; end if;

  if p_op='home' then
    select coalesce(jsonb_agg(z.value),'[]') into incoming from (
      select jsonb_build_object('id',v.id,'team',c.team,'expiresAt',v.expires_at) value
      from devfit_coach_private.links v join devfit_coach_private.profiles c on c.email=v.coach and c.enabled
        join public.devfit_subscribers a on a.email=c.email and a.approved is true
      where v.invited_email=p_actor and v.state='invited' and v.expires_at>now()
      order by v.created_at desc limit 20
    ) z;
    select * into l from devfit_coach_private.links v where v.client=p_actor and v.state='active'
      and exists(select 1 from devfit_coach_private.profiles c join public.devfit_subscribers a on a.email=c.email where c.email=v.coach and c.enabled and a.approved is true);
    if found then
      select jsonb_build_object('id',l.id,'team',c.team,'contactEmail',c.contact_email,'phone',c.phone,
        'sharedFrom',l.shared_from,'scopes',jsonb_build_object('workouts',l.workouts,'nutrition',l.nutrition,'checkins',l.checkins),
        'plan',l.plan,'revision',l.revision,'reviews',(select coalesce(jsonb_agg(to_jsonb(r)),'[]') from
          (select day,note,created_at from devfit_coach_private.reviews where link=l.id order by created_at desc limit 20) r))
      into items from devfit_coach_private.profiles c where c.email=l.coach and c.enabled;
    end if;
    return jsonb_build_object('status','ok','today',today,'trainer',case when is_coach then
      jsonb_build_object('team',t.team,'contactEmail',t.contact_email,'phone',t.phone,'seats',t.seats) end,'invites',incoming,'connection',items);
  end if;

  if p_op in ('profile','invite','roster','day','publish','review') and not is_coach then
    return jsonb_build_object('status','forbidden');
  end if;
  if p_op='profile' then
    update devfit_coach_private.profiles set team=p_args->>'team',contact_email=p_args->>'contactEmail',
      phone=p_args->>'phone',updated_at=now() where email=p_actor and enabled;
    return jsonb_build_object('status',case when found then 'ok' else 'forbidden' end);
  end if;
  if p_op='invite' then
    target:=p_args->>'email';
    if target=p_actor then return jsonb_build_object('status','invalid'); end if;
    select * into t from devfit_coach_private.profiles where email=p_actor and enabled for update;
    if not found then return jsonb_build_object('status','forbidden'); end if;
    if t.team='' then return jsonb_build_object('status','team_required'); end if;
    update devfit_coach_private.links set state='ended' where coach=p_actor and state='invited' and expires_at<=now();
    select * into l from devfit_coach_private.links where coach=p_actor and invited_email=target and state in ('invited','active');
    if found then return jsonb_build_object('status','ok','id',l.id,'already',true); end if;
    if (select count(*) from devfit_coach_private.links where coach=p_actor and state in ('active','invited'))>=t.seats then
      return jsonb_build_object('status','seat_limit');
    end if;
    insert into devfit_coach_private.links(coach,invited_email) values(p_actor,target) returning id into link_id;
    return jsonb_build_object('status','ok','id',link_id);
  end if;
  if p_op='roster' then
    select coalesce(jsonb_agg(x.value order by x.sort),'[]') into items
    from (
      select v.created_at sort,jsonb_build_object('id',v.id,'name',coalesce(nullif(btrim(a.name),''),v.invited_email),
        'email',v.invited_email,'state',v.state,'expiresAt',case when v.state='invited' then v.expires_at end,
        'training',case
          when v.state='invited' then 'invited'
          when not v.workouts or v.shared_from is null or dt<v.shared_from then 'not_shared'
          when devfit_coach_private.logged(w.data,dt) then 'logged'
          when v.plan_day<=dt and jsonb_array_length(devfit_coach_private.arr(v.plan->'schedule'))=7
            and jsonb_array_length(devfit_coach_private.arr(v.plan->'schedule'->(extract(isodow from dt)::int-1)->'exercises'))=0 then 'rest'
          else 'missing' end) value
      from devfit_coach_private.links v join devfit_coach_private.profiles c on c.email=v.coach and c.enabled
      left join public.devfit_subscribers a on a.email=v.client and a.approved is true
      left join public.devfit_data w on v.state='active' and v.workouts and v.shared_from<=dt and w.email=v.client and w.data_type='workouts'
      where v.coach=p_actor and ((v.state='active' and a.email is not null) or (v.state='invited' and v.expires_at>now()))
      order by v.created_at limit 100
    ) x;
    return jsonb_build_object('status','ok','day',dt,'clients',items);
  end if;
  if p_op='accept' then
    -- Lock the trainer before its link (same ordering used for revoke/publish).
    select c.* into t from devfit_coach_private.profiles c join devfit_coach_private.links v on v.coach=c.email
      join public.devfit_subscribers a on a.email=c.email and a.approved is true
      where v.id=link_id and v.invited_email=p_actor and c.enabled for update of c;
    if not found then return jsonb_build_object('status','not_found'); end if;
    update devfit_coach_private.links set client=p_actor,state='active'
      where id=link_id and invited_email=p_actor and state='invited' and expires_at>now();
    if not found then return jsonb_build_object('status','not_found'); end if;
    return jsonb_build_object('status','ok');
  end if;
  if p_op='disconnect' then
    update devfit_coach_private.links set state='ended',shared_from=null,workouts=false,nutrition=false,checkins=false
      where id=link_id and state in ('active','invited') and (invited_email=p_actor or (coach=p_actor and is_coach));
    return jsonb_build_object('status',case when found then 'ok' else 'not_found' end);
  end if;
  if p_op='sharing' then
    wk:=coalesce((p_args->>'workouts')::boolean,false);
    nu:=coalesce((p_args->>'nutrition')::boolean,false);
    ci:=coalesce((p_args->>'checkins')::boolean,false);
    update devfit_coach_private.links v set workouts=wk,nutrition=nu,checkins=ci,
      shared_from=case when not(wk or nu or ci) then null
        when (v.workouts,v.nutrition,v.checkins) is distinct from (wk,nu,ci) then today
        else coalesce(v.shared_from,today) end
      where v.id=link_id and v.client=p_actor and v.state='active'
        and exists (select 1 from devfit_coach_private.profiles c join public.devfit_subscribers a on a.email=c.email where c.email=v.coach and c.enabled and a.approved is true);
    return jsonb_build_object('status',case when found then 'ok' else 'not_found' end);
  end if;

  if p_op not in ('day','publish','review') then return jsonb_build_object('status','invalid'); end if;
  -- A single constrained link lookup is the only path to a client's data.
  if p_op in ('publish','review') then
    perform 1 from devfit_coach_private.profiles where email=p_actor and enabled for update;
    if not found then return jsonb_build_object('status','forbidden'); end if;
    select v.* into l from devfit_coach_private.links v join public.devfit_subscribers a on a.email=v.client and a.approved is true
      where v.id=link_id and v.coach=p_actor and v.state='active' for update of v;
  else
    select v.* into l from devfit_coach_private.links v join public.devfit_subscribers a on a.email=v.client and a.approved is true
      where v.id=link_id and v.coach=p_actor and v.state='active';
  end if;
  if not found then return jsonb_build_object('status','not_found'); end if;
  if p_op='publish' then
    if (p_args->>'revision')::int is distinct from l.revision then return jsonb_build_object('status','conflict'); end if;
    update devfit_coach_private.links set plan=p_args->'plan',revision=revision+1,plan_day=today where id=l.id;
    return jsonb_build_object('status','ok','revision',l.revision+1);
  end if;
  if p_op='review' then
    review_id:=(p_args->>'requestId')::uuid;
    insert into devfit_coach_private.reviews(link,id,day,note) values(l.id,review_id,dt,p_args->>'note') on conflict(link,id) do nothing;
    if not exists(select 1 from devfit_coach_private.reviews where link=l.id and id=review_id and day=dt and note=p_args->>'note') then
      return jsonb_build_object('status','conflict');
    end if;
    return jsonb_build_object('status','ok');
  end if;
  v_shared:=l.shared_from is not null and dt>=l.shared_from;
  if v_shared then
    select
      case when l.workouts then devfit_coach_private.training(w.data,dt) end,
      case when l.nutrition then devfit_coach_private.macros(n.data,dt) end,
      case when l.checkins then devfit_coach_private.checkin(s.data,dt,a.start_date) end,
      jsonb_build_object('workouts',w.updated_at,'nutrition',n.updated_at,'checkins',s.updated_at)
    into training,macros,checkin,freshness from public.devfit_subscribers a
      left join public.devfit_data w on l.workouts and w.email=a.email and w.data_type='workouts'
      left join public.devfit_data n on l.nutrition and n.email=a.email and n.data_type='nutrition'
      left join public.devfit_data s on l.checkins and s.email=a.email and s.data_type='progress'
      where a.email=l.client and a.approved is true;
  end if;
  return jsonb_build_object('status','ok','day',dt,'workouts',training,'nutrition',macros,'checkin',checkin,'freshness',freshness,'plan',l.plan,'revision',l.revision,
    'shared',jsonb_build_object('workouts',v_shared and l.workouts,'nutrition',v_shared and l.nutrition,'checkins',v_shared and l.checkins),
    'reviews',(select coalesce(jsonb_agg(to_jsonb(r)),'[]') from
      (select day,note,created_at from devfit_coach_private.reviews where link=l.id and day=dt order by created_at desc limit 20) r));
exception
  when unique_violation then
    if p_op='accept' then return jsonb_build_object('status','already_connected'); end if;
    raise;
end $$;
revoke all on function public.devfit_coach_workspace(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.devfit_coach_workspace(text,text,jsonb) to service_role;
revoke all on all functions in schema devfit_coach_private from public,anon,authenticated,service_role;
