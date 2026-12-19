import { Survivor, SurvivorAdvantage } from "./types";
import { TriggerEffect } from "./eventTriggers";

export type LiveSurvivor = Omit<Survivor, "advantages" | "tribe_history"> & {
  advantages: (SurvivorAdvantage & { acquired_at: string; used_at: string | null })[];
  tribe_history: NonNullable<Survivor["tribe_history"]>;
};

export interface HiddenEvent {
  survivor_id: string;
  created_at: string;
  trigger_effect: TriggerEffect | null;
}

// Takes survivors back to how they stood before `hiddenEvents` (every event
// from the episodes a viewer hasn't watched), so their cards don't spoil
// anything. Eliminations and votes are undone from what each event recorded.
// Tribes and advantages go by date, with the first hidden event as the line,
// because admins also change those by hand.
export function rewindSurvivors(survivors: LiveSurvivor[], hiddenEvents: HiddenEvent[]) {
  if (hiddenEvents.length === 0) return survivors;
  const events = [...hiddenEvents].sort((a, b) => time(a.created_at) - time(b.created_at));
  const line = time(events[0].created_at);

  return survivors.map((s) => {
    const effects = events.filter((e) => e.survivor_id === s.id).map((e) => e.trigger_effect);
    const eliminated = s.eliminated && !effects.some((e) => e?.kind === "set_eliminated");
    const voteChange = effects.find((e) => e && "previousHasVote" in e);
    const tribe_history = s.tribe_history.filter((h) => time(h.assigned_at) < line);
    const tribe = eliminated ? undefined : tribe_history[tribe_history.length - 1];

    return {
      ...s,
      eliminated,
      has_vote:
        voteChange && "previousHasVote" in voteChange ? voteChange.previousHasVote : s.has_vote,
      tribe_history,
      current_tribe_id: null,
      current_tribe: tribe
        ? { id: tribe.id, season_id: s.season_id, name: tribe.tribe_name, color: tribe.tribe_color }
        : null,
      advantages: s.advantages
        .filter((a) => time(a.acquired_at) < line)
        .map((a) => ({
          ...a,
          status: a.used_at && time(a.used_at) >= line ? ("active" as const) : a.status,
        })),
    };
  });
}

function time(value: string): number {
  return new Date(value).getTime();
}
