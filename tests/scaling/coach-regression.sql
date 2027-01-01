begin;
do $$
declare
  a text:='coach-a@example.invalid'; b text:='coach-b@example.invalid';
  c text:='coach-client@example.invalid'; d text:='coach-other@example.invalid';
  today date:=(now() at time zone 'Asia/Kuala_Lumpur')::date;
  mon date:=today-(extract(isodow from today)::int-1);
  v jsonb; x uuid; y uuid; review_id uuid:=gen_random_uuid(); source_before jsonb; p jsonb;
begin
  assert current_database() like 'devfit_scale%','Refusing non-test database';
  assert exists(select 1 from public.devfit_scale_environment);
  assert not has_schema_privilege('anon','devfit_coach_private','USAGE');
  assert not has_schema_privilege('authenticated','devfit_coach_private','USAGE');
  assert not has_schema_privilege('service_role','devfit_coach_private','USAGE');
  assert not has_function_privilege('authenticated','public.devfit_coach_workspace(text,text,jsonb)','EXECUTE');
  assert not has_function_privilege('anon','public.devfit_coach_owner(text,boolean,integer)','EXECUTE');
  assert has_function_privilege('service_role','public.devfit_coach_workspace(text,text,jsonb)','EXECUTE');
  assert has_function_privilege('service_role','public.devfit_coach_overview(text)','EXECUTE');
  assert not has_function_privilege('anon','public.devfit_coach_overview(text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.devfit_coach_overview(text)','EXECUTE');
  insert into public.devfit_subscribers(email,name,tier,start_date,expiry) values
    (a,'A','free',null,null),(b,'B','free',null,null),(c,'Client','pro',mon,today+15),(d,'Other','free',null,null);
  assert public.devfit_coach_workspace(c,'roster','{}')->>'status'='forbidden';
  assert public.devfit_coach_owner('no-account@example.invalid',true,1)->>'status'='account_unavailable';
  assert public.devfit_coach_owner(a,true,1)->>'enabled'='true';
  assert public.devfit_coach_owner(b,true,1)->>'enabled'='true';
  assert public.devfit_coach_workspace(a,'invite',jsonb_build_object('email',c))->>'status'='team_required';
  assert public.devfit_coach_workspace(a,'profile','{"team":"A8fitness","contactEmail":"coach@example.invalid","phone":"+60123456789"}')->>'status'='ok';
  assert public.devfit_coach_workspace(b,'profile','{"team":"Team B","contactEmail":"","phone":""}')->>'status'='ok';
  v:=public.devfit_coach_workspace(a,'invite',jsonb_build_object('email',c));x:=(v->>'id')::uuid;
  assert v->>'status'='ok';
  assert public.devfit_coach_workspace(a,'invite',jsonb_build_object('email',c))->>'id'=x::text,'Invite retry created another seat';
  assert public.devfit_coach_workspace(a,'invite',jsonb_build_object('email',d))->>'status'='seat_limit';
  assert public.devfit_coach_workspace(d,'accept',jsonb_build_object('id',x))->>'status'='not_found';
  assert public.devfit_coach_workspace(d,'home','{}')->'invites'='[]';
  assert public.devfit_coach_workspace(c,'home','{}')#>>'{invites,0,team}'='A8fitness';
  assert public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x))->>'status'='not_found','Invite alone leaked a client';
  source_before:=jsonb_build_object('sessions',jsonb_build_array(
    jsonb_build_object('date',today,'workoutId','A','privateNote','not shared',
      'logs','[{"name":"Squat","sets":[{"reps":"8","weight":"60","note":"private"},{"reps":0,"weight":50}]}]'::jsonb),
    jsonb_build_object('date',today-1,'workoutId','B','logs','[{"name":"Yesterday","sets":[{"reps":8,"weight":12}]}]'::jsonb)));
  insert into public.devfit_data(email,data_type,data) values
    (c,'workouts',source_before),
    (c,'nutrition',jsonb_build_object('days',jsonb_build_object(today::text,'{"meals":[{"items":[{"name":"Private food name","cal":123,"p":12,"c":12,"f":3}]}]}'::jsonb))),
    (c,'progress',jsonb_build_object('programStart',mon,'bw','[[72,72,72,72,72,72,72]]'::jsonb,'steps','[[0,0,0,0,0,0,0]]'::jsonb,'sleep','[[7.5,7.5,7.5,7.5,7.5,7.5,7.5]]'::jsonb));
  assert public.devfit_coach_workspace(c,'accept',jsonb_build_object('id',x))->>'status'='ok';
  v:=public.devfit_coach_workspace(c,'home','{}');
  assert v#>>'{connection,contactEmail}'='coach@example.invalid';
  assert v#>>'{connection,scopes,workouts}'='false','Opt-in must be off after linking';
  v:=public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x));
  assert v->'workouts'='null' and v->'nutrition'='null' and v->'checkin'='null';
  assert public.devfit_coach_workspace(b,'day',jsonb_build_object('id',x))->>'status'='not_found','Unrelated trainer access';
  assert public.devfit_coach_workspace(a,'sharing',jsonb_build_object('id',x,'workouts',true))->>'status'='not_found','Trainer enabled client sharing';
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x,'workouts',true,'checkins',true))->>'status'='ok';
  v:=public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x));
  assert v#>>'{workouts,0,name}'='Squat' and jsonb_array_length(v#>'{workouts,0,sets}')=1;
  assert position('private' in v::text)=0,'Leaked workout notes';
  assert v->'nutrition'='null' and v#>>'{checkin,weight}'='72' and v#>>'{checkin,steps}'='0' and v#>>'{checkin,sleep}'='7.5';
  assert public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x,'day',today-1))->'workouts'='null','Shared pre-consent log';
  assert public.devfit_coach_workspace(a,'roster','{}')#>>'{clients,0,training}'='logged';
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x,'nutrition',true))->>'status'='ok';
  v:=public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x));
  assert v->'workouts'='null' and v#>>'{nutrition,kcal}'='123' and position('Private food name' in v::text)=0;
  p:='{"schedule":[{"name":"","exercises":[]},{"name":"","exercises":[]},{"name":"","exercises":[]},{"name":"","exercises":[]},{"name":"","exercises":[]},{"name":"","exercises":[]},{"name":"","exercises":[]}],"nutrition":{"kcal":2200},"steps":10000}'::jsonb;
  assert public.devfit_coach_workspace(b,'publish',jsonb_build_object('id',x,'revision',0,'plan',p))->>'status'='not_found';
  assert public.devfit_coach_workspace(a,'publish',jsonb_build_object('id',x,'revision',0,'plan',p))->>'revision'='1';
  assert public.devfit_coach_workspace(a,'publish',jsonb_build_object('id',x,'revision',0,'plan',p))->>'status'='conflict';
  assert (select data=source_before from public.devfit_data where email=c and data_type='workouts'),'Plan overwrote raw data';
  assert (select tier='pro' and expiry=today+15 from public.devfit_subscribers where email=c),'Coach altered entitlement';
  assert public.devfit_coach_workspace(a,'review',jsonb_build_object('id',x,'day',today,'note','Keep it up','requestId',review_id))->>'status'='ok';
  assert public.devfit_coach_workspace(a,'review',jsonb_build_object('id',x,'day',today,'note','Keep it up','requestId',review_id))->>'status'='ok';
  v:=public.devfit_coach_workspace(c,'home','{}');
  assert v#>>'{connection,plan,steps}'='10000' and jsonb_array_length(v#>'{connection,reviews}')=1;
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x,'workouts',true))->>'status'='ok';
  -- The weekly overview follows the same consent as the daily view.
  assert public.devfit_coach_overview(c)->>'status'='forbidden','Client opened a trainer overview';
  assert public.devfit_coach_overview(b)->'clients'='[]','Overview leaked another trainer’s client';
  v:=public.devfit_coach_overview(a);
  assert jsonb_array_length(v->'clients')=1 and jsonb_array_length(v#>'{clients,0,days}')=7;
  assert v#>>'{clients,0,days,6,day}'=today::text and v#>>'{clients,0,days,6,trained}'='true';
  assert v#>'{clients,0,days,5,trained}'='null','A day before sharing started was shown';
  assert v#>'{clients,0,days,6,kcal}'='null' and v#>'{clients,0,days,6,weight}'='null','Unshared categories were shown';
  assert v::text not like '%Squat%' and v::text not like '%Private food name%' and v::text not like '%not shared%';
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x,'nutrition',true,'checkins',true))->>'status'='ok';
  v:=public.devfit_coach_overview(a);
  assert v#>>'{clients,0,days,6,kcal}'='123' and v#>>'{clients,0,days,6,sleep}'='7.5' and v#>'{clients,0,days,6,trained}'='null';
  assert v#>>'{clients,0,lastReview}'=today::text and v#>>'{clients,0,plan,steps}'='10000';
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x,'workouts',true))->>'status'='ok';
  delete from public.devfit_data where email=c and data_type='workouts';
  assert public.devfit_coach_workspace(a,'roster','{}')#>>'{clients,0,training}'='rest';
  assert public.devfit_coach_workspace(c,'sharing',jsonb_build_object('id',x))->>'status'='ok';
  assert public.devfit_coach_workspace(a,'roster','{}')#>>'{clients,0,training}'='not_shared';
  v:=public.devfit_coach_workspace(b,'invite',jsonb_build_object('email',c));y:=(v->>'id')::uuid;
  assert public.devfit_coach_workspace(c,'accept',jsonb_build_object('id',y))->>'status'='already_connected';
  assert public.devfit_coach_workspace(c,'disconnect',jsonb_build_object('id',x))->>'status'='ok';
  assert public.devfit_coach_workspace(a,'day',jsonb_build_object('id',x))->>'status'='not_found';
  assert public.devfit_coach_workspace(c,'accept',jsonb_build_object('id',y))->>'status'='ok';
  assert public.devfit_coach_owner(b,false,1)->>'enabled'='false';
  assert public.devfit_coach_workspace(b,'roster','{}')->>'status'='forbidden';
  assert public.devfit_coach_workspace(c,'home','{}')->'connection'='null';
  assert exists(select 1 from public.devfit_data where email=c and data_type='progress');
  assert public.devfit_coach_overview(a)->'clients'='[]','A disconnected client stayed on the overview';
  delete from public.devfit_subscribers where email=c;
  assert not exists(select 1 from devfit_coach_private.links where client=c),'Client deletion did not cascade';
end $$;
rollback;
