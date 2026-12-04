begin;

create temporary table ma_question_sections on commit drop as
with latest as (
  select distinct on (document_id) id, status
  from public.ma_processings
  order by document_id, created_at desc, id desc
)
select t.id, t.processing_id
from public.ma_topics t
join latest p on p.id = t.processing_id and p.status = 'completed'
where t.type = 'topic'
  and t.title ~* '^(lista (de|das) quest(ões|oes)|gabarito|quest(ões|oes) (complementares|recentes)|exerc(ícios|icios))';

create temporary table ma_question_ignored on commit drop as
select s.id, s.processing_id, 'Seção de questões comentadas ignorada'::text as warning
from ma_question_sections s
union
select t.id, t.processing_id, 'Subtópico de seção de questões comentadas ignorado'::text
from public.ma_topics t
join ma_question_sections s on s.id = t.parent_id;

update public.ma_topics t
set excluded = true,
    warnings = case when t.warnings ? i.warning then t.warnings else t.warnings || to_jsonb(i.warning) end,
    updated_at = now()
from ma_question_ignored i
where t.id = i.id and (not t.excluded or not t.warnings ? i.warning);

update public.ma_processings p
set topic_count = (select count(*) from public.ma_topics t where t.processing_id = p.id and t.type = 'topic' and not t.excluded),
    subtopic_count = (select count(*) from public.ma_topics t where t.processing_id = p.id and t.type = 'subtopic' and not t.excluded)
where p.id in (select processing_id from ma_question_ignored);

update public.ma_regression_cases c
set reference = (
      select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
      from jsonb_array_elements(c.reference) with ordinality as item(value, ordinality)
      where not exists (
        select 1 from public.ma_topics t
        join ma_question_ignored i on i.id = t.id
        join public.ma_processings p on p.id = t.processing_id
        where p.document_id = c.document_id
          and t.full_name = item.value->>'name'
          and t.type = item.value->>'type'
      )
    ),
    reference_revision = c.reference_revision + 1,
    reference_updated_at = now(),
    check_status = 'never',
    check_started_at = null,
    checked_at = null,
    last_result = null,
    last_error = null,
    updated_at = now()
where c.reference is not null
  and c.check_status not in ('queued', 'running')
  and exists (
    select 1 from jsonb_array_elements(c.reference) as item(value)
    join public.ma_topics t on t.full_name = item.value->>'name'
      and t.type = item.value->>'type'
    join ma_question_ignored i on i.id = t.id
    join public.ma_processings p on p.id = t.processing_id
    where p.document_id = c.document_id
  );

commit;
