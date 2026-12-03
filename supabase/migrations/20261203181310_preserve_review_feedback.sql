alter table public.ma_topics drop constraint ma_topics_error_note_check;

alter table public.ma_topics add constraint ma_topics_error_note_check
  check (
    (review_status = 'incorrect' and nullif(btrim(error_note), '') is not null)
    or (review_status = 'pending' and error_note is null)
    or (review_status = 'correct' and (error_note is null or nullif(btrim(error_note), '') is not null))
  );
