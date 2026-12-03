alter table public.ma_topics
  add column review_status text not null default 'pending'
    check (review_status in ('pending', 'correct', 'incorrect')),
  add column error_note text;

alter table public.ma_topics add constraint ma_topics_error_note_check
  check (
    (review_status = 'incorrect' and nullif(btrim(error_note), '') is not null)
    or (review_status <> 'incorrect' and error_note is null)
  );

create or replace function public.ma_replace_topics(p_processing_id uuid, p_topics jsonb)
returns void language plpgsql security invoker as $$
begin
 if not exists (select 1 from public.ma_processings where id = p_processing_id and status = 'completed' for update) then
   raise exception 'Processing unavailable';
 end if;
 update public.ma_topics set parent_id = null where processing_id = p_processing_id;
 delete from public.ma_topics where processing_id = p_processing_id;
 insert into public.ma_topics
   (id, processing_id, title, full_name, type, start_page, end_page, position,
    bbox, confidence, needs_review, reviewed, source, warnings, review_status, error_note)
 select (x->>'id')::uuid, p_processing_id, x->>'title', x->>'full_name', x->>'type',
   (x->>'start_page')::integer, (x->>'end_page')::integer, (x->>'position')::integer,
   x->'bbox', (x->>'confidence')::numeric, (x->>'needs_review')::boolean,
   coalesce((x->>'reviewed')::boolean, false), coalesce(x->>'source', 'automatic'),
   coalesce(x->'warnings', '[]'::jsonb), coalesce(x->>'review_status', 'pending'), x->>'error_note'
 from jsonb_array_elements(p_topics) x;
 update public.ma_topics t set parent_id = (x->>'parent_id')::uuid
 from jsonb_array_elements(p_topics) x
 where t.id = (x->>'id')::uuid and x->>'parent_id' is not null;
 update public.ma_processings set
   topic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'topic'),
   subtopic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'subtopic')
 where id = p_processing_id;
end $$;

create function public.ma_delete_document(p_document_id uuid)
returns text language plpgsql security invoker as $$
declare v_path text;
begin
 select storage_path into v_path from public.ma_documents where id = p_document_id for update;
 if v_path is null then raise exception 'Document not found'; end if;
 if exists (
   select 1 from public.ma_processings
   where document_id = p_document_id and status in ('pending', 'processing')
 ) then raise exception 'Document has an active processing'; end if;
 update public.ma_topics set parent_id = null
 where processing_id in (select id from public.ma_processings where document_id = p_document_id);
 delete from public.ma_topics
 where processing_id in (select id from public.ma_processings where document_id = p_document_id);
 delete from public.ma_processings where document_id = p_document_id;
 delete from public.ma_documents where id = p_document_id;
 return v_path;
end $$;

revoke execute on function public.ma_delete_document(uuid) from public, anon, authenticated;
grant execute on function public.ma_delete_document(uuid) to service_role;
