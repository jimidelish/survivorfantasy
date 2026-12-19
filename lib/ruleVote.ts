// Definitions and pure helpers for the rules vote (/vote): what's being
// asked, the suggested point values, ballot validation, and the math behind
// the results. Shared by the page and POST /api/rule-votes so the server
// only ever stores answers to questions that actually exist.
//
// Option ids are what's saved in rule_votes — labels can be reworded freely,
// but changing an id orphans votes already cast for it.

export interface FollowUp {
  id: string;
  label: string;
  options: { id: string; label: string }[];
}

export interface VoteOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
  followUps?: FollowUp[]; // only asked (and only kept) while this option is ticked
}

export interface VoteQuestion {
  id: string;
  label: string | null;
  options: VoteOption[];
}

export interface VoteSection {
  id: string;
  title: string;
  intro: string;
  questions: VoteQuestion[];
}

export const VOTE_SECTIONS: VoteSection[] = [
  {
    id: "winner_picks",
    title: "Winner picks",
    intro: "How should picking the season's winner be scored?",
    questions: [
      {
        id: "winner_system",
        label: null,
        options: [
          {
            id: "as_is",
            label: "Keep it as is",
            description: "One pick, worth +1x their points all season.",
            followUps: [
              {
                id: "winner_catchup",
                label: "Should winner picks affect catch-up points?",
                options: [
                  { id: "yes", label: "Yes, as now" },
                  { id: "no", label: "No, leave them out" },
                ],
              },
            ],
          },
          {
            id: "flat_top",
            label: "Flat points for top finishers only",
            description:
              "200 for the winner, 100 for other finalists, 50 for 4th to 6th place. Everyone else earns nothing.",
          },
          {
            id: "flat_all",
            label: "Flat points where every pick scores something",
            description:
              "200 for the winner, 100 for other finalists. Everyone else earns 5 points for each place they climb: 5 for first out, 10 for second out, up to 90 for 4th place with 21 survivors.",
          },
          {
            id: "weekly",
            label: "Weekly winner pick",
            description:
              "Pick who you think will win each week. Earlier correct picks are worth more, added up at the end.",
            recommended: true,
            followUps: [
              {
                id: "weekly_points",
                label: "How many points per survivor left?",
                options: [
                  { id: "2", label: "2 points (recommended)" },
                  { id: "1", label: "1 point" },
                ],
              },
              {
                id: "weekly_visibility",
                label: "When are picks shown?",
                options: [
                  { id: "hidden", label: "Hidden until the end (recommended)" },
                  { id: "visible", label: "Visible each week" },
                ],
              },
            ],
          },
          { id: "none", label: "No winner picks" },
        ],
      },
    ],
  },
  {
    id: "budget",
    title: "Budget and catch-up",
    intro:
      "Late episodes count for much more, because the same multiplier points are spread over fewer survivors.",
    questions: [
      {
        id: "budget",
        label: "How many multiplier points should everyone get?",
        options: [
          { id: "7", label: "7 all season, as now" },
          { id: "7_4", label: "7, then 4 in the finale" },
          {
            id: "7_5_4",
            label: "7, then 5 at 7 survivors left, then 4 in the finale",
            recommended: true,
          },
        ],
      },
      {
        id: "catchup",
        label: "How should catch-up work?",
        options: [
          { id: "uncapped", label: "+1 per 100 points behind, no cap, as now" },
          {
            id: "cap_2_1",
            label: "Same, but capped at +2 from 7 survivors left, then +1 in the finale",
            recommended: true,
          },
          {
            id: "cap_2_2",
            label: "Same, but capped at +2 from 7 survivors left, including the finale",
          },
          { id: "none", label: "No catch-up points" },
        ],
      },
    ],
  },
  {
    id: "late_picks",
    title: "Late picks",
    intro: "What should happen when someone doesn't pick in time?",
    questions: [
      {
        id: "late_rule",
        label: "What happens if you miss the deadline?",
        options: [
          { id: "no_penalty", label: "No penalty", description: "An admin lets you pick late." },
          {
            id: "passes",
            label: "Two late passes per season, then automatic picks",
            recommended: true,
          },
          { id: "auto", label: "Automatic picks every time" },
          { id: "zero", label: "No picks, no points that week" },
        ],
      },
      {
        id: "auto_picks",
        label: "If we use automatic picks, how should they work?",
        options: [
          {
            id: "random",
            label: "Random picks",
            description: "Your whole budget goes on random survivors still in the game.",
          },
          {
            id: "previous",
            label: "Previous picks, plus random",
            description:
              "Last week's picks repeat. Points on anyone voted out go to random survivors.",
            recommended: true,
          },
        ],
      },
      {
        id: "deadline",
        label: "When is the deadline?",
        options: [
          { id: "first_event", label: "When the first event is logged", recommended: true },
          { id: "air_time", label: "When the episode airs" },
        ],
      },
    ],
  },
];

