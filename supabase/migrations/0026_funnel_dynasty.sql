-- Scout ad read counts real dynasty players (Isaiah, 2026-12-20: "use it to
-- qualify if they even do dynasty fantasy"). scout_result_view rows carry one
-- yes/no: does the scouted Sleeper username have at least one dynasty or
-- keeper league. No username, league id or other PII is stored; null on
-- every other event and on rows written before this column.
alter table public.funnel_events add column if not exists dynasty boolean;
