-- What a user wants from the rest of the season in one league, once their
-- team is out of the title race (issue #833, slice 2). One of four fixed
-- choices, never free text. No row means "not set"; the product never
-- invents a default.
--
-- Stored in the app (not by email) so it persists across devices. Nothing
-- reads it yet: the out-of-race stakes canonical (slice 3) will. The domain
-- type and read/write helpers live in src/lib/goals/.

create table if not exists public.league_goals (
  user_id uuid not null references auth.users(id) on delete cascade,
  league_id text not null,
  goal text not null
    check (goal in ('finish_high', 'doesnt_matter', 'avoid_last', 'finish_last')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, league_id)
);

create index if not exists league_goals_user_idx
  on public.league_goals (user_id);

-- RLS: a user reads and writes only their own rows.
alter table public.league_goals enable row level security;

create policy "users can read own league goals"
  on public.league_goals for select
  using (auth.uid() = user_id);

create policy "users can insert own league goals"
  on public.league_goals for insert
  with check (auth.uid() = user_id);

create policy "users can update own league goals"
  on public.league_goals for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "users can delete own league goals"
  on public.league_goals for delete
  using (auth.uid() = user_id);
