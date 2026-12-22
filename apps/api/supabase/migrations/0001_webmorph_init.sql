-- WebMorph AI — Supabase Database Schema Migration
-- Run this SQL inside Supabase Dashboard -> SQL Editor

create table if not exists public.projects (
  id text primary key,
  name text not null,
  origin text not null,
  base_url text not null,
  archived boolean not null default false,
  local_project_path text,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_projects_origin on public.projects (origin);
create index if not exists idx_projects_updated_at on public.projects (updated_at desc);

create table if not exists public.revisions (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  page_id text not null,
  name text not null,
  notes text not null default '',
  status text not null default 'pending',
  transactions jsonb not null default '[]'::jsonb,
  before_screenshot_url text,
  after_screenshot_url text,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_revisions_project_id on public.revisions (project_id);
create index if not exists idx_revisions_updated_at on public.revisions (updated_at desc);

create table if not exists public.comments (
  id text primary key,
  project_id text not null references public.projects (id) on delete cascade,
  page_url text not null,
  revision_id text references public.revisions (id) on delete set null,
  scope text not null default 'page',
  target_selector text,
  target_editor_id text,
  author text not null,
  body text not null,
  status text not null default 'pending',
  screenshot_data_url text,
  annotations jsonb not null default '[]'::jsonb,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_comments_project_id on public.comments (project_id);

create table if not exists public.ai_usage_logs (
  id text primary key,
  provider text not null,
  model text not null,
  estimated_input_tokens integer not null default 0,
  duration_ms integer not null default 0,
  status text not null,
  created_at bigint not null
);

-- Enable Row Level Security (private by default)
alter table public.projects enable row level security;
alter table public.revisions enable row level security;
alter table public.comments enable row level security;
alter table public.ai_usage_logs enable row level security;

-- Authenticated user policies (customize per-team/user_id when enabling multi-tenant auth)
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'projects' and policyname = 'webmorph_projects_authenticated') then
    create policy webmorph_projects_authenticated on public.projects
      for all using (auth.role() in ('authenticated', 'anon')) with check (auth.role() in ('authenticated', 'anon'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'revisions' and policyname = 'webmorph_revisions_authenticated') then
    create policy webmorph_revisions_authenticated on public.revisions
      for all using (auth.role() in ('authenticated', 'anon')) with check (auth.role() in ('authenticated', 'anon'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'comments' and policyname = 'webmorph_comments_authenticated') then
    create policy webmorph_comments_authenticated on public.comments
      for all using (auth.role() in ('authenticated', 'anon')) with check (auth.role() in ('authenticated', 'anon'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'ai_usage_logs' and policyname = 'webmorph_usage_authenticated') then
    create policy webmorph_usage_authenticated on public.ai_usage_logs
      for all using (auth.role() in ('authenticated', 'anon')) with check (auth.role() in ('authenticated', 'anon'));
  end if;
end $$;
