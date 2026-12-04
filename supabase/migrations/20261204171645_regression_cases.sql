create table public.ma_regression_cases (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null unique references public.ma_documents(id) on delete restrict,
  reference jsonb check (reference is null or jsonb_typeof(reference) = 'array'),
  reference_revision integer not null default 0 check (reference_revision >= 0),
  reference_updated_at timestamptz,
  check_status text not null default 'never' check (check_status in ('never', 'queued', 'running', 'passed', 'failed', 'error')),
  check_started_at timestamptz,
  checked_at timestamptz,
  last_result jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ma_regression_reference_state check ((reference is null and reference_revision = 0) or (reference is not null and reference_revision > 0))
);

create index ma_regression_cases_status_idx on public.ma_regression_cases(check_status);
alter table public.ma_regression_cases enable row level security;
revoke all on public.ma_regression_cases from anon, authenticated;
grant select, insert, update, delete on public.ma_regression_cases to service_role;
