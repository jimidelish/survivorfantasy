# Survivor Fantasy Draft — Project Context

This is a multi-season fantasy draft web app for the TV show Survivor. Users
draft survivors each episode and split a multiplier budget between them;
points come from admin/user-logged in-episode events. Built with Claude in
a chat interface across many iterations — this file summarizes decisions and
conventions so work can continue smoothly in Claude Code.

## Stack

Next.js (App Router, TypeScript) + Supabase (Postgres) + Tailwind + Recharts,
deployed on Vercel's free tier, connected to a GitHub repo for auto-deploy on push.

Next.js 16 and React 19: `params` is a Promise in routes and pages (`await` it,
or `use()` it in client components), and what used to be `middleware.ts` is
`proxy.ts`. Recharts 2 needs the `react-is` override in `package.json` to match
React's version; drop it if Recharts moves to 3.

## Read these first

- `README.md` — full setup instructions, admin page docs, game rules, project structure
- `sql/schema.sql` — the whole database schema, with inline comments explaining
  design choices and manual-entry SQL examples
- `lib/types.ts` — shared types and game constants (multiplier budget numbers, etc.)

## Core game logic (the parts most likely to need touching)

- **"Current season"** is always whichever row in `seasons` has the highest
  `number` — every page uses this except Admin > Season Control, which has
  its own season picker (see below). Resolved server-side by
  `lib/currentSeason.ts`. Currently on **Season 51**.
- **Games** (`games`, `game_members`, `lib/games.ts`): a game is one group of
  friends playing one season. Cast, episodes, events, scoring guide, pick
  locks and watch progress are shared by every game. Picks, winner picks,
  standings, the catch-up leader and `is_handicap` belong to one game. Only
  admins create games (Admin > Games). **Routes about one game's data start
  with `await requireGame(req)`**, which also covers sign-in: the
  `survivor_game` cookie picks between games, but only ones the user is in.
  Always filter `picks`, `winner_picks` and the points views by `game_id`.
  Join links (`/join/<code>`) close when Episode 1 locks; after that admins
  add people. Leaving sets `left_at`: scores stay on the board marked "left
  the game", and don't count towards the catch-up leader. Signed-out visitors
  see no player standings. Backup from before the switch: database schema
  `backup_20261219`.
- **Sign-in** (`lib/session.ts`): a signed httpOnly cookie holds the user id
  and how they proved it. `google` = the Google account connected to that
  user (`users.auth_user_id`); `own` = a password the player set
  (`player_passwords`, `lib/playerPasswords.ts`: scrypt hash, 10 tries then 15
  minutes off; resetting it ends its sessions); `name` and `password` (shared
  `ADMIN_ACCESS_PASSWORD`, admins only) are the old ways in and stop working
  for a user the moment they do either. Supabase Auth is only used for
  the Google handshake (`lib/googleAuth.ts`, `/api/auth/*`), which goes straight
  to Google when `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set, otherwise
  through Supabase, with the same `auth_user_id` either way; the app never
  uses Supabase's own sessions. Existing players connect through a one-time
  personal link from Admin > Players (`player_links`, hash only, token after
  the `#` in `/connect#...`), where they connect Google or set a password. Only
  the link may set one, since anyone can sign in by name until then. Once
  everyone has done one or the other, the name/password
  path in `POST /api/session` and the login page list can be deleted.
  **Every route that changes shared data starts with
  `await requireAdmin(req)`; every route that reads or writes one player's
  data starts with `await requireUser(req)` and uses that user's id. Never
  take a `user_id` from the request for this.** `localStorage` (and
  `user.is_admin` in it) only decides what the UI shows; `NavBar` syncs it
  with `GET /api/session` when the app opens.
- **Season rules** (`lib/seasonRules.ts`): Season 52 on uses the rules the
  owner chose in December 2026, pending the group's vote; **Season 51 keeps its old rules and its
  scores must never change**. Budget is 7 to split across survivors, 5 once 7
  survivors are left, 4 in the finale (`episodes.is_finale`, set in Season
  Control before picks open). Catch-up is +1 per full 100 points behind the
  game's leader as of the previous episode, capped at +2 from 7 left and +1
  in the finale. Max 3× on one survivor. Computed live, never stored
  (`lib/multiplierBudget.ts`). Season 51: always 7, no cap.
