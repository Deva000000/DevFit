-- Private student evidence. Submission creates an existing support outbox job
-- in the SAME transaction; notification failure cannot lose the review request.
set lock_timeout='3s';
set statement_timeout='20s';
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('devfit-student-cards','devfit-student-cards',false,450000,array['image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=450000,allowed_mime_types=array['image/jpeg'];
-- Restrictive policy also protects this bucket if a permissive policy is ever
-- introduced for another bucket. Local SQL fixtures have no storage.objects.
do $$begin
 if to_regclass('storage.objects') is not null then
  execute 'create policy student_cards_service_only on storage.objects as restrictive for all to anon,authenticated using (bucket_id<>''devfit-student-cards'') with check (bucket_id<>''devfit-student-cards'')';
 end if;
end;$$;
create table public.devfit_student_requests(
 id uuid primary key,
 email text not null references public.devfit_subscribers(email) on delete cascade,
 request_id uuid not null,
 support_id uuid references public.devfit_support_requests(id) on delete set null,
 name text not null check(char_length(name) between 2 and 80),
 whatsapp text not null check(whatsapp ~ '^\+?[0-9]{7,15}$'),
 storage_path text not null,
 byte_size integer not null check(byte_size between 4 and 450000),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 card_deleted boolean not null default false,
 unique(email,request_id)
);
create unique index devfit_student_one_pending on public.devfit_student_requests(email) where status='pending';
create index devfit_student_created on public.devfit_student_requests(created_at desc);
alter table public.devfit_student_requests enable row level security;
revoke all on public.devfit_student_requests from public,anon,authenticated;
grant select,insert,update,delete on public.devfit_student_requests to service_role;
create policy student_requests_deny_browser on public.devfit_student_requests for all to anon,authenticated using(false) with check(false);

create function public.submit_devfit_student(p_id uuid,p_email text,p_request uuid,p_name text,p_whatsapp text,p_path text,p_bytes integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.devfit_student_requests%rowtype; ticket uuid:=gen_random_uuid();
begin
 perform 1 from public.devfit_subscribers where email=p_email and approved is true for update;
 if not found then return jsonb_build_object('status','account_unavailable');end if;
 select * into v from public.devfit_student_requests where email=p_email and (request_id=p_request or status='pending') order by created_at desc limit 1;
 if found then return jsonb_build_object('status','ok','id',v.id,'duplicate',true);end if;
 if exists(select 1 from public.devfit_checkout_eligibility where email=p_email and student_approved) then
  return jsonb_build_object('status','already_approved');end if;
 if p_path !~ '^[a-f0-9]{24}/[a-f0-9-]{36}\.jpg$' or p_path not like '%/'||p_id||'.jpg' then
  return jsonb_build_object('status','invalid_path');end if;
 insert into public.devfit_support_requests(id,email,whatsapp,category,message)
 values(ticket,p_email,p_whatsapp,'payment','STUDENT VERIFICATION: '||p_name||' submitted a private student card. Open https://devfitportal.vercel.app/admin.html > Payments > Student verification. Request '||p_id||'. Review the card before approving eligibility. No payment or Pro activation has occurred.');
 insert into public.devfit_student_requests(id,email,request_id,support_id,name,whatsapp,storage_path,byte_size)
 values(p_id,p_email,p_request,ticket,p_name,p_whatsapp,p_path,p_bytes);
 return jsonb_build_object('status','ok','id',p_id,'duplicate',false);
end;$$;
revoke all on function public.submit_devfit_student(uuid,text,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.submit_devfit_student(uuid,text,uuid,text,text,text,integer) to service_role;

create function public.review_devfit_student(p_id uuid,p_approved boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.devfit_student_requests%rowtype; decision text:=case when p_approved then 'approved' else 'rejected' end;
begin
 if p_approved is null then return jsonb_build_object('status','invalid_review');end if;
 select * into v from public.devfit_student_requests where id=p_id;
 if not found then return jsonb_build_object('status','not_found');end if;
 perform 1 from public.devfit_subscribers where email=v.email and approved is true for update;
 if not found then return jsonb_build_object('status','account_unavailable');end if;
 select * into v from public.devfit_student_requests where id=p_id for update;
 if not found then return jsonb_build_object('status','not_found');end if;
 if v.status<>'pending' then
  return jsonb_build_object('status',case when v.status=decision then 'ok' else 'already_reviewed' end,'duplicate',true);end if;
 update public.devfit_student_requests set status=decision,reviewed_at=now() where id=p_id;
 if p_approved then
  insert into public.devfit_checkout_eligibility(email,student_approved) values(v.email,true)
  on conflict(email) do update set student_approved=true,updated_at=now();
 end if;
 update public.devfit_support_requests set status='resolved',updated_at=now() where id=v.support_id;
 return jsonb_build_object('status','ok','duplicate',false);
end;$$;
revoke all on function public.review_devfit_student(uuid,boolean) from public,anon,authenticated;
grant execute on function public.review_devfit_student(uuid,boolean) to service_role;
