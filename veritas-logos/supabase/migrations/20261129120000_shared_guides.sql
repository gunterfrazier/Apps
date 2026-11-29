-- Veritas Logos short share links (project "Veritas Logos", fxssrtexwwmqrxzlgnmy).
-- A signed-in teacher saves a copy of a guide under a short code; anyone with the link can read it.
-- The owner can stop sharing at any time (the row is deleted). Links don't expire.
-- Anyone can report a link: a report hides it until the site owner sets hidden = false in the table editor.
create table public.shared_guides (
  code text primary key check (code ~ '^[A-Za-z0-9]{8,16}$'),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 300),
  guide jsonb not null,
  with_notes boolean not null default true,
  created_at timestamptz not null default now(),
  hidden boolean not null default false,
  reports integer not null default 0,
  -- One shared guide holds at most 2 MB.
  constraint shared_guides_size check (pg_column_size(guide) <= 2097152)
);

comment on table public.shared_guides is 'Veritas Logos: read-only copies of guides shared by short link. Set hidden = false to restore a reported link.';
create index shared_guides_owner on public.shared_guides (owner_id, created_at desc);

alter table public.shared_guides enable row level security;

-- Teachers list their own links. Everyone else opens one link at a time through get_shared_guide, so the
-- table can't be browsed or listed.
create policy "Teachers see their own shared guides" on public.shared_guides
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Teachers share their own guides" on public.shared_guides
  for insert to authenticated with check ((select auth.uid()) = owner_id and not hidden and reports = 0);
create policy "Teachers stop sharing their own guides" on public.shared_guides
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- No updates from the app: a reported link can only be restored by the site owner.
revoke all on public.shared_guides from anon, authenticated;
grant select on public.shared_guides to authenticated;
grant insert (code, title, guide, with_notes), delete on public.shared_guides to authenticated;

-- At most 200 shared links per person.
create or replace function public.shared_guides_limits()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select count(*) from public.shared_guides s where s.owner_id = new.owner_id) >= 200 then
    raise exception 'You already have 200 shared links. Stop sharing an old one first.' using errcode = 'P0001', hint = 'veritas:too-many-shares';
  end if;
  return new;
end;
$$;

create trigger shared_guides_limits
  before insert on public.shared_guides
  for each row execute function public.shared_guides_limits();

-- Reports: why a link was reported, for the site owner to review.
create table public.shared_guide_reports (
  id bigint generated always as identity primary key,
  code text not null references public.shared_guides (code) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);
comment on table public.shared_guide_reports is 'Veritas Logos: reports of shared guide links. Private; reviewed in the dashboard.';
create index shared_guide_reports_code on public.shared_guide_reports (code);
alter table public.shared_guide_reports enable row level security;
revoke all on public.shared_guide_reports from anon, authenticated;

-- Reports a shared link: hides it and records the reason. Works for visitors who aren't signed in.
create or replace function public.report_shared_guide(p_code text, p_reason text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.shared_guides set hidden = true, reports = reports + 1 where code = p_code;
  if found then
    insert into public.shared_guide_reports (code, reason) values (p_code, left(coalesce(p_reason, ''), 1000));
  end if;
end;
$$;

revoke all on function public.report_shared_guide(text, text) from public;
grant execute on function public.report_shared_guide(text, text) to anon, authenticated;

-- Opens one shared guide by its code, if it hasn't been hidden.
create or replace function public.get_shared_guide(p_code text)
returns table (title text, guide jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.title, s.guide, s.created_at from public.shared_guides s where s.code = p_code and not s.hidden;
$$;

revoke all on function public.get_shared_guide(text) from public;
grant execute on function public.get_shared_guide(text) to anon, authenticated;
