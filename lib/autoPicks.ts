import supabaseAdmin from "./supabaseAdmin";
import { computeMultiplierBudget } from "./multiplierBudget";
import { PickAmount, buildAutoPicks, hasNewRules } from "./seasonRules";

interface EarlierPick extends PickAmount {
  user_id: string;
  number: number;
}

// Who is still in going into an episode: never eliminated, or eliminated in
// that episode or later. (An elimination with no episode was set by hand.)
export async function getStillIn(seasonId: string, episodeNumber: number): Promise<Set<string>> {
  const [cast, exits] = await Promise.all([
    supabaseAdmin.from("survivors").select("id").eq("season_id", seasonId).eq("is_host", false),
    supabaseAdmin
      .from("survivor_exits")
      .select("survivor_id, episode_number")
      .eq("season_id", seasonId),
  ]);
  const error = cast.error || exits.error;
  if (error) throw new Error(error.message);
  const out = new Set(
    (exits.data || [])
      .filter((x) => x.episode_number === null || x.episode_number < episodeNumber)
      .map((x) => x.survivor_id as string)
  );
  return new Set((cast.data || []).map((s) => s.id as string).filter((id) => !out.has(id)));
}

// Run when an episode locks. In every game, gives automatic picks to members
// who didn't make any, and carries over last week's winner pick for anyone
// who didn't change it. Only ever fills gaps, so running it twice is safe.
export async function fillMissingPicks(episodeId: string): Promise<void> {
  const { data: episode, error } = await supabaseAdmin
    .from("episodes")
    .select("id, number, season_id, is_finale, seasons!inner(number)")
    .eq("id", episodeId)
    .single();
  if (error) throw new Error(error.message);
  if (!hasNewRules((episode.seasons as unknown as { number: number }).number)) return;

  const [stillIn, hosts, games] = await Promise.all([
    getStillIn(episode.season_id, episode.number),
    supabaseAdmin
      .from("survivors")
      .select("id")
      .eq("season_id", episode.season_id)
      .eq("is_host", true),
    supabaseAdmin
      .from("games")
      .select("id, game_members(user_id, left_at)")
      .eq("season_id", episode.season_id),
  ]);
  if (hosts.error || games.error) throw new Error((hosts.error ?? games.error)!.message);
  const canKeep = new Set([...Array.from(stillIn), ...(hosts.data || []).map((h) => h.id as string)]);

  await Promise.all(
    (games.data || []).map(async (game) => {
      const members = game.game_members.filter((m) => !m.left_at).map((m) => m.user_id as string);
      const [picks, winners] = await Promise.all([
        loadPicks("picks", "user_id, survivor_id, multiplier", game.id, episode),
        loadPicks("weekly_winner_picks", "user_id, survivor_id", game.id, episode),
      ]);

      const autoRows = await Promise.all(
        members.map(async (userId) => {
          const now = picks.current.filter((p) => p.user_id === userId);
          const used = now.reduce((sum, p) => sum + p.multiplier, 0);
          // Marking an episode as the finale after people have picked leaves
          // them over the smaller budget, so those get trimmed here.
          if (now.length > 0 && !episode.is_finale) return null;
          const { budget } = await computeMultiplierBudget(game.id, userId, episode.id);
          if (now.length > 0 && used <= budget) return null;
          const from = now.length > 0 ? now : latest(picks.earlier, userId);
          return {
            userId,
            replace: now.length > 0,
            rows: buildAutoPicks(from, canKeep, Array.from(stillIn), budget).map((p) => ({
              game_id: game.id,
              user_id: userId,
              episode_id: episode.id,
              ...p,
              is_auto: now.length === 0,
            })),
          };
        })
      );
      const changes = autoRows.filter((r): r is NonNullable<typeof r> => r !== null);
      const replaced = changes.filter((c) => c.replace).map((c) => c.userId);
      if (replaced.length > 0) {
        await must(
          supabaseAdmin
            .from("picks")
            .delete()
            .eq("game_id", game.id)
            .eq("episode_id", episode.id)
            .in("user_id", replaced)
        );
      }
      const rows = changes.flatMap((c) => c.rows);
      if (rows.length > 0) await must(supabaseAdmin.from("picks").insert(rows));

      const carried = members
        .filter((userId) => !winners.current.some((p) => p.user_id === userId))
        .flatMap((userId) => latest(winners.earlier, userId).map((p) => ({ userId, ...p })))
        .filter((p) => stillIn.has(p.survivor_id))
        .map((p) => ({
          game_id: game.id,
          user_id: p.userId,
          episode_id: episode.id,
          survivor_id: p.survivor_id,
        }));
      if (carried.length > 0) await must(supabaseAdmin.from("weekly_winner_picks").insert(carried));
    })
  );
}

async function must(query: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await query;
  if (error) throw new Error(error.message);
}

// A game's picks for this episode, and for the two before it. Every lock
// fills the gaps, so last week's are nearly always there.
async function loadPicks(
  table: "picks" | "weekly_winner_picks",
  columns: string,
  gameId: string,
  episode: { number: number }
) {
  const { data, error } = await supabaseAdmin
    .from(table)
    .select(`${columns}, episodes!inner(number)`)
    .eq("game_id", gameId)
    .lte("episodes.number", episode.number)
    .gte("episodes.number", episode.number - 2);
  if (error) throw new Error(error.message);
  const rows = (data as unknown as (PickAmount & { user_id: string; episodes: { number: number } })[]).map(
    ({ episodes, ...p }): EarlierPick => ({ ...p, number: episodes.number })
  );
  return {
    current: rows.filter((p) => p.number === episode.number),
    earlier: rows.filter((p) => p.number < episode.number),
  };
}

// One user's picks from the most recent episode they have any for.
function latest(picks: EarlierPick[], userId: string): PickAmount[] {
  const mine = picks.filter((p) => p.user_id === userId);
  const number = Math.max(...mine.map((p) => p.number));
  return mine
    .filter((p) => p.number === number)
    .map(({ survivor_id, multiplier }) => ({ survivor_id, multiplier }));
}
