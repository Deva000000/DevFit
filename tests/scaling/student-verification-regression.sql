begin;
do $$
declare e text:='student-sql@example.invalid';i uuid:=gen_random_uuid();r uuid:=gen_random_uuid();v jsonb;pending uuid:=gen_random_uuid();
begin
 assert current_database() like 'devfit_scale%';assert exists(select 1 from public.devfit_scale_environment);
 insert into public.devfit_subscribers(email,approved,tier,expiry)values(e,true,'free',null);
 v:=public.submit_devfit_student(i,e,r,'SQL Student','60123456789',repeat('a',24)||'/'||i||'.jpg',100);assert v->>'status'='ok';
 assert(select count(*)=1 from public.devfit_student_requests where email=e);
 assert(select count(*)=1 from public.devfit_notification_outbox where support_id=(select support_id from public.devfit_student_requests where id=i));
 v:=public.submit_devfit_student(pending,e,gen_random_uuid(),'SQL Student','60123456789',repeat('a',24)||'/'||pending||'.jpg',100);assert(v->>'duplicate')::boolean;assert v->>'id'=i::text;
 v:=public.review_devfit_student(i,true);assert v->>'status'='ok';
 assert(select student_approved from public.devfit_checkout_eligibility where email=e);
 assert(select tier='free' and expiry is null from public.devfit_subscribers where email=e),'Student approval is NOT payment';
 v:=public.review_devfit_student(i,false);assert v->>'status'='already_reviewed';
 v:=public.review_devfit_student(i,true);assert(v->>'duplicate')::boolean;
 assert not has_table_privilege('anon','public.devfit_student_requests','SELECT');
 assert not has_function_privilege('authenticated','public.review_devfit_student(uuid,boolean)','EXECUTE');
 assert not has_function_privilege('anon','public.submit_devfit_student(uuid,text,uuid,text,text,text,integer)','EXECUTE');
 delete from public.devfit_subscribers where email=e;
 assert not exists(select 1 from public.devfit_student_requests where email=e);
end;$$;
rollback;
