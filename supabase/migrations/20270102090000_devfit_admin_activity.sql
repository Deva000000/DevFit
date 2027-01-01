-- Owner panel: a short activity log plus read-only summaries.
-- Additive and safe to run twice. No diary, plan, payment or access row is changed.
set lock_timeout='3s';
set statement_timeout='30s';

alter table public.devfit_subscribers add column if not exists joined_at timestamptz;
update public.devfit_subscribers s set joined_at=coalesce(
  (select min(l.first_seen) from public.devfit_logins l where l.email=s.email),s.updated_at,now()) where s.joined_at is null;
alter table public.devfit_subscribers alter column joined_at set default now();

create table if not exists public.devfit_activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text not null references public.devfit_subscribers(email) on delete cascade,
  kind text not null check(kind in ('joined','sign_in','receipt','paid','refund','support','access')),
  detail text not null default '' check(length(detail)<=300)
);
create index if not exists devfit_activity_recent_idx on public.devfit_activity(at desc,id desc);
create index if not exists devfit_activity_kind_idx on public.devfit_activity(kind,id desc);
create index if not exists devfit_activity_email_idx on public.devfit_activity(email,at desc);
alter table public.devfit_activity enable row level security;
revoke all on public.devfit_activity from public,anon,authenticated;
revoke all on sequence public.devfit_activity_id_seq from public,anon,authenticated;
grant select on public.devfit_activity to service_role;
drop policy if exists devfit_activity_deny_browser on public.devfit_activity;
create policy devfit_activity_deny_browser on public.devfit_activity for all to anon,authenticated using(false) with check(false);

-- One trigger for every source. Logging must never block a sign-in or a payment.
create or replace function public.devfit_log_activity() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare v_kind text;v_detail text:='';
begin
  begin
    if tg_table_name='devfit_subscribers' then
      if tg_op='INSERT' then v_kind:='joined';
      elsif (new.approved,new.tier,new.expiry,new.start_date) is distinct from (old.approved,old.tier,old.expiry,old.start_date) then
        v_kind:='access';
        v_detail:=case when new.approved is not true then 'Blocked' when new.tier='pro' then 'Pro until '||coalesce(to_char(new.expiry,'DD Mon YYYY'),'no end date') else 'Free' end;
      end if;
    elsif tg_table_name='devfit_logins' then
      if tg_op='INSERT' then v_kind:='sign_in';v_detail:='new|'||left(coalesce(new.user_agent,''),280);
      elsif new.login_count>old.login_count then v_kind:='sign_in';v_detail:='known|'||left(coalesce(new.user_agent,''),280);end if;
    elsif tg_table_name='devfit_payments' then
      v_kind:='receipt';v_detail:=coalesce('RM'||to_char(new.expected_amount_cents/100.0,'FM999990.00'),'');
    elsif tg_table_name='devfit_checkout_orders' then
      if new.livemode and new.status is distinct from old.status and new.status in ('paid','refunded','disputed') then
        v_kind:=case new.status when 'paid' then 'paid' else 'refund' end;
        v_detail:='RM'||to_char(new.amount_cents/100.0,'FM999990.00')||case new.status when 'disputed' then ' disputed' else '' end;
      end if;
    elsif tg_table_name='devfit_support_requests' then
      v_kind:='support';v_detail:=left(replace(coalesce(new.category,''),'_',' '),60);
    end if;
    if v_kind is not null then
      insert into public.devfit_activity(email,kind,detail) values(new.email,v_kind,v_detail);
      if random()<0.01 then delete from public.devfit_activity where at<now()-interval '180 days';end if;
    end if;
  exception when others then null;
  end;
  return null;
end;$$;
revoke all on function public.devfit_log_activity() from public,anon,authenticated;

drop trigger if exists devfit_activity_log on public.devfit_subscribers;
create trigger devfit_activity_log after insert or update of approved,tier,expiry,start_date on public.devfit_subscribers
  for each row execute function public.devfit_log_activity();
drop trigger if exists devfit_activity_log on public.devfit_logins;
create trigger devfit_activity_log after insert or update of login_count on public.devfit_logins
  for each row execute function public.devfit_log_activity();