- **Missed deadlines** (`lib/autoPicks.ts`): when an episode locks, every
  member of every game without picks gets last week's again (`picks.is_auto`),
  with points on anyone voted out going to random survivors, trimmed if the
  budget shrank. Two **late passes** per player per game
  (`late_passes`, `lib/latePasses.ts`) let someone replace automatic picks
  once, before marking the episode watched. Always lock through
  `lockPicksForEpisode`, never by updating `locked` directly; if filling picks
  fails it unlocks again and nothing is logged.
- **Points** are SQL views, computed fresh on every read, never
  materialized. `survivor_episode_points` is the base. `user_episode_points`
  is weekly picks only, the "without winner pick" comparison on Scores.
  `user_episode_points_with_winner_pick` adds both kinds of winner-pick points
  and is the **real total**: standings, Scores and the catch-up leader all
  read it. All are per game. New views need `security_invoker = on`.
- **Winner picks** are weekly (`weekly_winner_picks`), changeable until the
  episode locks, and carried over at lock while that survivor is still in.
  Each correct week is worth 2 × survivors left. The `weekly_winner_points`
  view adds the whole bonus to the episode where Finale > "Wins" is logged, so
  it never affects catch-up or spoils anything; that event can't be
  renamed or removed (`isProtectedEvent`). Home shows everyone's picks for the
  latest locked episode, but never past the one after the viewer's last
  watched. Season 51 had one season-long pick worth +1× (`winner_picks`,
  read-only now).
- **Events snapshot their point value** at the moment they're logged
  (`events.point_value` is a copy of `event_types.point_value` at insert
  time), so later balance changes to `event_types` never rewrite history.
  Episode Events (`/events`) is tap-to-log (`app/events/EventRecorder.tsx`):
  tap a survivor, then an event, and it saves, because 86% of Season 51's
  saves were one person doing one thing. `app/events/page.tsx` queues saves
  and undos so they run one at a time in tap order; keep new writes in that
  queue. Each tap calls `POST /api/events/bulk`, which creates one `events`
  row per survivor × event type; there's no grouping above the rows, the
  page just remembers which ones a tap made so Undo can remove them.
  Eliminations, the winner, and the first event of an unlocked episode ask
  first. While the episode is hidden from that admin, the "×N" counts only
  include what they logged themselves. Buttons show one group at a time
  (Most used, then each category). Only Advantages has a two-step choice:
  Obtains or Uses, then which; the owner wants every other category laid out
  directly under its subcategory labels. Search covers them all, and rarely
  used events are never left out (`GET /api/admin/event-types`, counts across all seasons).
  Episode Events is readable by every signed-in user, but logging/undo/
  Clear all events are gated to `user.is_admin` client-side (same pattern
  as Update Survivors, Assign Tribes, Scoring Guide's edit controls), and
  the API routes themselves require an admin session.
- **Trigger events** (`lib/eventTriggers.ts`) are a fixed set of
  events (matched by subcategory + name) that, beyond just logging, also automatically
  change the survivor's row (add/mark-used an advantage, set `eliminated`
  — which also clears `current_tribe_id`, see below — change `has_vote`).
  Trigger identity and behavior are hardcoded in code
  — never parsed from admin-entered data — because free-text "what this
  does" can't safely become executable logic. The Scoring Guide's
  per-category Edit mode (`PATCH`/`DELETE /api/admin/event-types/[id]`)
  refuses to rename or remove any of these events for
  the same reason doing either would silently break elimination/advantage
  logging; `point_value` is still freely editable for them. What actually
  changed is recorded on
  `events.trigger_effect` (jsonb) so Undo and "Clear all events"
  (`lib/triggerEngine.ts`'s `reverseTriggerEffect`) can reverse precisely
  that, not just guess at current state. One trigger — "Played: For Someone Else" — can't apply automatically (needs to know
  which advantage, given-or-used, and who to) and instead logs normally,
  then surfaces a modal on the Episode Events page
  (`POST /api/events/[id]/advantage-transfer` completes it). Choosing
  "given to someone" also logs a normal event for the recipient (that
  type's "Obtains" trigger, via `lib/eventTriggers.ts`'s
  `getObtainEventFor`) recording that they received it — "used for
  someone" does not, since nothing changes hands. That extra event is
  tracked on the *original* event's `trigger_effect.createdEventId` so
  undoing the transfer removes it too. If a "Uses"
  trigger fires with no matching active advantage to act on, the event
  still logs — a warning is shown instead of blocking.