export const BALANCE_SECTION_ID = "balance";
const SECTION_IDS = [...VOTE_SECTIONS.map((s) => s.id), BALANCE_SECTION_ID];
const QUESTIONS = VOTE_SECTIONS.flatMap((s) => s.questions);

// category -> event name -> [value when suggested, suggested value], based on
// how often each event was logged in Season 51. Anything not listed is
// recommended to stay the same. The original value is kept so an event stays
// in its group even after an admin changes its points on the Scoring Guide.
const SUGGESTED_CHANGES: Record<string, Record<string, [number, number]>> = {
  Advantages: {
    "Extra Vote - Obtains": [10, 8],
    "Finds Advantage Clue": [5, 8],
    "Helps to Obtain Advantage": [5, 8],
    "Hidden Immunity Idol - Uses": [10, 15],
    "Safety Without Choice - Uses": [10, 15],
    "Tethered Idol - Uses": [10, 15],
    "Block a Vote - Uses": [10, 15],
    "Idol Nullifier - Uses": [10, 15],
    "Knowledge is Power - Uses": [10, 15],
    "Steal a Vote - Uses": [10, 15],
    "Beware Advantage - Finds": [2, 5],
    "Beware Advantage - Accepts": [3, 5],
    "Beware Advantage - Completes": [1, 10],
  },
  Challenges: { "Team Challenge - Win": [5, 3] },
  "Game Event": { "Eliminated - Voted Out": [15, 10], "Loses their vote": [3, 5] },
  Jeff: {
    "Is Impressed": [5, 3],
    "Touches their Shoulders": [5, 3],
    'Jeffism - "All the Fixins"': [3, 5],
    'Jeffism - "That\'s How You Do It"': [3, 5],
    'Jeffism - "This is why you never give up on survivor"': [3, 6],
    'Jeffism - "Otherwise Known as the Losers"': [3, 7],
  },
  "Physical Action": {
    Cries: [4, 2],
    "Rolls Eyes": [3, 2],
    "Trips or Falls": [5, 8],
    "Pukes/Diarrhea": [5, 10],
    "Leads Yoga or Activity": [5, 8],
  },
  Vocal: {
    "Mentions Family or Partner": [4, 2],
    "Mentions Resume or My Game": [3, 2],
    "Mentions Alliance Name": [3, 2],
    "!!Swears!!": [2, 1],
    "Mentions Occupation": [3, 2],
    "Mentions Episode Title": [15, 8],
    "Reads Tree Mail": [5, 3],
    "Mentions Line in the Sand": [4, 6],
    "Mentions Race / Sexual Orientation": [3, 5],
    "Mentions Anxiety": [4, 6],
    "Mentions Rival or Annoyance with Rival": [3, 6],
    "Mentions Astrology": [5, 8],
    "Mentions Target on my back": [4, 7],
  },
};

export type BalanceGroup = "decrease" | "increase" | "same";

export const BALANCE_GROUPS: { id: BalanceGroup; title: string }[] = [
  { id: "decrease", title: "Recommended decreases" },
  { id: "increase", title: "Recommended increases" },
  { id: "same", title: "Recommended to stay the same" },
];

export interface VoteEvent {
  id: string;
  category: string;
  name: string;
  point_value: number;
  used: number;
}

export function getSuggestion(ev: Pick<VoteEvent, "category" | "name" | "point_value">): {
  group: BalanceGroup;
  value: number;
} {
  const change = SUGGESTED_CHANGES[ev.category]?.[ev.name];
  if (!change) return { group: "same", value: ev.point_value };
  return { group: change[1] < change[0] ? "decrease" : "increase", value: change[1] };
}

// ------------------------------------------------------------ ballots

