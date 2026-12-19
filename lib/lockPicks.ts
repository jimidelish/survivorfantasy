import supabaseAdmin from "./supabaseAdmin";

// Locks picks for an episode. Called by every route that logs an event,
// BEFORE the event is inserted, so there's never a moment when an event is
// visible while picks can still be changed — and if locking fails, nothing
// gets logged. Runs on every log, not just the first, so picks an admin
// unlocked by hand lock again at the next logged event. Undoing or clearing
// events never unlocks: people may already have seen them.
//
// Returns an error message, or null on success.
export async function lockPicksForEpisode(episodeId: string): Promise<string | null> {
  const { error } = await supabaseAdmin
    .from("episodes")
    .update({ locked: true })
    .eq("id", episodeId)
    .eq("locked", false);

  return error ? `Couldn't lock picks, so nothing was logged: ${error.message}` : null;
}