- **Event categories**: `event_types` has a `category`, an optional
  `subcategory` ('' = none) and a short `name`. Names repeat ("Extra Vote" is
  under both Obtains and Uses), so **never look an event up or show it by
  name alone**: use subcategory + name, and `eventLabel` for display
  wherever the subcategory isn't already shown above it. Order, icons and
  colors are in `lib/eventCategories.ts`, shared by Episode Events, the
  Scoring Guide and Vote; unlisted ones still work, at the end. Events are
  A-Z within a subcategory. `split_from` marks events split out of an older
  combined one (e.g. "Sing or Dance"), which is retired but keeps its logged
  history; use counts add the original's (`lib/eventUse.ts`).
  `sql/event-subcategories.sql` did the renaming.
- **"Active episode" ≠ "locked."** `episodes.is_current` (one true per season,
  enforced by a partial unique index) is what My Picks / Episode Events default
  to. `episodes.locked` is a separate flag controlling whether picks can
  still be submitted. Both are set from Admin > Season Control.
  **Logging any event also locks that episode's picks** (`lib/lockPicks.ts`,
  called by both `POST /api/events` and `POST /api/events/bulk` before the
  insert, so a failed lock logs nothing). It re-locks on every log, so a
  manual unlock only lasts until the next event; Undo / Clear all events
  never unlock.
- **Watch progress (spoiler protection)** — `watch_progress.watched_through`
  is the last episode a user is marked as having watched. Admins move it for a
  whole game at once (Admin > This week, `app/admin/WatchedPanel.tsx`,
  `/api/admin/games/[id]/watched`), so players don't have to press anything;
  it's still per person, so it applies in all their games. Players can move it
  themselves one episode at a time with a small link shown only where results
  are hidden (`components/WatchLink.tsx`, `/api/watched`,
  `lib/useWatchProgress.ts`). Shared logic is in `lib/watchProgress.ts`.
  Marking ends the chance to use a late pass, so the panel warns first.
  **Having made picks does not count as having watched**: groups watch at
  different times, but everyone picks before air. An episode can be marked
  once it has aired (`locked`, or has any event). While progress is loading,
  or fails to load, treat it as nothing watched. Hiding is client-side, like
  the rest of this app's gating, on four pages:
  - **Stats** (`/api/stats`, `lib/gameStats.ts`) is the exception: the server
    only counts watched episodes, since totals can't be trimmed in the browser.
  - **Home**: link and undo under the standings heading; standings use
    `GET /api/standings?max_episode_number=`.
  - **Scores**: unwatched episodes are dropped from `data.episodes` before
    anything else runs, so totals and "Out Ep N" tags can't leak.
  - **Episode Events**: the event list is replaced by the link, admins
    included; the admin logging form stays usable and shows live state.
  - **My Picks**: survivor cards come from
    `GET /api/survivors?through_episode=N`, where N is the episode before the
    one being picked or the last watched one if earlier.
    `lib/rewindSurvivors.ts` undoes hidden eliminations and vote changes from
    each event's `trigger_effect`; tribes and advantages go by timestamp
    against the first hidden event, since admins also change those by hand.
  Signed-out visitors are unrestricted on Scores by survivor, as always.
  `POST /api/picks` refuses an episode the user has marked watched, even if
  an admin unlocked it.
- **Advantages** are their own table (`survivor_advantages`), not a field on
  `survivors`, so a survivor can hold several at once (e.g. an Idol AND an
  Extra Vote). Rows get `status = 'used'` rather than being deleted.
  **Shot in the Dark is one of these advantage types**, not a boolean field
  on `survivors` (it used to be `survivors.shot_in_the_dark`, since removed)
  — Season Setup CSV import auto-grants every survivor an active "Shot in
  the Dark" row, same as the old "everyone starts eligible" default.
  `survivor_advantages.type` is open text (no DB check constraint) rather
  than the 9-value closed set it started as, because of the next point:
