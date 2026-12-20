export interface AppUser {
  id: string;
  name: string;
  is_admin: boolean;
}

// A game the signed-in user is playing in. is_handicap = sees everyone's
// picks before making their own, in this game.
export interface GameMembership {
  id: string;
  name: string;
  is_handicap: boolean;
}

export interface AdminGame {
  id: string;
  name: string;
  join_code: string;
  members: { user_id: string; name: string; is_handicap: boolean; left: boolean }[];
}

export interface Season {
  id: string;
  number: number;
  name: string | null;
  winner_picks_locked: boolean;
}

// The 9 advantage types that have existed since day one. Admins can add
// more at runtime via the Scoring Guide's "Add advantage" button (see
// app/api/admin/advantage-types/route.ts) — those aren't listed here, so
// AdvantageType stays a plain string rather than a closed union: a custom
// type is just as valid a value as these 9.
export const ADVANTAGE_TYPES = [
  "Immunity Idol",
  "Extra Vote",
  "Beware Advantage",
  "Advantage Clue",
  "Steal a Vote",
  "Block a Vote",
  "Idol Nullifier",
  "Knowledge is Power",
  "Shot in the Dark",
] as const;
export type AdvantageType = string;

// One distinct color per *known* advantage type, used for the tag pills on
// My Picks and the pill headers on Episode Events/Scoring Guide. Custom
// advantage types (anything not in this map) fall back to a neutral color
// via getAdvantageColor — see its callers rather than indexing this
// directly, so a new type degrades gracefully instead of rendering
// "undefined" as a CSS color.
export const ADVANTAGE_COLORS: Record<string, string> = {
  "Immunity Idol": "#B8860B", // bronze/goldenrod
  "Extra Vote": "#4A90D9", // blue
  "Beware Advantage": "#D64545", // red/crimson
  "Advantage Clue": "#C9C24B", // olive/chartreuse
  "Steal a Vote": "#D6449E", // magenta/pink
  "Block a Vote": "#8E44AD", // purple
  "Idol Nullifier": "#D9822B", // orange/amber
  "Knowledge is Power": "#D9D9D9", // whitish grey
  "Shot in the Dark": "#3FA6A0", // teal
};

const FALLBACK_ADVANTAGE_COLOR = "#8FA294"; // muted sage — same neutral used elsewhere for "no specific color"

export function getAdvantageColor(type: string): string {
  return ADVANTAGE_COLORS[type] ?? FALLBACK_ADVANTAGE_COLOR;
}

export interface SurvivorAdvantage {
  id: string;
  survivor_id: string;
  type: AdvantageType;
  status: "active" | "used";
}

export interface Tribe {
  id: string;
  season_id: string;
  name: string;
  color: string;
}

export interface TribeHistoryEntry {
  id: string;
  tribe_name: string;
  tribe_color: string;
  assigned_at: string;
}

export interface Survivor {
  id: string;
  season_id: string;
  name: string;
  photo_url: string | null;
  current_tribe_id: string | null;
  current_tribe: Tribe | null;
  eliminated: boolean;
  has_vote: boolean;
  is_host: boolean;
  advantages?: SurvivorAdvantage[];
  tribe_history?: TribeHistoryEntry[];
}

export interface Episode {
  id: string;
  season_id: string;
  number: number;
  title: string | null;
  air_date: string | null;
  locked: boolean;
  is_current: boolean;
  is_finale: boolean;
}

// See lib/watchProgress.ts.
export interface WatchProgress {
  watchedThrough: number; // 0 = nothing watched yet
  nextEpisode: number | null; // next aired episode to watch, null if caught up
}

export interface EventType {
  id: string;
  category: string;
  subcategory: string; // "" = none
  name: string;
  point_value: number;
  active: boolean;
}

export interface SurvivorEvent {
  id: string;
  episode_id: string;
  survivor_id: string;
  event_type_id: string;
  point_value: number;
  created_at: string;
  survivors?: { name: string } | null;
  event_types?: { category: string; subcategory: string; name: string } | null;
}

export interface Pick {
  id?: string;
  user_id: string;
  episode_id: string;
  survivor_id: string;
  multiplier: number;
}

export interface LeaderboardRow {
  user_id: string;
  name: string;
  left: boolean; // no longer in the game, but their scores stay
  total_points: number;
  last_points: number; // from max_episode_number itself, 0 without one
}

// Every user starts each episode with this many multiplier points to distribute.
export const BASE_MULTIPLIER_BUDGET = 7;
// Each survivor can receive at most this many multiplier points from one user.
export const MAX_MULTIPLIER_PER_SURVIVOR = 3;
// For every this-many points a user trails the season leader (as of the
// previous episode), they gain +1 to their multiplier budget.
export const BEHIND_LEADER_BONUS_THRESHOLD = 100;

export const LOCAL_STORAGE_KEY = "survivorFantasyUser";

// Who in a game has watched what, for Admin > This week.
export interface GameWatchStatus {
  episodes: number[]; // aired, in order
  members: {
    user_id: string;
    name: string;
    watched_through: number;
    late_pass_episodes: number[]; // automatic picks they could still replace
    other_games: string[];
  }[];
}

// What /stats shows. See lib/gameStats.ts.
export interface GameStats {
  watched_through: number;
  best_pick: {
    player: string;
    survivor: string;
    multiplier: number;
    points: number;
    episode: number;
  } | null;
  best_survivor_episode: { survivor: string; points: number; episode: number } | null;
  players: {
    id: string;
    name: string;
    average: number; // per episode they had picks in
    best_week: { episode: number; points: number } | null;
    weeks_won: number;
    per_point: number; // points earned per multiplier point spent
    favorite: { survivor: string; spent: number } | null;
  }[];
  survivors: {
    id: string;
    name: string;
    photo_url: string | null;
    is_host: boolean;
    picked: number; // times someone picked them
    spent: number; // multiplier points put on them
    earned: number; // points they earned for the players who picked them
    scored: number; // their own points
  }[];
  events: {
    id: string;
    category: string;
    subcategory: string;
    name: string;
    count: number;
    points: number;
  }[];
}
