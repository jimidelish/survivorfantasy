import { AdvantageType } from "./types";
import { ADVANTAGES_CATEGORY, OBTAINS, USES } from "./eventCategories";

// What a trigger event automatically does to the survivor(s) it's logged
// against. Hardcoded here rather than parsed from the uploaded CSV — free
// text describing an action can't safely become executable behavior, so a
// new trigger type requires a code change, not just a spreadsheet edit.
export type TriggerAction =
  | { kind: "add_advantage"; advantageType: AdvantageType }
  | { kind: "use_advantage"; advantageType: AdvantageType }
  | { kind: "beware_accept" }
  | { kind: "beware_complete" }
  | { kind: "set_eliminated" }
  | { kind: "lose_vote" }
  | { kind: "advantage_transfer" };

// What actually got changed by one applied TriggerAction, stored on the
// events row (`events.trigger_effect`) so Undo / Clear all events can
// reverse exactly this, not just "whatever the current state is."
export type TriggerEffect =
  | { kind: "add_advantage"; advantageId: string }
  | { kind: "use_advantage"; advantageId: string }
  | { kind: "beware_accept"; advantageId: string; previousHasVote: boolean }
  | { kind: "beware_complete"; advantageId: string | null; previousHasVote: boolean }
  | { kind: "set_eliminated"; previousEliminated: boolean; previousTribeId: string | null }
  | { kind: "lose_vote"; previousHasVote: boolean }
  | {
      kind: "advantage_transfer";
      sourceAdvantageId: string;
      createdAdvantageId: string | null;
      createdEventId: string | null;
    };

// How an event type is identified: names like "Extra Vote" or "Medical" only
// mean something together with their subcategory.
interface EventKey {
  category: string;
  subcategory: string;
  name: string;
}

const key = (e: { subcategory: string; name: string }) => `${e.subcategory}::${e.name}`;

// The subcategory of the events that put someone out of the game.
export const ELIMINATED = "Eliminated";

// Event types with a built-in effect, by subcategory and name. The trigger
// engine looks them up by that exact match, so the Scoring Guide blocks
// renaming or removing them (point_value is still freely editable). On top of
// these, everything under Advantages > Obtains and Advantages > Uses has an
// effect too, see getTriggerAction.
const EVENT_TRIGGERS: { subcategory: string; name: string; action: TriggerAction }[] = [
  { subcategory: "Played", name: "For Someone Else", action: { kind: "advantage_transfer" } },
  { subcategory: "Beware Advantage", name: "Accepts", action: { kind: "beware_accept" } },
  { subcategory: "Beware Advantage", name: "Completes", action: { kind: "beware_complete" } },
  {
    subcategory: "",
    name: "Finds Clue",
    action: { kind: "add_advantage", advantageType: "Advantage Clue" },
  },
  { subcategory: ELIMINATED, name: "Medical", action: { kind: "set_eliminated" } },
  { subcategory: ELIMINATED, name: "Quits", action: { kind: "set_eliminated" } },
  { subcategory: ELIMINATED, name: "Voted Out", action: { kind: "set_eliminated" } },
  { subcategory: "Gameplay", name: "Loses their Vote", action: { kind: "lose_vote" } },
];

// Together with ELIMINATED, these are the record of which episode someone went
// out in (see app/api/points/route.ts).
export const ELIMINATION_EVENT_NAMES = EVENT_TRIGGERS.filter(
  (t) => t.action.kind === "set_eliminated"
).map((t) => t.name);

const triggerLookup = new Map(EVENT_TRIGGERS.map((t) => [key(t), t.action]));

// Obtains/Uses events are named after their advantage type, except the idol.
const IDOL_EVENT_NAME = "Hidden Immunity Idol";
const IDOL_TYPE = "Immunity Idol";

// Obtains and Uses work for any advantage name, which is what lets admins add
// new ones from the Scoring Guide. That's safe because it can only ever add
// or use up an advantage, never do anything else an admin typed.
export function getTriggerAction(event: EventKey): TriggerAction | null {
  const listed = triggerLookup.get(key(event));
  if (listed) return listed;

  if (event.category === ADVANTAGES_CATEGORY) {
    const advantageType = event.name === IDOL_EVENT_NAME ? IDOL_TYPE : event.name;
    if (event.subcategory === OBTAINS) return { kind: "add_advantage", advantageType };
    if (event.subcategory === USES) return { kind: "use_advantage", advantageType };
  }
  return null;
}

// Logging this decides the season: the weekly_winner_points view in
// sql/schema.sql looks it up by this exact subcategory and name.
export function isWinnerEvent(event: { subcategory: string; name: string }): boolean {
  return event.subcategory === "Finale" && event.name === "Wins";
}

// Events the app depends on by name, so they can't be renamed or removed.
export function isProtectedEvent(event: EventKey): boolean {
  return getTriggerAction(event) !== null || isWinnerEvent(event);
}

// The event recording that someone got this advantage, also logged for the
// person an advantage is given to. Some types (Beware Advantage, Shot in the
// Dark) have no such event, so the caller checks that it exists.
export function getObtainEventFor(advantageType: string): EventKey {
  if (advantageType === "Advantage Clue") {
    return { category: ADVANTAGES_CATEGORY, subcategory: "", name: "Finds Clue" };
  }
  return {
    category: ADVANTAGES_CATEGORY,
    subcategory: OBTAINS,
    name: advantageType === IDOL_TYPE ? IDOL_EVENT_NAME : advantageType,
  };
}