- **Custom advantage types**: the Scoring Guide's admin-only **Add/remove
  advantage** button next to the Advantages heading
  (`app/scoring/page.tsx`'s `AdvantageTypeModal`, with Add/Remove tabs,
  defaulting to Add) lets admins create — or retire — an advantage type at
  runtime, no code change needed.
  - **Add** POSTs a name + chosen color to
    `app/api/admin/advantage-types/route.ts`, which (1) inserts a
    `(name, color)` row into the `advantage_types` table — the real
    uniqueness guard, since `event_types`' upsert would otherwise silently
    reactivate a same-named removed one without complaint — then (2)
    creates two event types called `<name>`, under Advantages > Obtains and
    Advantages > Uses, defaulting to 10 points each (tune via that
    category's normal Edit mode afterward). `advantage_types` only holds
    *custom* types; the 9 built-ins stay hardcoded in `lib/types.ts` and
    are never written there.
  - `getTriggerAction` treats every event under Obtains/Uses as
    `add_advantage`/`use_advantage` for the advantage it's named after,
    built-in or custom. Safe because it can only ever produce those two
    generic actions. `getObtainEventFor` works the same way, and they're
    protected from renaming and removal in the generic per-row UI, so
    removal only happens through this dedicated flow.
  - **Remove** (`DELETE /api/admin/advantage-types/[name]`) soft-deletes
    (`active = false`) both event types and deletes the `advantage_types`
    row — it never touches `survivor_advantages`, so anyone currently
    holding the advantage keeps it (just can't gain new ones or have new
    "Uses" logged, since the event types drop out of Episode Events'
    active list). The Remove tab's dropdown only ever lists custom types
    from `GET /api/advantage-types` — the 9 built-ins are never offered —
    and the route refuses names that aren't in `advantage_types`. `GET /api/advantage-types`
    also returns each type's `activeHolders` (active `survivor_advantages`
    rows for the current season's roster), which the Remove tab shows as a
    warning before removing.
  - `GET /api/advantage-types` (`{name, color, activeHolders}[]`) is a
    public read, also used by My Picks' advantage badges and Episode
    Events' pill colors (falling back to `getAdvantageColor`'s neutral
    default) and by Admin > Update Survivors, which merges the names into
    its "grant an advantage" dropdown alongside the 9 built-ins
    (`ADVANTAGE_TYPES`).
- **Tribes** are a season-scoped table (`tribes`: name + color), not free
  text. `survivors.current_tribe_id` references it (`on delete set null`,
  so deleting a tribe just unassigns its members rather than blocking or
  cascading). A null `current_tribe_id` renders as "No tribe" with no color
  styling.
- **Tribe history** (`survivor_tribe_history`, replacing the old
  `survivors.original_tribe` free-text snapshot) records every real tribe
  assignment a survivor has ever had, in order — appended automatically by
  `PATCH /api/admin/survivors/[id]` (the single code path both Update
  Survivors' dropdown and Assign Tribes' drag-and-drop go through) whenever
  `current_tribe_id` changes to a *new, non-null* tribe. Unassigning to
  null, and a no-op "change" to the tribe they're already on, don't create
  an entry. `tribe_name`/`tribe_color` are **snapshotted** at assignment
  time (same philosophy as `events.point_value`), not a live FK to
  `tribes` — a later rename/recolor/delete of that tribe never rewrites a
  survivor's past. My Picks renders the full chain, all but the last
  struck through. Admin > Update Survivors shows the same chain with a
  delete (×) button on each past entry (`DELETE
  /api/admin/tribe-history/[id]`) for correcting a mistaken assignment —
  that route refuses to delete the *most recent* entry for a survivor,
  since My Picks' "current tribe" display is just "last entry in history,"
  and that has to stay in sync with `survivors.current_tribe_id`.
  **Assign Tribes' drag-and-drop is staged, not immediate** — dragging only
  updates local component state (`pendingAssignments` in
  `app/admin/page.tsx`); the actual `PATCH` calls (and therefore any
  history entries) only fire when "Save changes" is confirmed, batching
  every staged move in one `Promise.all`. This exists specifically so
  trial-and-error dragging doesn't spam history with intermediate moves.
  Update Survivors' tribe dropdown is unaffected — it still saves
  immediately, same as everything else on that tab.
  **Elimination clears `current_tribe_id`** (`set_eliminated` in
  `lib/triggerEngine.ts`, reversed on Undo via the trigger effect's new
  `previousTribeId`) — an eliminated survivor drops to "Unassigned" on
  Assign Tribes rather than still occupying a tribe slot. No new history
  entry is written for this (same rule as any other unassign-to-null), so
  this is the one place `current_tribe_id` and "last entry in history"
  deliberately diverge: My Picks' tribe chain still shows their last real
  tribe, unstruck, as where they ended up, even though they're no longer
  "on" it for Assign Tribes purposes.