drop trigger if exists devfit_activity_log on public.devfit_payments;
create trigger devfit_activity_log after insert on public.devfit_payments
  for each row execute function public.devfit_log_activity();
drop trigger if exists devfit_activity_log on public.devfit_checkout_orders;
create trigger devfit_activity_log after update of status on public.devfit_checkout_orders
  for each row execute function public.devfit_log_activity();
drop trigger if exists devfit_activity_log on public.devfit_support_requests;
create trigger devfit_activity_log after insert on public.devfit_support_requests
  for each row execute function public.devfit_log_activity();

-- Earlier events, once. Past sign-ins were never stored one by one, so they start today.
insert into public.devfit_activity(at,email,kind,detail)
select z.at,z.email,z.kind,z.detail from (
  select joined_at at,email,'joined' kind,'' detail from public.devfit_subscribers
  union all select p.uploaded_at,p.email,'receipt',coalesce('RM'||to_char(p.expected_amount_cents/100.0,'FM999990.00'),'') from public.devfit_payments p
  union all select o.paid_at,o.email,'paid','RM'||to_char(o.amount_cents/100.0,'FM999990.00') from public.devfit_checkout_orders o where o.livemode and o.paid_at is not null
  union all select r.created_at,r.email,'support',left(replace(r.category,'_',' '),60) from public.devfit_support_requests r
) z where z.at>now()-interval '180 days' and exists(select 1 from public.devfit_subscribers s where s.email=z.email)
  and not exists(select 1 from public.devfit_activity);

-- Same calendar rule as the API: Pro runs through the whole end date (UTC day).
create or replace function public.devfit_access_state(p public.devfit_subscribers) returns text
language sql stable set search_path=pg_catalog as $$
  select case when p.approved is not true then 'blocked'
    when p.tier is distinct from 'pro' then 'free'
    when p.start_date>(now() at time zone 'Asia/Kuala_Lumpur')::date then 'soon'
    when p.expiry<(now() at time zone 'UTC')::date then 'expired'
    when p.expiry<=(now() at time zone 'UTC')::date+7 then 'ending'
    else 'pro' end
$$;
revoke all on function public.devfit_access_state(public.devfit_subscribers) from public,anon,authenticated;

create or replace function public.devfit_admin_overview() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare d timestamptz:=date_trunc('day',now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur';
  m timestamptz:=date_trunc('month',now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur';
begin
  return jsonb_build_object('status','ok',
    'members',(select jsonb_build_object('total',count(*),'pro',count(*) filter(where state in ('pro','ending')),
        'ending',count(*) filter(where state='ending'),'expired',count(*) filter(where state='expired'),
        'blocked',count(*) filter(where state='blocked'),'joinedToday',count(*) filter(where joined_at>=d),
        'joinedWeek',count(*) filter(where joined_at>=d-interval '6 days'))
      from (select joined_at,public.devfit_access_state(s) state from public.devfit_subscribers s) x),
    'active',(select jsonb_build_object('today',count(distinct email) filter(where last_seen>=d),
        'week',count(distinct email)) from public.devfit_logins where last_seen>=d-interval '6 days'),
    'signInsToday',(select count(distinct email) from public.devfit_activity where kind='sign_in' and at>=d),
    'receipts',(select count(*) from public.devfit_payments where status='pending'),
    'refunds',(select count(*) from public.devfit_checkout_orders where livemode and status in ('refunded','disputed') and reviewed_at is null),
    'students',(select count(*) from public.devfit_student_requests where status='pending'),
    'support',(select count(*) from public.devfit_support_requests where status='new'),
    'security',(select count(*) from public.devfit_security_events where severity='high' and at>now()-interval '24 hours'),
    'problems',(select count(*) from public.devfit_errors where at>now()-interval '24 hours'),
    'monthCents',(select coalesce(sum(amount_cents),0) from public.devfit_checkout_orders where livemode and status='paid' and paid_at>=m)
      +(select coalesce(sum(coalesce(detected_amount_cents,expected_amount_cents)),0) from public.devfit_payments where status='verified' and uploaded_at>=m),
    'databaseBytes',pg_database_size(current_database()));
end;$$;

create or replace function public.devfit_admin_activity(p_kinds text[],p_before bigint,p_limit integer) returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  select coalesce(jsonb_agg(to_jsonb(z) order by z.at desc,z.id desc),'[]') from (
    select a.id,a.at,a.email,a.kind,a.detail,s.name from public.devfit_activity a join public.devfit_subscribers s on s.email=a.email
    where (p_kinds is null or a.kind=any(p_kinds))
      and (p_before is null or (a.at,a.id)<(select b.at,b.id from public.devfit_activity b where b.id=p_before))
    order by a.at desc,a.id desc limit least(greatest(coalesce(p_limit,30),1),100)) z
$$;

create or replace function public.devfit_admin_members(p_query text,p_filter text,p_offset integer,p_limit integer) returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  with found as materialized (
    select s.email,s.name,s.tier,s.approved,s.expiry,s.start_date,s.plan,s.joined_at,public.devfit_access_state(s) state,
      (select max(l.last_seen) from public.devfit_logins l where l.email=s.email) last_seen
    from public.devfit_subscribers s
    where coalesce(trim(p_query),'')='' or position(lower(trim(p_query)) in lower(s.email||' '||coalesce(s.name,'')))>0
  ), picked as materialized (
    select * from found where case coalesce(p_filter,'all') when 'all' then true when 'pro' then state in ('pro','ending')
      when 'free' then state in ('free','expired') else state=p_filter end
  )
  select jsonb_build_object('status','ok','total',(select count(*) from picked),'members',coalesce((select jsonb_agg(to_jsonb(z)) from (
    select p.*,exists(select 1 from devfit_coach_private.profiles c where c.email=p.email and c.enabled) trainer from picked p
    order by case when p_filter='ending' then p.expiry end,p.last_seen desc nulls last,p.email
    offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,50),1),100)) z),'[]'))