export interface EventVote {
  value: number;
  group: boolean; // true = came from "Agree with all", not typed by hand
}

export interface Ballot {
  balance_skip: boolean; // "whatever the group decides" — no event_votes
  event_votes: Record<string, EventVote>;
  choices: Record<string, { picks: string[]; favorite: string | null }>;
  follow_ups: Record<string, string>;
  comments: Record<string, string>;
}

export interface CastBallot {
  user_id: string;
  user_name: string;
  ballot: Ballot;
}

export const MAX_COMMENT_LENGTH = 2000;
export const MAX_EVENT_POINTS = 999;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

// Turns untrusted input into a clean Ballot, or an error message. Unknown
// questions/options are dropped; a bad point value is an error, since
// silently dropping it would lose someone's vote.
export function parseBallot(input: unknown): { ballot: Ballot } | { error: string } {
  const raw = asRecord(input);
  const ballot: Ballot = {
    balance_skip: raw.balance_skip === true,
    event_votes: {},
    choices: {},
    follow_ups: {},
    comments: {},
  };

  if (!ballot.balance_skip) {
    const votes = Object.entries(asRecord(raw.event_votes));
    if (votes.length > 500) return { error: "Too many event votes." };
    for (const [id, v] of votes) {
      const { value, group } = asRecord(v);
      if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Unknown event in balance changes." };
      if (!Number.isInteger(value) || Math.abs(value as number) > MAX_EVENT_POINTS) {
        return { error: `Point values must be whole numbers up to ${MAX_EVENT_POINTS}.` };
      }
      ballot.event_votes[id] = { value: value as number, group: group === true };
    }
  }

  const choices = asRecord(raw.choices);
  const followUps = asRecord(raw.follow_ups);
  for (const q of QUESTIONS) {
    const choice = asRecord(choices[q.id]);
    const sent = Array.isArray(choice.picks) ? choice.picks : [];
    const picked = q.options.filter((o) => sent.includes(o.id));
    if (picked.length === 0) continue;
    const favorite = picked.find((o) => o.id === choice.favorite)?.id ?? null;
    ballot.choices[q.id] = { picks: picked.map((o) => o.id), favorite };
    for (const f of picked.flatMap((o) => o.followUps ?? [])) {
      const answer = f.options.find((o) => o.id === followUps[f.id]);
      if (answer) ballot.follow_ups[f.id] = answer.id;
    }
  }

  const comments = asRecord(raw.comments);
  for (const id of SECTION_IDS) {
    const text = typeof comments[id] === "string" ? (comments[id] as string).trim() : "";
    if (text.length > MAX_COMMENT_LENGTH) {
      return { error: `Comments can be up to ${MAX_COMMENT_LENGTH} characters.` };
    }
    if (text) ballot.comments[id] = text;
  }

  const empty =
    !ballot.balance_skip &&
    [ballot.event_votes, ballot.choices, ballot.comments].every((o) => Object.keys(o).length === 0);
  return empty ? { error: "Vote on at least one thing first." } : { ballot };
}

// ------------------------------------------------------------ results

export function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// The official balance result: the middle vote, so one extreme number can't
// drag it. An even number of votes averages the two in the middle.
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function tallyEvent(eventId: string, ballots: CastBallot[]) {
  const votes = ballots.flatMap((b) => {
    const v = b.ballot.event_votes[eventId];
    return v ? [{ user_name: b.user_name, ...v }] : [];
  });
  const typed = votes.filter((v) => !v.group);
  return {
    typed,
    agreed: votes.filter((v) => v.group),
    result: median(votes.map((v) => v.value)),
    averageAll: average(votes.map((v) => v.value)),
    averageTyped: average(typed.map((v) => v.value)),
  };
}

// Most ticks first, favorites breaking ties.
export function tallyQuestion(question: VoteQuestion, ballots: CastBallot[]) {
  return question.options
    .map((option) => {
      const voters = ballots
        .filter((b) => b.ballot.choices[question.id]?.picks.includes(option.id))
        .map((b) => ({
          user_name: b.user_name,
          favorite: b.ballot.choices[question.id].favorite === option.id,
          follow_ups: b.ballot.follow_ups,
        }));
      return { option, voters, favorites: voters.filter((v) => v.favorite).length };
    })
    .sort((a, b) => b.voters.length - a.voters.length || b.favorites - a.favorites);
}
