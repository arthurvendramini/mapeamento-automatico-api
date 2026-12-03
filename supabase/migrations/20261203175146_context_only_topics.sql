create or replace function public.ma_complete_processing(
  p_processing_id uuid, p_page_count integer, p_topics jsonb, p_warnings jsonb,
  p_diagnostics jsonb, p_duration_ms integer
) returns void language plpgsql security invoker as $$
declare v_doc uuid;
begin
 select document_id into v_doc from public.ma_processings
 where id = p_processing_id and status = 'processing' for update;
 if v_doc is null then raise exception 'Invalid processing state'; end if;
 update public.ma_documents set page_count = p_page_count, updated_at = now() where id = v_doc;
 insert into public.ma_topics
   (id, processing_id, title, full_name, type, start_page, end_page, position,
    bbox, confidence, needs_review, warnings, excluded)
 select (x->>'id')::uuid, p_processing_id, x->>'title', x->>'full_name', x->>'type',
   (x->>'start_page')::integer, (x->>'end_page')::integer, (x->>'position')::integer,
   x->'bbox', (x->>'confidence')::numeric, (x->>'needs_review')::boolean,
   coalesce(x->'warnings', '[]'::jsonb), coalesce((x->>'excluded')::boolean, false)
 from jsonb_array_elements(p_topics) x;
 update public.ma_topics t set parent_id = (x->>'parent_id')::uuid
 from jsonb_array_elements(p_topics) x
 where t.id = (x->>'id')::uuid and x->>'parent_id' is not null;
 update public.ma_processings set
   status = 'completed', completed_at = now(), duration_ms = p_duration_ms,
   warnings = p_warnings, diagnostics = p_diagnostics,
   topic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'topic' and not excluded),
   subtopic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'subtopic' and not excluded)
 where id = p_processing_id;
end $$;