- **The host** (`survivors.is_host`, e.g. Jeff Probst) is a real
  `survivors` row — pickable on My Picks and scored per-season through the
  exact same picks/events machinery as any cast member — but never
  eliminated, tribe-assigned, or vote-locked; the app hides those controls
  for `is_host` rows rather than making `eliminated`/`has_vote` nullable.
  `/api/survivors` sorts `eliminated asc, is_host asc, name asc`, which is
  what puts him after the active cast and before eliminated survivors
  (he's never eliminated himself, so alphabetical order alone would place
  him among the active group by name). Auto-created by the Season Setup
  CSV upload for every season (`app/api/admin/survivors-csv/route.ts`
  inserts one if `is_host = true` doesn't already exist for that
  `season_id`) — that same route's full-replace delete explicitly excludes
  `is_host` rows, so re-uploading a season's cast never touches him or his
  history. `idx_one_host_per_season` is a partial unique index backstopping
  "at most one per season."

- **Rules vote** (`/vote`, `rule_votes` table, `app/api/rule-votes`): every
  question is open, questions in `lib/ruleVote.ts`. The Season 52 rules in
  `lib/seasonRules.ts` follow the owner's own ballot and are provisional: the
  vote decides whether they stay, so the page must not call anything decided.
  One changeable ballot per user, no closing date, not tied to a season.
  Nothing is applied
  automatically. `results` (everyone's ballots, with names) is withheld by the
  API until that user has voted. Balance results are the median; votes from
  "Agree with all" count the same as typed ones but carry `group: true`, and
  admins (client-side gate) also see averages with and without them.
  `balance_skip` = "whatever group decides", counted as no opinion.

## Admin page (`/admin`, gated by `users.is_admin`)

- **This week** (`app/admin/ThisWeekTab.tsx`, the default tab) is the weekly
  routine for the current season: who hasn't picked + lock, events, who has
  watched (`WatchedPanel`), start the next episode (create + set active +
  finale). **Update Survivors** and **Assign Tribes** share the Survivors tab.
- **Season Control** has a season picker (`GET /api/seasons`, every season
  newest-first — distinct from `GET /api/seasons/current`, which every
  other page uses and which is always the highest number). Episode
  list/add/lock/set-active/delete and "Picks by user" all operate on
  whichever season is selected there, not necessarily the current one —
  `GET/POST /api/episodes` take an optional `season_id` (falling back to
  current-season when omitted, which is what My Picks/Episode Events do —
  they're untouched by this). Delete cascade-deletes an episode's
  picks/events at the DB level, but first reverses any `trigger_effect` on
  those events — same as "Clear all events" — so it can't silently leave a
  survivor eliminated/advantaged with no event left to explain why.
  **Season Setup no longer exists as its own tab** — it's the CSV upload
  section at the bottom of Season Control now (still creates the season
  from the CSV filename if it doesn't exist, and still full-replaces that
  season's cast — independent of whichever season is selected in the
  picker above it, which only drives episodes/picks). A new season starts
  with no games, so create one per group in the Games tab.
- **Event Type Setup no longer exists as a tab, and the Scoring Guide no
  longer has a CSV upload either** — scoring changes are made directly on
  the public `/scoring` page. Each category heading gets an admin-only
  **Edit** button; while a category is in edit mode, admins can tweak point
  values and/or names inline (`PATCH /api/admin/event-types/[id]`), add a
  new event type to that category (`POST /api/admin/event-types`, upserts
  on (category, name) so re-adding a removed one reactivates its original
  row), or remove one (soft-delete via the same
  `DELETE /api/admin/event-types/[id]`) — renaming/removing is blocked for
  the trigger event types, see above. All of it (point-value edits,
  renames, adds, removals) is staged client-side and only hits the API on
  "Save changes"; only one category can be in edit mode at a time, and its
  Edit/Done button is disabled while it has unsaved staged changes. Outside
  edit mode, or for non-admins, everything renders as plain text exactly
  like before.
- **Update Survivors**: per-survivor eliminated / current tribe (dropdown,
  populated from Assign Tribes) / advantages (including granting/using Shot
  in the Dark, just like any other advantage type), all saved immediately
  (no separate save step).
- **Assign Tribes**: add/rename/recolor/delete this season's tribes, and
  drag survivors between tribe columns (native HTML5 drag-and-drop, no
  added dependency) to set `current_tribe_id`. Used for starting tribes,
  mid-season swaps, and the merge — all just "tribes," no special merge
  concept in the data model.
- A template for the survivors CSV (the only remaining admin CSV upload) is
  in `/templates`.

## My Picks

There's one Save button, in the sticky budget bar. Unsaved work is guarded by
`useUnsavedChanges` / `confirmLeave` (`lib/unsavedChanges.ts`); call
`confirmLeave()` before anything that reloads the page or swaps its data, as
`switchGame` does. "Start from last week's picks" reuses `buildAutoPicks` with
an empty random pool, and only drops people the viewer knows are out.

## Design system

Deliberately not a generic SaaS look — a "tribal council at night" theme:
- Colors (see `tailwind.config.ts`): `jungle` (near-black green bg), `surface`
  / `surface2` (panel backgrounds), `ember` (primary accent, burnt orange),
  `gold` (secondary accent), `parchment` (primary text), `muted` (secondary
  text/labels), `rust` (errors/destructive/locked states).
- Fonts: `Oswald` (`font-display`, headings) + `Work Sans` (`font-body`, everything else).
- `.rope-divider` (thin gold gradient rule) instead of card borders/shadows
  between sections. `.pip` / `.pip.filled` for the multiplier budget dots.

## Hard-won bugs already fixed (don't reintroduce these)

1. **Next.js caches GET route handlers** that don't use dynamic request data.
   Every route in `app/api/**/route.ts` has `export const dynamic = "force-dynamic";`
   — keep this on any new API route.
2. **`next.config.mjs`** also sets `Cache-Control: no-store` on `/api/:path*`
   globally, since `force-dynamic` alone doesn't stop browser/CDN-level caching.
3. **CSV files must be UTF-8.** Files saved as Windows-1252/ANSI (common Excel
   default on Windows) corrupt curly quotes/nicknames into `�` when read.
   Not currently auto-detected or fixed in code — user must re-save as UTF-8.
4. **Broken image fallbacks must use React state**, not imperative
   `element.style.display = "none"` in an `onError` handler — the latter gets
   wiped out on the next unrelated re-render, causing the browser's default
   broken-image icon to reappear. See `components/SurvivorAvatar.tsx` (shared
   by My Picks and Episode Events) for the correct pattern — also sets
   `referrerPolicy="no-referrer"`, since Fandom/Wikia's image CDN 404s
   requests that carry a cross-site `Referer` header (hotlink protection).
5. **`force-dynamic` alone does not stop `fetch()` calls made *inside* a
   route from being cached.** It only stops the route's own output from
   being cached — Next.js's separate Data Cache still applies to individual
   `fetch()` calls by default, and that cache **persists across
   deployments** (a redeploy will NOT clear it). This let the app serve
   stale Supabase data for an unpredictable window — sometimes minutes,
   once observed as long as a day — after an edit, even on a hard refresh.
   Fixed in `lib/supabaseAdmin.ts` by passing a custom `fetch` that forces
   `cache: "no-store"` on every request the Supabase client makes. If a
   future data source is added that isn't routed through `supabaseAdmin`,
   it needs this same treatment.

## Current state / what's been tested

- Season 51 roster (21 survivors) loaded via CSV, including photos and tribes.
- Admin account configured.
- Deployed and working on Vercel, connected to a single Supabase project.
- Not yet tested: a full episode end-to-end (create episode → set active →
  users submit picks → log events → lock → check Scores page charts render
  correctly with real data).

## Known gaps / likely next steps

- No mobile-specific polish pass yet.
- No automatic air-time-based locking (locking is fully manual, by design).
- CSV encoding isn't validated/auto-corrected on upload — a bad encoding
  currently has to be caught by the user and fixed before re-uploading.
- Advantages are still added one-by-one directly in Supabase's table editor
  (no UI) — mentioned in README as a deliberate scope cut, not an oversight.
