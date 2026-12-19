import supabaseAdmin from "./supabaseAdmin";
import { fillMissingPicks } from "./autoPicks";

// Locks picks for an episode, and fills in automatic picks for anyone who
// missed the deadline. Called by the admin Lock button and by every route
// that logs an event, BEFORE the event is inserted, so there's never a
// moment when an event is visible while picks can still be changed — and if
// locking fails, nothing gets logged. Runs on every log, not just the first,
// so picks an admin unlocked by hand lock again at the next logged event.
// Undoing or clearing events never unlocks: people may already have seen them.
//
// Returns an error message, or null on success.
export async function lockPicksForEpisode(episodeId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from("episodes")
    .update({ locked: true })
    .eq("id", episodeId)
    .eq("locked", false)
    .select("id");
  if (error) return `Couldn't lock picks, so nothing was saved: ${error.message}`;
  if (data.length === 0) return null; // already locked

  try {
    await fillMissingPicks(episodeId);
    return null;
  } catch (e) {
    // Unlock again, so the next try fills them in.
    await supabaseAdmin.from("episodes").update({ locked: false }).eq("id", episodeId);
    return `Couldn't make automatic picks, so nothing was saved: ${(e as Error).message}`;
  }
}