$$;

create or replace function public.devfit_admin_member(p_email text) returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  select jsonb_build_object('status','ok',
    'member',to_jsonb(s)-'sessions_revoked_before'||jsonb_build_object('state',public.devfit_access_state(s)),
    'trainer',(select jsonb_build_object('enabled',c.enabled,'seats',c.seats,'team',c.team,
        'clients',(select count(*) from devfit_coach_private.links l where l.coach=c.email and l.state='active'))
      from devfit_coach_private.profiles c where c.email=s.email),
    'coach',(select c.team from devfit_coach_private.links l join devfit_coach_private.profiles c on c.email=l.coach where l.client=s.email and l.state='active' limit 1),
    'devices',(select coalesce(jsonb_agg(to_jsonb(z)),'[]') from (select l.user_agent,l.first_seen,l.last_seen,l.login_count,
        exists(select 1 from public.devfit_sessions x where x.email=l.email and x.device_id=l.device_id and x.expires_at>now()) signed_in
      from public.devfit_logins l where l.email=s.email order by l.last_seen desc limit 12) z),
    'orders',(select coalesce(jsonb_agg(to_jsonb(z)),'[]') from (select id,offer_label,amount_cents,status,livemode,created_at,paid_at,access_end
      from public.devfit_checkout_orders where email=s.email and status<>'pending' order by created_at desc limit 12) z),
    'receipts',(select coalesce(jsonb_agg(to_jsonb(z)),'[]') from (select id,reference,expected_amount_cents,detected_amount_cents,status,uploaded_at
      from public.devfit_payments where email=s.email order by uploaded_at desc limit 12) z),
    'activity',(select coalesce(jsonb_agg(to_jsonb(z)),'[]') from (select id,at,kind,detail from public.devfit_activity where email=s.email order by at desc,id desc limit 15) z))
  from public.devfit_subscribers s where s.email=p_email
$$;

revoke all on function public.devfit_admin_overview(),public.devfit_admin_activity(text[],bigint,integer),
  public.devfit_admin_members(text,text,integer,integer),public.devfit_admin_member(text) from public,anon,authenticated;
grant execute on function public.devfit_admin_overview(),public.devfit_admin_activity(text[],bigint,integer),
  public.devfit_admin_members(text,text,integer,integer),public.devfit_admin_member(text) to service_role;
