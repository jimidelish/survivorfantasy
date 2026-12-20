# Survivor Fantasy Draft

A multi-season fantasy draft league for Survivor. Each episode, players draft
survivors and split a multiplier budget between them (base 7, plus a bonus for
trailing the leader of their game), up to 3× on any one survivor. Points come from
events logged during the episode against a fully configurable scoring table.

Built with **Next.js** (App Router), **Supabase** (Postgres), **Recharts**, and
**Tailwind**, deployed on **Vercel's free tier**.

---

## 1. One-time setup

### A. Create the database (Supabase — free tier)

1. Go to [supabase.com](https://supabase.com) and create a project.
2. Open **SQL Editor > New query**, paste in the entire contents of
   [`sql/schema.sql`](./sql/schema.sql), and run it. This creates every table,
   the points views, and seeds a `Season 51` row plus a starter scoring table.
3. Get your three keys from the **Connect** button (or Settings > API Keys):
   Project URL, the **publishable** key (some projects call this "anon"), and
   the **secret** key (some projects call this "service_role").

### B. Run the app locally

```bash
npm install
cp .env.local.example .env.local
# paste your three Supabase values into .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and sign in with any name
to create your first account.

### C. Deploy to Vercel (free tier)

1. Push this project to a GitHub repository.
2. Import it at [vercel.com](https://vercel.com) — Vercel auto-detects Next.js.
3. Add the same environment variables under Project Settings before
   deploying: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_ACCESS_PASSWORD`.
4. Click **Deploy**. From then on, `git push` automatically redeploys.

---

## 2. Admin page

Season, episode, survivor, and tribe management has a UI at `/admin`, gated
to accounts with `is_admin = true`. (Event-type/scoring management moved to
the public `/scoring` page — see section 4.) Make yourself an admin once via
the Supabase SQL Editor:

```sql
update users set is_admin = true where name = 'Your Name';
```

The Admin page opens on **This week**, with four more tabs: **Season
Control**, **Survivors** (Update Survivors and Assign Tribes), **Games** and
**Players**.

### This week — the weekly routine in order

1. **Picks**: who hasn't picked yet in each game, and a button to lock.
2. **Events**: how many are logged, and a link to record them.
3. **Who has watched**: shows players their results.
4. **Start the next episode**: creates it if needed and makes it active, once
   this one is locked. Tick **It's the finale** here when it is.

### Season Control — a season picker, episodes, picks, and roster setup

A **Season** dropdown at the top picks which season the rest of this tab
operates on — every season, not just the current one (useful for setting
up next season's episodes ahead of time, or reviewing a past one). It's
labeled "(current)" next to whichever season is actually current (highest
number) — that's the only one **My Picks** and **Episode Events** ever use,
regardless of what's selected here.

- Add episodes (number + optional title) for the selected season.
- Mark one episode **active** — separate from locking. The active episode
  is what My Picks and Episode Events default to, but only for the season
  that's actually current. Only one episode per season can be active at a
  time (enforced at the database level).
- **Lock/unlock** picks per episode. Logging an event for an episode also
  locks its picks automatically. You can unlock them here for a late
  picker, but the next event logged locks them again. Undoing or clearing
  events doesn't unlock them. Locking also gives automatic picks to anyone
  who missed the deadline.
- **Mark as finale** shrinks budgets for that episode. Do it before anyone
  picks; picks over the new budget are trimmed when it locks.
- **Delete** an episode entirely (behind a confirmation) — permanently
  removes its picks and events, reversing anything those events
  automatically changed (eliminated status, advantages, vote status) first.
- View every user's submitted picks for any episode and game (survivor +
  multiplier), read-only.

At the bottom, **Start a new season, or replace a cast** uploads a survivor roster CSV named
**`survivors_s{season}.csv`** (e.g. `survivors_s51.csv`) — independent of
whichever season is selected in the picker above, since the season it
targets comes from the filename, not the dropdown. Templates are in
[`templates/`](./templates). Headers:

```
name,photo_url
```

The app parses the season number straight out of the filename. If that
season doesn't exist yet, it's created automatically. This is a **full
replace, scoped to that one season only**: every existing survivor for that
season is deleted (cascading to any picks/events/advantages tied to them)
before the new roster is inserted — other seasons are never touched, and
neither is the host (see below). There's a confirmation checkbox in the UI
before this runs. Survivors start with no current tribe assigned (tribes
don't exist yet at CSV-upload time) — assign them afterward in Assign
Tribes.

This upload also makes sure the season has a **host** row (e.g. Jeff
Probst) — creating one automatically if it's missing, never touching it if
already there. He's not part of the CSV; he's pickable and scored per
season like any other survivor, but with no tribe, elimination, or vote
status.

### Update Survivors — eliminate, tribe, advantages

Per-survivor controls, all saved immediately (no separate save step):
eliminated status, current tribe (a dropdown populated from Assign Tribes),
and advantages — grant a new one, mark an active one used, or remove one
entirely (for correcting a mistaken add; distinct from marking it used,
which keeps the row for history). Shot in the Dark is one of the advantage
types here, not a separate field — Season Setup CSV import grants every
survivor an active one automatically.

Below the tribe dropdown, their full tribe path is shown the same way as
My Picks (past tribes struck through, current one not) — with an **×** on
each past entry to delete it from history, for correcting a mistaken
assignment. The current (most recent) entry can't be deleted this way;
reassign them to a different tribe instead, which appends a new entry.

### Assign Tribes — manage tribes and drag survivors onto them

Add, rename, recolor, or delete this season's tribes (starting tribes, a
swap, or the merge — all just "tribes," no special case for any of them),
then drag survivor chips between tribe columns to assign them. Deleting a
tribe unassigns its members back to "No tribe" rather than blocking the
delete or touching the survivors themselves.

**Dragging only stages a change** — a moved chip shows an "unsaved" tag
and a gold border, and nothing is saved (or added to anyone's tribe
history) until you click **Save changes**, which confirms the count before
committing them all at once. This keeps trial-and-error dragging from
cluttering history with intermediate moves. **Discard** clears all staged
moves without saving. Switching tabs before saving loses any staged
drags, same as a page refresh would.

Every real assignment — here, or from the tribe dropdown in Update
Survivors (which saves immediately, unlike dragging here) — appends to
that survivor's tribe history, shown on My Picks. Unassigning to "No
tribe" isn't recorded (nothing meaningful to show struck through), and
re-"assigning" someone to the tribe they're already on doesn't create a
duplicate entry.

---

## 3. How the game works

These are the rules from Season 52 on. Season 51 keeps the ones it was played
under: a budget of 7 all season, no catch-up cap, no automatic picks, and one
winner pick for the whole season worth +1× that survivor's points.

### Multiplier budget

Every user starts each episode with a budget of multiplier points to spread
across their picks, with a **max of 3×** on any single survivor. On top of
that they get **+1 for every full 100 points they trailed the leader of their
game** as of the *previous* episode:

| | Budget | Most catch-up can add |
|---|---|---|
| More than 7 survivors left | 7 | No limit |
| 7 or fewer left | 5 | +2 |
| Finale | 4 | +1 |

Episode 1 has no catch-up. This is computed live by
`lib/multiplierBudget.ts` and enforced server-side in `POST /api/picks` — it's
never stored, so it can't drift out of sync with actual standings.

### Missing the deadline

Picks lock when the first event is logged. Anyone without picks gets last
week's again. Points on someone who's been voted out go to random survivors,
and if the budget shrank, points come off their biggest picks. Each player has
two **late passes** per season in each game: one lets you replace automatic
picks once, before you mark the episode as watched.

### Scoring

1. An event type (e.g. "Won individual immunity", worth 5 points) is logged
   against a survivor for a specific episode from the **Episode Events** page.
2. The event stores a **copy** of the point value at that moment (`events.point_value`),
   so later balance changes to `event_types` never rewrite history.
3. A survivor's total points in an episode = sum of their logged events that
   episode (`survivor_episode_points` view).
4. A user's points in an episode = sum, across their picks, of
   `survivor's episode points × multiplier assigned` (`user_episode_points`
   view) — see **Winner pick** below for the separate bonus on top of this.
5. Season standings = sum of a user's points across every episode
   (`user_season_points` view).

These are all SQL views, computed fresh on every read — there's no
materialized/stored points table to keep in sync.

### Winner pick

Each week, pick who you think wins the season. Every week you were right is
worth **2 points for each survivor left at the time** (up to 338 points over a
season like 51). It's all added in the finale, so it never affects catch-up.
Your pick carries over until you change it or they're voted out, and everyone
in your game can see it once the episode locks. The host can't be picked.

The bonus is a separate layer: `user_episode_points` leaves it out, and
`user_episode_points_with_winner_pick`, which Scores and Home show, adds it.

### "I've watched it" (spoiler protection)

Everyone picks before an episode airs, but not everyone watches it at the
same time. So a signed-in user only sees results up to the last episode
they're marked as having watched. An admin does that for a whole game in
**Admin > This week**: press **Everyone watched Episode N**, untick anyone who
missed it, and save. **Change who's watched** corrects it later. Watching is
per person, so it applies in all their games, and it ends their chance to use
a late pass for that episode. Anyone who can't wait can use the small **Show
results** link wherever results are hidden. An episode counts as aired once
its picks are locked or something has been logged. Making picks doesn't reveal
anything, and missing an episode's picks doesn't block you. Once you've
marked an episode watched you can't change its picks, even if an admin
unlocks it. Signed-out visitors only see scores by survivor.

---

## 4. Pages

- **Home (`/`)** — whether you need to do anything this week (picks open, no
  winner pick yet), your own picks, then your game's standings with what
  everyone gained and how they moved in the last episode you've watched, and
  everyone's winner picks. Nothing here goes past what you've watched.
- **My Picks (`/picks`)** — pick an episode, see your multiplier budget (with
  an explanation if you're getting a trailing-leader bonus), and assign
  multipliers to survivors. Each survivor card doubles as the "who's still
  in" reference: tribe history, season points, per-episode average, and any
  active advantages (Shot in the Dark included) as colored tags, right next
  to the stepper — all as of the episode before the one you're picking, or
  the last one you've watched if that's earlier. Tribe history shows every tribe a survivor has been
  assigned to, in order — past ones struck through, only the current one
  not, updating automatically every time an admin reassigns them (see
  Assign Tribes below). The host (e.g. Jeff Probst) is pickable too, tagged
  "Host," and sorted right after the active cast and before eliminated
  survivors — with no tribe, elimination, or vote status, since none of
  that applies to him.

  A **Winner pick** card sits above the episode selector, for this week's
  guess at who wins the season. It doesn't use any of your budget. If you
  missed the deadline, a note says so and offers a late pass.

  **Start from last week's picks** copies them, minus anyone you know is out,
  for you to adjust and save. Leaving with unsaved picks asks first (except
  the browser's Back button, which the app can't catch).
- **Scores (`/scores`)** — one page, toggle between a stacked bar chart of
  points **by player** or **by survivor**, each bar segmented by episode, plus
  a sorted totals list below. If you're signed in, any
  episode you haven't marked as watched — and anything it would
  reveal, including an elimination that happened there — is left out of
  the chart, the per-episode filter, and the totals, with a note showing
  which episode you're currently caught up through.
- **Stats (`/stats`)** — your game's season so far, through the last episode
  you've watched: records, a table of players, which survivors were picked
  most and earned most, and which events scored most.
- **Episode Events (`/events`)** — open to every signed-in user, but
  logging is admin-only. Non-admins pick an episode and see a read-only
  "Events this episode" list — unless they haven't marked that episode as
  watched, in which case the list is replaced with the Show results link;
  this applies to admins too, separately from their ability to log events,
  which always stays available. Admins get that list plus the
  recorder (`app/events/EventRecorder.tsx`): tap a survivor, then tap what
  they did, and it's logged straight away. Tapping again logs it again, and
  buttons show a count such as "×3" for the selected survivor. Survivors are
  grouped by tribe, with anyone out of the game behind a "show" link. Buttons
  switch between your 12 most-logged events and each category (styled in
  `lib/eventCategories.ts`), split into subcategories, A-Z. For
  advantages, tap Obtains or Uses, then which advantage. A search box covers
  every category. **Select several**, or tapping a tribe's name, logs one event for
  a whole group. "Just logged" has an Undo for each tap, even while the
  episode is hidden from you. Eliminations, the season winner, and the first
  event of an episode (which locks picks) ask for confirmation. "Clear all
  events" wipes the whole episode. Some event types are "triggers" — logging
  them also automatically updates the survivor (advantages, eliminated, vote
  status); Undo and Clear all events reverse that automatically too. One
  trigger needs more input (which advantage, given away or used, and to
  whom), so it opens a small follow-up prompt right after logging.
- **Vote (`/vote`)** — signed-in players vote on next season's rules: winner
  picks, budget and catch-up, late picks, and event point values. Votes can
  be changed anytime, and results (with names) appear once you've voted.
  Results aren't applied automatically. Needs the `rule_votes` table from
  `sql/schema.sql`. To start over, run `delete from rule_votes;`.
- **Scoring Guide (`/scoring`)** — open to everyone, not just signed-in
  users: a read-only reference of every active event type, grouped by
  category and subcategory, showing what it's worth (positive in gold, negative in rust).
  Admins get an **Edit** button on each category heading; while that
  category is in edit mode, its point values and names become
  inline-editable fields, and the admin can add a new event type to that
  category, optionally in a subcategory (`POST /api/admin/event-types`) or remove one (`DELETE` on
  `/api/admin/event-types/[id]`, a soft-delete that keeps the row — and
  any past events' recorded points — but hides it going forward).
  Everything (point-value edits, renames, adds, removals) is staged
  locally and only hits the API when you click **Save changes**
  (`PATCH /api/admin/event-types/[id]` for edits/renames); only one
  category can be in edit mode at a time, and you can't close it or switch
  to another while it has unsaved changes. Outside edit mode, or for
  non-admins, everything is plain read-only text. **Renaming and removal
  are both blocked for events with a built-in effect** (see
  Episode Events above) — their exact subcategory and name are how the
  trigger engine finds them, so changing one would silently break
  elimination/advantage logging; their point values are still freely
  editable. See `lib/eventTriggers.ts` for the full list and what each one
  does.
- **Add/remove advantage** — an admin-only button beside the Advantages
  heading opens a popup with two tabs (Add, the default, and Remove).
  **Add** creates a brand-new advantage type from a name and a color (no
  code change needed): an event with that name under Obtains and
  another under Uses (10 points each by default — adjust via that category's
  Edit button afterward), which the trigger engine recognizes by
  subcategory alone — logging either on Episode Events
  grants/marks-used the advantage exactly like the 9 built-in types, and
  "Played: For Someone Else" works with it too. The chosen
  color is what shows up on My Picks' advantage badges and Episode Events'
  pill headers for it. **Remove** lists only custom advantage types (never
  the 9 built-ins) in a dropdown, warns if any survivor currently holds the
  selected one, and on confirm retires both its event types (past events
  that used them keep their recorded points — nothing is deleted, just
  deactivated) without taking the advantage away from anyone who already
  has it. The Update Survivors tab's manual "grant an advantage" dropdown
  includes custom types too, right alongside the 9 built-ins.

---

## 5. Notes

- **Episode Events is readable by every signed-in user, but logging is
  admin-only** — gated client-side the same way as Update Survivors,
  Assign Tribes, and Scoring Guide's edit controls: the page itself is
  open, and admin-only pieces are just shown/hidden based on
  `user.is_admin` rather than living behind a separate route. Episode-level
  controls (locking, setting the active episode, season setup) are
  admin-only, at `/admin`. Scoring Guide (`/scoring`) is readable by anyone,
  including signed-out visitors — only the inline point-value edits and the
  CSV upload are admin-only.
- **"Active episode" is separate from "locked."** Active determines what My
  Picks and Episode Events default to; locked determines whether picks can
  still be submitted/changed. You'll usually flip both together (make an
  episode active when it airs, lock it once tribal council happens), but
  they're independent so you have room to, say, unlock a past episode to fix
  a mistake without changing what's currently "active."
- **Separate games.** Each group of friends has its own game: its own picks,
  standings and catch-up bonus, on the same cast, episodes, events and
  scoring. Admins create games and share join links from Admin > Games. Join
  links close when Episode 1 locks; after that an admin adds people. Someone in
  several games switches between them in the header. A new season needs a new
  game for each group.
- **Season 52 rules.** Budget 7, then 5 from 7 survivors left, then 4 in the
  finale. Catch-up is +1 per 100 points behind, up to +2 from 7 left and +1 in
  the finale. Winner picks are weekly: 2 points per survivor left for each
  week you were right, added after the finale. Miss the deadline and you get
  last week's picks, with random survivors replacing anyone voted out; two
  late passes a season let you choose your own before you watch. Season 51
  keeps its old rules. The numbers are in `lib/seasonRules.ts`.
- **Mark the finale** in Admin > Season Control before anyone picks for it.
- **Signing in.** Each existing player connects a Google account or sets their
  own password, through a personal link from Admin > Players, and keeps their
  picks, scores and votes. Until then they can still pick their name, and
  admins still need the shared `ADMIN_ACCESS_PASSWORD`. Afterwards, only that
  Google account or password signs in as them. Forgotten passwords are reset
  with a new personal link. Ten wrong tries pause sign-in for that player for
  15 minutes. New players joining through a join link use Google. The server
  works out who's asking from a 90-day signed cookie (`lib/session.ts`), never
  from what the browser
  says. The Google client ID and secret live in Supabase (Authentication >
  Providers > Google). Put the same two in Vercel as `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET` and Google sends people straight back to this site,
  so its sign-in screen names the site instead of Supabase's address. Add
  `<site>/api/auth/callback` to the Google client's authorized redirect URIs
  *before* that, or sign-in breaks. Remove the two settings and redeploy to go
  back. Without them, Supabase's URL settings must allow that address.
  `middleware.ts` sends Vercel's other addresses for the live app to the main
  one, since Google only accepts that. Update it there if the address changes.
- **Advantages** are modeled as their own table
  (`survivor_advantages`) rather than a single field on `survivors`,
  specifically so a survivor can hold more than one at a time (e.g. an Idol
  *and* an Extra Vote simultaneously) and so used advantages stay in history
  instead of being overwritten.
- **CSV uploads are destructive by design**, not incremental — see section 2
  above for exactly what each one deletes/deactivates. Both require a
  confirmation checkbox in the UI before running.

## 6. Project structure

```
app/
  page.tsx                Home (this week, standings, winner picks)
  picks/page.tsx           My Picks (draft + survivor reference)
  scores/page.tsx           Scores (stacked bar charts, by player/survivor)
  stats/page.tsx              Stats (lib/gameStats.ts does the sums)
  events/page.tsx            Episode Events (readable by all, logging admin-only)
  scoring/page.tsx             Scoring Guide (public; per-category inline edit + Add/remove advantage for admins)
  admin/page.tsx              Admin: This week / Season Control / Survivors / Games / Players
  login/page.tsx                Google sign-in, or by name until connected
  join/[code]/page.tsx           Game join link
  connect/page.tsx               Personal link landing page
  api/
    seasons/                    Every season, newest first (Season Control's picker)
    seasons/current/              Current season (highest season number)
    episodes/                       List/create episodes (?season_id=, else current season)
    episodes/[id]/                    Lock/unlock, set active episode, delete (reverses triggers)
    survivors/                   List survivors + tribe + advantages (current season)
    tribes/                       List tribes (current season)
    event-types/                   Dynamic scoring reference table
    advantage-types/                 Custom advantage types (name, color, active holder count), beyond the 9 built-ins
    events/                          Get events, undo/clear (reverses trigger_effect first)
    events/bulk/                       Log events for every (survivor x event type) pair at once,
                                          applying any trigger actions
    events/[id]/advantage-transfer/      Completes the "given/used for someone else" trigger
    picks/                             Get/submit picks
    picks/all/                            Every user's picks for an episode, grouped, with survivor
                                             photos — powers My Picks' handicap-only "Other players'
                                             picks" panel and Admin's "Picks by user" (same component)
    picks/budget/                      Compute a user's multiplier budget
    watched/                             Get/move how far a user has watched (lib/watchProgress.ts)
    winner-pick/                        Get/set a user's winner pick (current season)
    winner-pick/all/                      Every user's winner pick for the current season, with
                                             survivor photo — powers Home's spoiler-gated section
    points/                              Per-episode points, by user or survivor
    standings/                            Season-to-date leaderboard (optional ?max_episode_number=
                                             to stop at the last watched episode)
    games/, games/join/, games/leave/        Your games: list, switch, join, leave
    admin/games/                              Create, rename, manage members
    users/                                  Players who still sign in by name
    session/                                 Who's signed in; sign in by name/password; sign out
    auth/google/, auth/callback/              Google sign-in, there and back
    admin/player-links/                       Personal links for connecting Google or setting a password
    player-password/                          Sets a player's own password, using their personal link
    admin/survivors-csv/                     Season Setup CSV upload
    admin/event-types/                        Scoring Guide's "add event type" (upserts on category+subcategory+name)
    admin/event-types/[id]/                      Scoring Guide's inline point-value edit, and remove (soft-delete)
    admin/advantage-types/                      Scoring Guide's Add tab (creates the Obtains/Uses pair)
    admin/advantage-types/[name]/                  Scoring Guide's Remove tab (soft-deletes the pair)
    admin/survivors/[id]/                           Update eliminated status/tribe
    admin/advantages/, admin/advantages/[id]/         Grant/mark-used/remove advantages
    admin/tribes/, admin/tribes/[id]/                   Add/rename/recolor/delete tribes
    admin/tribe-history/[id]/                             Delete a past tribe-history entry
lib/
  supabaseAdmin.ts        Server-only Supabase client (service role key)
  currentSeason.ts          Resolves "current" = highest season number
  seasonRules.ts              Budgets, caps and automatic pick rules, by season
  multiplierBudget.ts         Computes a budget: base + catch-up bonus
  autoPicks.ts                Fills in missed picks when an episode locks
  latePasses.ts               Who can still use a late pass
  games.ts                    Which game a request is about
  watchProgress.ts               How far a user has watched; useWatchProgress.ts is the client hook
  rewindSurvivors.ts             Survivors as they stood after an earlier episode
  csvFilenames.ts                Parses season number out of CSV filenames
  eventTriggers.ts                 Events with a built-in effect + what each does
  triggerEngine.ts                   Applies/reverses a trigger's effect on a survivor
  types.ts                             Shared TypeScript types + game constants
components/
  NavBar.tsx               Season-aware header, admin link for admins
  StackedPointsChart.tsx      Recharts stacked bar chart (Scores page)
  CsvUpload.tsx                  Drag-and-drop CSV upload widget (Season Setup, Scoring Guide)
  SurvivorAvatar.tsx               Photo w/ broken-image fallback (My Picks, Episode Events)
templates/
  survivors_s51.csv        Example roster CSV
sql/
  schema.sql              Run once in Supabase; includes setup examples
```
