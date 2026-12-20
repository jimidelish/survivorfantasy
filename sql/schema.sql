-- Run this entire file once in the Supabase SQL Editor to (re)create everything.
-- If you're upgrading from the single-season version of this app, back up any
-- data you want to keep first — this schema is a breaking change (season-scoped
-- tables, new advantages model, snapshot-on-entry event points).

create extension if not exists "pgcrypto";

-- ============================================================
-- SEASONS
-- "Current season" (used by every page except Admin > Season Control,
-- which has its own season picker) is always whichever row has the
-- highest `number`. To start a new season, just insert a new row here
-- with a higher number — everything else (episodes, survivors, picks)
-- is scoped to a season_id and the app will automatically start
-- pointing at the new one.
-- ============================================================
create table if not exists seasons (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique,
  name text,
  -- Only meant something for Season 51's season-long winner picks. Unused now.
  winner_picks_locked boolean not null default false,
  created_at timestamptz not null default now()
);

-- ============================================================
-- USERS
-- Players and admins.
-- ============================================================
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_admin boolean not null default false,
  -- Unused: moved to game_members.is_handicap, so it can differ per game.
  is_handicap boolean not null default false,
  -- The Supabase Auth user behind their Google account. Null until they
  -- connect one; until then they sign in by name (lib/session.ts).
  auth_user_id uuid unique,
  created_at timestamptz not null default now()
);

-- One unused personal link per player, for connecting Google or setting their
-- own password. Only a hash of
-- the link's token is kept. Deleted once used.
create table if not exists player_links (
  user_id uuid primary key references users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

alter table player_links enable row level security; -- server only

-- Passwords players chose for themselves, instead of connecting Google. Only a
-- salted hash is kept. Ten wrong tries in a row pause sign-in for 15 minutes.
create table if not exists player_passwords (
  user_id uuid primary key references users(id) on delete cascade,
  password_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table player_passwords enable row level security; -- server only

-- ============================================================
-- TRIBES
-- Scoped to a season. Created/renamed/recolored/deleted via
-- Admin > Assign Tribes as swaps and the merge happen through the season.
-- Deleting a tribe just unassigns its members (current_tribe_id -> null,
-- rendered as "no tribe" / default styling) rather than blocking the
-- delete or cascading. See SURVIVOR_TRIBE_HISTORY below for how a
-- survivor's past tribes are tracked (name/color snapshotted there, so a
-- rename/recolor/delete here never rewrites their history).
-- ============================================================
create table if not exists tribes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  name text not null,
  color text not null, -- hex, e.g. '#7B3FA0'
  created_at timestamptz not null default now(),
  unique (season_id, name)
);

create index if not exists idx_tribes_season on tribes(season_id);

-- ============================================================
-- SURVIVORS
-- Scoped to a season since the cast is different every time.
-- ============================================================
create table if not exists survivors (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  name text not null,
  photo_url text,
  current_tribe_id uuid references tribes(id) on delete set null,
  eliminated boolean not null default false,
  has_vote boolean not null default true, -- false = hit with a "no vote" twist/punishment
  -- The host (Jeff Probst) — pickable and scored per-season like any other
  -- survivor, but never eliminated/tribe-assigned/vote-locked; the app
  -- hides those controls for is_host rows rather than making eliminated/
  -- has_vote nullable. Auto-created for every season by the Season Setup
  -- CSV upload (app/api/admin/survivors-csv/route.ts), which also excludes
  -- is_host rows from its full-replace delete, so re-uploading a season's
  -- cast roster never touches the host row (or his picks/events history).
  is_host boolean not null default false,
  created_at timestamptz not null default now(),
  unique (season_id, name)
);

create unique index if not exists idx_one_host_per_season
  on survivors(season_id) where is_host;

create index if not exists idx_survivors_season on survivors(season_id);

