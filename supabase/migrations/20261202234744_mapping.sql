create table public.ma_documents (id uuid primary key default gen_random_uuid(), original_name text not null, storage_path text not null unique, sha256 char(64) not null, page_count integer check(page_count>0), created_at timestamptz default now(), updated_at timestamptz default now());
create table public.ma_processings (id uuid primary key default gen_random_uuid(), document_id uuid not null references public.ma_documents(id), status text not null check(status in ('pending','processing','completed','failed')), algorithm_version text not null, started_at timestamptz, completed_at timestamptz, duration_ms integer, error_message text, warnings jsonb not null default '[]', diagnostics jsonb not null default '[]', topic_count integer not null default 0, subtopic_count integer not null default 0, created_at timestamptz default now());
create index ma_processings_document_idx on public.ma_processings(document_id,created_at desc);
create table public.ma_topics (id uuid primary key, processing_id uuid not null references public.ma_processings(id) on delete cascade, parent_id uuid references public.ma_topics(id), title text not null, full_name text not null, type text not null check(type in ('topic','subtopic')), start_page integer not null check(start_page>0), end_page integer not null check(end_page>=start_page), position integer not null, bbox jsonb not null, confidence numeric not null check(confidence between 0 and 1), needs_review boolean not null, reviewed boolean not null default false, source text not null default 'automatic', warnings jsonb not null default '[]', created_at timestamptz default now(), updated_at timestamptz default now());
create index ma_topics_order_idx on public.ma_topics(processing_id,position);
alter table public.ma_documents enable row level security;
alter table public.ma_processings enable row level security;
alter table public.ma_topics enable row level security;
revoke all on public.ma_documents,public.ma_processings,public.ma_topics from anon,authenticated;
insert into storage.buckets(id,name,public) values('pdfs','pdfs',false) on conflict(id) do nothing;
create function public.ma_complete_processing(p_processing_id uuid,p_page_count integer,p_topics jsonb,p_warnings jsonb,p_diagnostics jsonb,p_duration_ms integer) returns void language plpgsql security invoker as $$
declare v_doc uuid;
begin
 select document_id into v_doc from public.ma_processings where id=p_processing_id and status='processing' for update;
 if v_doc is null then raise exception 'Invalid processing state'; end if;
 update public.ma_documents set page_count=p_page_count,updated_at=now() where id=v_doc;
 insert into public.ma_topics(id,processing_id,title,full_name,type,start_page,end_page,position,bbox,confidence,needs_review,warnings)
 select (x->>'id')::uuid,p_processing_id,x->>'title',x->>'full_name',x->>'type',(x->>'start_page')::integer,(x->>'end_page')::integer,(x->>'position')::integer,x->'bbox',(x->>'confidence')::numeric,(x->>'needs_review')::boolean,x->'warnings' from jsonb_array_elements(p_topics) x;
 update public.ma_topics t set parent_id=(x->>'parent_id')::uuid from jsonb_array_elements(p_topics) x where t.id=(x->>'id')::uuid and x->>'parent_id' is not null;
 update public.ma_processings set status='completed',completed_at=now(),duration_ms=p_duration_ms,warnings=p_warnings,diagnostics=p_diagnostics,topic_count=(select count(*) from public.ma_topics where processing_id=p_processing_id and type='topic'),subtopic_count=(select count(*) from public.ma_topics where processing_id=p_processing_id and type='subtopic') where id=p_processing_id;
end $$;
create function public.ma_replace_topics(p_processing_id uuid,p_topics jsonb) returns void language plpgsql security invoker as $$
begin
 if not exists(select 1 from public.ma_processings where id=p_processing_id and status='completed' for update) then raise exception 'Processing unavailable'; end if;
 update public.ma_topics set parent_id=null where processing_id=p_processing_id;
 delete from public.ma_topics where processing_id=p_processing_id;
 insert into public.ma_topics(id,processing_id,title,full_name,type,start_page,end_page,position,bbox,confidence,needs_review,reviewed,source,warnings)
 select (x->>'id')::uuid,p_processing_id,x->>'title',x->>'full_name',x->>'type',(x->>'start_page')::integer,(x->>'end_page')::integer,(x->>'position')::integer,x->'bbox',(x->>'confidence')::numeric,(x->>'needs_review')::boolean,(x->>'reviewed')::boolean,x->>'source',x->'warnings' from jsonb_array_elements(p_topics) x;
 update public.ma_topics t set parent_id=(x->>'parent_id')::uuid from jsonb_array_elements(p_topics) x where t.id=(x->>'id')::uuid and x->>'parent_id' is not null;
 update public.ma_processings set topic_count=(select count(*) from public.ma_topics where processing_id=p_processing_id and type='topic'),subtopic_count=(select count(*) from public.ma_topics where processing_id=p_processing_id and type='subtopic') where id=p_processing_id;
end $$;
revoke execute on function public.ma_complete_processing(uuid,integer,jsonb,jsonb,jsonb,integer) from public,anon,authenticated;
revoke execute on function public.ma_replace_topics(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ma_complete_processing(uuid,integer,jsonb,jsonb,jsonb,integer) to service_role;
grant execute on function public.ma_replace_topics(uuid,jsonb) to service_role;
