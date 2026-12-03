alter function public.ma_complete_processing(uuid, integer, jsonb, jsonb, jsonb, integer)
  set search_path = pg_catalog, public;
alter function public.ma_replace_topics(uuid, jsonb)
  set search_path = pg_catalog, public;
alter function public.ma_delete_document(uuid)
  set search_path = pg_catalog, public;

create index ma_topics_parent_id_idx on public.ma_topics (parent_id)
  where parent_id is not null;
