alter table public.ma_topics
  add column parser_missed boolean not null default false;

alter table public.ma_topics drop constraint ma_topics_error_category_check;
alter table public.ma_topics add constraint ma_topics_error_category_check
  check (error_category is null or error_category in (
    'video_preview', 'false_subtopic', 'wrong_end_page',
    'wrong_start_page', 'wrong_title', 'wrong_parent', 'parser_miss', 'other'
  ));

create index ma_topics_parser_missed_idx on public.ma_topics (processing_id)
  where parser_missed;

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
    bbox, confidence, needs_review, reviewed, source, warnings, review_status, error_note,
    error_category, excluded, parser_missed)
 select (x->>'id')::uuid, p_processing_id, x->>'title', x->>'full_name', x->>'type',
   (x->>'start_page')::integer, (x->>'end_page')::integer, (x->>'position')::integer,
   x->'bbox', (x->>'confidence')::numeric, (x->>'needs_review')::boolean,
   coalesce((x->>'reviewed')::boolean, false), coalesce(x->>'source', 'automatic'),
   coalesce(x->'warnings', '[]'::jsonb), coalesce(x->>'review_status', 'pending'), x->>'error_note',
   x->>'error_category', coalesce((x->>'excluded')::boolean, false),
   coalesce((x->>'parser_missed')::boolean, false)
 from jsonb_array_elements(p_topics) x;
 update public.ma_topics t set parent_id = (x->>'parent_id')::uuid
 from jsonb_array_elements(p_topics) x
 where t.id = (x->>'id')::uuid and x->>'parent_id' is not null;
 update public.ma_processings set
   topic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'topic' and not excluded),
   subtopic_count = (select count(*) from public.ma_topics where processing_id = p_processing_id and type = 'subtopic' and not excluded)
 where id = p_processing_id;
end $$;
