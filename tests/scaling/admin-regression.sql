begin;
do $$
declare
  a text:='admin-a@example.invalid'; b text:='admin-b@example.invalid'; o uuid; v jsonb; n integer; r record;
  today date:=(now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  assert current_database() like 'devfit_scale%','Refusing non-test database';
  assert exists(select 1 from public.devfit_scale_environment);

  -- Nothing in the app's schemas may be reachable with the public browser key.
  for r in select p.oid::regprocedure::text f from pg_proc p join pg_namespace s on s.oid=p.pronamespace
    where s.nspname in ('public','devfit_coach_private') and p.proname like '%devfit%'
      and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')) loop
    raise exception 'browser role can run %',r.f;
  end loop;
  for r in select c.oid::regclass::text t from pg_class c join pg_namespace s on s.oid=c.relnamespace
    where s.nspname='public' and c.relname like 'devfit%' and c.relkind='r' and c.relname<>'devfit_scale_environment' and not c.relrowsecurity loop
    raise exception 'row security is off on %',r.t;
  end loop;
  assert not has_sequence_privilege('anon','public.devfit_activity_id_seq','USAGE');
  assert not has_table_privilege('authenticated','public.devfit_activity','SELECT');
  assert has_function_privilege('service_role','public.devfit_admin_overview()','EXECUTE');

  -- Every kind of event is recorded with the right Gmail.
  insert into public.devfit_subscribers(email,name,tier) values(a,'Ada','free'),(b,'Ben','free');
  insert into public.devfit_logins(email,device_id,user_agent) values(a,'d1','iPhone');
  update public.devfit_logins set login_count=login_count+1 where email=a;
  update public.devfit_logins set last_seen=now() where email=a;
  select count(*) into n from public.devfit_activity where email=a and kind='sign_in';
  assert n=2,'a page load must not count as a sign-in: '||n;
  insert into public.devfit_checkout_orders(email,request_id,offer_code,offer_label,amount_cents,livemode,stripe_session_id)
    values(a,gen_random_uuid(),'app_pro','Pro',1990,true,'cs_live_x') returning id into o;
  v:=public.fulfill_devfit_checkout(o,'cs_live_x','pi_admin1',1990,'myr',true,now());
  assert v->>'status'='ok',v::text;
  assert exists(select 1 from public.devfit_activity where email=a and kind='paid' and detail like '%19.90%');
  assert exists(select 1 from public.devfit_activity where email=a and kind='access' and detail like 'Pro until%');
  insert into public.devfit_support_requests(id,email,whatsapp,category,message,status,email_status)
    values(gen_random_uuid(),b,'+60111111111','feedback','Hello, a synthetic test message','new','sent');
  assert exists(select 1 from public.devfit_activity where email=b and kind='support');

  v:=public.devfit_admin_overview();
  assert (v->'members'->>'total')::int>=2 and (v->>'support')::int>=1 and (v->>'monthCents')::int>=1990,v::text;
  v:=public.devfit_admin_activity(array['paid'],null,30);
  assert v->0->>'email'=a,v::text;
  assert jsonb_array_length(public.devfit_admin_activity(null,null,1000000))<=200,'page size must be bounded';

  -- Search is literal text, paged, and each state is a working filter.
  v:=public.devfit_admin_members('admin-a@','all',0,50);assert (v->>'total')::int=1 and v->'members'->0->>'state'='pro',v::text;
  assert (public.devfit_admin_members('%','all',0,50)->>'total')::int=0,'wildcards must not match everyone';
  assert (public.devfit_admin_members('admin-','free',0,50)->>'total')::int=1;
  update public.devfit_subscribers set expiry=today-3 where email=a;
  assert (public.devfit_admin_members('admin-a','expired',0,50)->>'total')::int=1;
  update public.devfit_subscribers set start_date=today,expiry=today+30 where email=a;
  assert (public.devfit_admin_members('admin-a','pro',0,50)->>'total')::int=1,'Pro must start on the Malaysian day';
  update public.devfit_subscribers set approved=false where email=b;
  assert (public.devfit_admin_members('admin-b','blocked',0,50)->>'total')::int=1;

  v:=public.devfit_admin_member(a);
  assert v->'member'->>'email'=a and jsonb_array_length(v->'orders')=1 and jsonb_array_length(v->'devices')=1,v::text;
  assert v::text not like '%session_hash%' and v::text not like '%stripe_session%';
  assert public.devfit_admin_member('missing@example.invalid')->'member' is null or public.devfit_admin_member('missing@example.invalid')->>'member' is null;

  -- Deleting a person also deletes their activity.
  delete from public.devfit_subscribers where email=b;
  assert not exists(select 1 from public.devfit_activity where email=b);
end;$$;
rollback;