-- A survivor can hold several advantages at once. Each row is one advantage;
-- mark it 'used' (rather than deleting) so history is preserved.
-- `type` is open text, not a fixed enum — besides the 9 built-in advantage
-- types (lib/types.ts's ADVANTAGE_TYPES), admins can create new ones at
-- runtime via the Scoring Guide's "Add advantage" button (see
-- app/api/admin/advantage-types/route.ts and lib/eventTriggers.ts's
-- getTriggerAction naming-convention fallback), so this can't be a closed
-- check constraint.
create table if not exists survivor_advantages (
  id uuid primary key default gen_random_uuid(),
  survivor_id uuid not null references survivors(id) on delete cascade,
  type text not null,
  status text not null default 'active' check (status in ('active', 'used')),
  acquired_at timestamptz not null default now(),
  used_at timestamptz
);

-- Custom advantage types only (the 9 built-ins stay hardcoded in
-- lib/types.ts's ADVANTAGE_TYPES/ADVANTAGE_COLORS) — created by the
-- Scoring Guide's "Add advantage" popup alongside an event type of that
-- name under Advantages > Obtains and another under Advantages > Uses. `color` is what the admin picked
-- in that popup; it's what My Picks/Episode Events render for this type
-- instead of the neutral fallback (see lib/types.ts's getAdvantageColor).
create table if not exists advantage_types (
  name text primary key,
  color text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_survivor_advantages_survivor on survivor_advantages(survivor_id);

-- Every tribe a survivor has ever been assigned to, in order — appended to
-- automatically (app/api/admin/survivors/[id]/route.ts) whenever
-- current_tribe_id changes to a new, real tribe (not on unassignment to
-- "no tribe," and not a duplicate row if "changed" to the same tribe it's
-- already on). tribe_name/tribe_color are a SNAPSHOT at assignment time,
-- not a live reference to `tribes` — same philosophy as events.point_value
-- — so a later rename/recolor/delete of that tribe never rewrites what a
-- survivor's history actually looked like. My Picks renders these in
-- order, all but the last struck through.
create table if not exists survivor_tribe_history (
  id uuid primary key default gen_random_uuid(),
  survivor_id uuid not null references survivors(id) on delete cascade,
  tribe_name text not null,
  tribe_color text not null,
  assigned_at timestamptz not null default now()
);

create index if not exists idx_survivor_tribe_history_survivor
  on survivor_tribe_history(survivor_id, assigned_at);

-- ============================================================
-- EPISODES
-- Scoped to a season. Number is unique within a season, not globally.
-- ============================================================
create table if not exists episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  number integer not null,
  title text,
  air_date timestamptz,
  locked boolean not null default false,
  is_current boolean not null default false, -- the one episode users draft/log events for by default
  is_finale boolean not null default false, -- smaller budgets (lib/seasonRules.ts); set before picks open
  created_at timestamptz not null default now(),
  unique (season_id, number)
);

create index if not exists idx_episodes_season on episodes(season_id);

-- Enforces at most one "active" episode per season. The app also handles
-- this in code (unsetting the old one when a new one is marked active),
-- but this index is a hard backstop against ever having two.
create unique index if not exists idx_episodes_one_active_per_season
  on episodes(season_id) where is_current;

create unique index if not exists idx_episodes_one_finale_per_season
  on episodes(season_id) where is_finale;

-- ============================================================
-- EVENT TYPES
-- A single evolving scoring table, NOT scoped to a season or episode.
-- Edit point values, add, or retire entries any time — because `events`
-- snapshots the point value at the moment it's logged (see below),
-- changing a value here never rewrites history, only affects future events.
-- Set `active = false` to hide an old event type from the entry form
-- without breaking existing events that reference it.
-- ============================================================
create table if not exists event_types (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  -- '' = none. Short names like "Extra Vote" repeat across subcategories.
  subcategory text not null default '',
  name text not null,
  point_value integer not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- Set when an event was split in two: the retired event it came from, so
  -- "how often it was used" counts still make sense.
  split_from uuid references event_types(id),
  unique (category, subcategory, name)
);

-- ============================================================
-- EVENTS
-- What actually happened, per survivor, per episode. point_value is a
-- COPY of event_types.point_value at the moment this row was inserted,
-- so later balance changes to event_types don't retroactively alter
-- points that were already scored.
-- ============================================================
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references episodes(id) on delete cascade,
  survivor_id uuid not null references survivors(id) on delete cascade,
  event_type_id uuid not null references event_types(id) on delete restrict,
  point_value integer not null,
  entered_by_user_id uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  -- Set only for "trigger" event types (see lib/eventTriggers.ts). Records
  -- exactly what this event automatically changed on the survivors/
  -- survivor_advantages tables, so Undo and "Clear all events" can reverse
  -- precisely that, not just guess at the current state. Null for every
  -- other (non-trigger) event type.
  trigger_effect jsonb
);

create index if not exists idx_events_episode on events(episode_id);
create index if not exists idx_events_survivor on events(survivor_id);

-- ============================================================
-- GAMES
-- One group of friends playing one season. Cast, episodes, events, scoring
-- and pick locks are shared by every game; picks, winner picks, standings
-- and the catch-up bonus belong to a game. See lib/games.ts.
-- ============================================================
create table if not exists games (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  name text not null,
  -- For /join/<code>. Works until the season's first episode locks.
  join_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  created_at timestamptz not null default now(),
  unique (season_id, name)
);

create table if not exists game_members (
  game_id uuid not null references games(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  -- Sees everyone else's picks before making their own. Set in Admin > Games.
  is_handicap boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz, -- set = left or removed; their scores stay on the board
  primary key (game_id, user_id)
);

create index if not exists idx_game_members_user on game_members(user_id);

alter table games enable row level security; -- server only
alter table game_members enable row level security;

-- ============================================================
-- PICKS
-- One row per (game, user, episode, survivor). Multiplier is 1-3.
-- The app enforces (server-side) that the multipliers a user assigns
-- for a given episode sum to exactly their budget for that episode
-- (see lib/seasonRules.ts and lib/multiplierBudget.ts; it depends on the
-- previous episode) — that logic lives in the API, not the database,
-- since it depends on computing standings as of the previous episode.
-- ============================================================
create table if not exists picks (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  episode_id uuid not null references episodes(id) on delete cascade,
  survivor_id uuid not null references survivors(id) on delete cascade,
  multiplier integer not null check (multiplier >= 1 and multiplier <= 3),
  is_auto boolean not null default false, -- made by lib/autoPicks.ts after a missed deadline
  created_at timestamptz not null default now(),
  unique (game_id, user_id, episode_id, survivor_id)
);

create index if not exists idx_picks_user_episode on picks(user_id, episode_id);

-- ============================================================
-- WINNER PICKS (SEASON 51 ONLY)
-- Since Season 52, winner picks are weekly: see WEEKLY WINNER PICKS below.
-- One survivor per (game, user) — a season-long bet, not tied to any
-- episode's weekly picks/budget. Worth +1x that survivor's points on top
-- of whatever the user separately picks them at each week (stacks, doesn't
-- replace), for every episode of the season including ones before the
-- pick was made and ones after the survivor is eliminated. Freely
-- changeable (upsert on game_id+user_id) until an admin locks the season
-- via Admin > Season Control (seasons.winner_picks_locked).
-- ============================================================
create table if not exists winner_picks (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  season_id uuid not null references seasons(id) on delete cascade,
  survivor_id uuid not null references survivors(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (game_id, user_id)
);

create index if not exists idx_winner_picks_season on winner_picks(season_id);

-- ============================================================
-- WEEKLY WINNER PICKS
-- Who each player thinks wins the season, picked again each episode. If
-- unchanged, the last one is copied forward when the episode locks, as long
-- as that survivor is still in. Scored by weekly_winner_points below.
-- ============================================================
create table if not exists weekly_winner_picks (
  game_id uuid not null references games(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  episode_id uuid not null references episodes(id) on delete cascade,
  survivor_id uuid not null references survivors(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (game_id, user_id, episode_id)
);

alter table weekly_winner_picks enable row level security; -- server only

-- One row per late pass used (lib/latePasses.ts). Two per player per game.
create table if not exists late_passes (
  game_id uuid not null references games(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  episode_id uuid not null references episodes(id) on delete cascade,
  used_at timestamptz not null default now(),
  primary key (game_id, user_id, episode_id)
);

alter table late_passes enable row level security; -- server only

-- ============================================================
-- WATCH PROGRESS
-- The last episode each user is marked as having watched this season, by an
-- admin in Admin > Games or by themselves. Results past it stay hidden:
-- see lib/watchProgress.ts. No row = nothing watched yet.
-- ============================================================
create table if not exists watch_progress (
  user_id uuid not null references users(id) on delete cascade,
  season_id uuid not null references seasons(id) on delete cascade,
  watched_through integer not null default 0 check (watched_through >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, season_id)
);

alter table watch_progress enable row level security; -- server only, like rule_votes

-- ============================================================
-- RULE VOTES
-- One ballot per user for the rules vote (/vote), changeable anytime. Not
-- tied to a season: starting a new one must not hide votes already cast.
-- The questions live in lib/ruleVote.ts, so answers are stored as jsonb:
--   event_votes: { event_type_id: { value, group } } — group = true means
--                it came from "Agree with all" rather than typed by hand
--   choices:     { question_id: { picks: [option_id], favorite } }
--   follow_ups:  { follow_up_id: option_id }
--   comments:    { section_id: text }
-- balance_skip = "whatever the group decides": no event_votes at all.
-- To start a fresh vote: delete from rule_votes;
-- ============================================================
create table if not exists rule_votes (
  user_id uuid primary key references users(id) on delete cascade,
  balance_skip boolean not null default false,
  event_votes jsonb not null default '{}',
  choices jsonb not null default '{}',
  follow_ups jsonb not null default '{}',
  comments jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Only the server (service_role key) reads or writes ballots. With no
-- policies, RLS blocks the public anon key entirely.
alter table rule_votes enable row level security;

-- ============================================================
-- POINTS CALCULATION VIEWS
-- Computed on the fly from events/picks, so they're always in sync —
-- no separate table to keep updated when events or event_types change.
-- security_invoker keeps them behind the tables' RLS; keep it on new ones.
-- ============================================================

-- Total points each survivor scored in each episode.
create or replace view survivor_episode_points with (security_invoker = on) as
select
  e.episode_id,
  e.survivor_id,
  sum(e.point_value) as points
from events e
group by e.episode_id, e.survivor_id;

-- Total points each user scored in each episode from their weekly picks
-- ONLY, without any winner-pick points. Scores can show this as a comparison;
-- user_episode_points_with_winner_pick below is the real total.
create or replace view user_episode_points with (security_invoker = on) as
select p.user_id, p.episode_id, sum(coalesce(sep.points, 0) * p.multiplier) as points, p.game_id
from picks p
left join survivor_episode_points sep
  on sep.episode_id = p.episode_id and sep.survivor_id = p.survivor_id
group by p.user_id, p.episode_id, p.game_id;

-- Season 51's winner-pick bonus, isolated: a user's winner pick's
-- survivor's points that episode (flat x1), for every episode of that
-- pick's season — even one where they didn't separately pick that
-- survivor at all, and even after the survivor is eliminated.
create or replace view winner_pick_episode_points with (security_invoker = on) as
select wp.user_id, e.id as episode_id, coalesce(sep.points, 0) as points, wp.game_id
from winner_picks wp
join episodes e on e.season_id = wp.season_id
left join survivor_episode_points sep
  on sep.episode_id = e.id and sep.survivor_id = wp.survivor_id;

-- Everyone who is out, and the episode it happened in. Null = an admin marked
-- them out by hand, with no event to say when.
create or replace view survivor_exits with (security_invoker = on) as
select
  s.id as survivor_id,
  s.season_id,
  (select max(ep.number)
   from events ev join episodes ep on ep.id = ev.episode_id
   where ev.survivor_id = s.id and ev.trigger_effect->>'kind' = 'set_eliminated') as episode_number
from survivors s
where s.eliminated and not s.is_host;

-- How many survivors were still in going into each episode (not the host).
create or replace view episode_survivors_left with (security_invoker = on) as
select e.id as episode_id, count(s.id)::int as survivors_left
from episodes e
left join survivors s on s.season_id = e.season_id and not s.is_host
  and not exists (
    select 1 from survivor_exits x
    where x.survivor_id = s.id and (x.episode_number is null or x.episode_number < e.number)
  )
group by e.id;

-- Weekly winner picks that turned out right: 2 points per survivor left that
-- week, all added in the episode where the win is logged. So they stay out of
-- the catch-up bonus, and stay hidden until a viewer has watched the finale.
-- Looks the winner up by subcategory and name, which lib/eventTriggers.ts protects.
create or replace view weekly_winner_points with (security_invoker = on) as
select wwp.user_id, won.episode_id, sum(2 * esl.survivors_left) as points, wwp.game_id
from (
  select distinct on (ep.season_id) ep.season_id, ev.episode_id, ev.survivor_id
  from events ev
  join event_types et on et.id = ev.event_type_id
  join episodes ep on ep.id = ev.episode_id
  where et.subcategory = 'Finale' and et.name = 'Wins'
  order by ep.season_id, ev.created_at desc
) won
join episodes pe on pe.season_id = won.season_id
join weekly_winner_picks wwp on wwp.episode_id = pe.id and wwp.survivor_id = won.survivor_id
join episode_survivors_left esl on esl.episode_id = pe.id
group by wwp.user_id, won.episode_id, wwp.game_id;

-- The "real" per-episode total: weekly-picks points plus winner-pick points,
-- season-long (Season 51) or weekly (since). This, not the plain
-- user_episode_points above, is what Scores and Home display.
create or replace view user_episode_points_with_winner_pick with (security_invoker = on) as
select user_id, episode_id, sum(points) as points, game_id
from (
  select user_id, episode_id, points, game_id from user_episode_points
  union all
  select user_id, episode_id, points, game_id from winner_pick_episode_points
  union all
  select user_id, episode_id, points, game_id from weekly_winner_points
) parts
group by user_id, episode_id, game_id;

-- Season-to-date totals per user, weekly picks only — feeds the
-- multiplier budget's "behind the leader" bonus, and doubles as the
-- "without winner pick" comparison baseline.
create or replace view user_season_points with (security_invoker = on) as
select ep.season_id, uep.user_id, sum(uep.points) as points, uep.game_id
from user_episode_points uep
join episodes ep on ep.id = uep.episode_id
group by ep.season_id, uep.user_id, uep.game_id;

-- Season-to-date totals including the winner-pick bonus — what Home
-- standings and Scores actually display as real season totals.
create or replace view user_season_points_with_winner_pick with (security_invoker = on) as
select ep.season_id, uepw.user_id, sum(uepw.points) as points, uepw.game_id
from user_episode_points_with_winner_pick uepw
join episodes ep on ep.id = uepw.episode_id
group by ep.season_id, uepw.user_id, uepw.game_id;

-- ============================================================
-- SEED DATA
-- ============================================================
insert into seasons (number, name) values (51, 'Survivor 51')
on conflict do nothing;

insert into event_types (category, name, point_value) values
  ('Challenge', 'Won individual immunity', 5),
  ('Challenge', 'Won team/tribe immunity', 3),
  ('Challenge', 'Won reward challenge', 2),
  ('Advantage', 'Found hidden immunity idol', 3),
  ('Advantage', 'Played idol successfully', 4),
  ('Advantage', 'Found an advantage (any type)', 2),
  ('Strategy', 'Made a big strategic move', 2),
  ('Tribal Council', 'Received a vote at tribal council', -1),
  ('Tribal Council', 'Voted out', -5),
  ('Other', 'Eliminated (medical or quit)', -5)
on conflict (category, subcategory, name) do nothing;

-- Make your own account an admin so you can access /admin:
-- update users set is_admin = true where name = 'YOUR NAME HERE';

-- Survivors and event types are managed from the Admin page via CSV upload
-- (see README section "Admin page" for the file naming scheme and templates).
-- Advantages are still added manually, since they change constantly during
-- an episode and a CSV round-trip would be slower than just doing this:
-- insert into survivor_advantages (survivor_id, type)
--   values ('<survivor-uuid>', 'Immunity Idol');

-- Episodes are created from Admin > Season Control. If you ever need to do
-- it manually instead:
-- insert into episodes (season_id, number, title) values ('<season-uuid>', 1, 'Premiere');

-- Start a new season later: just insert a survivors CSV named survivors_s52.csv
-- (or whatever the new season number is) from the Admin page — it creates the
-- season row automatically if it doesn't exist yet.
