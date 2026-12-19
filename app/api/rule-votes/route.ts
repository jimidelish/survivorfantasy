import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { VOTE_SEASON_NUMBER, parseBallot } from "@/lib/ruleVote";

// The rules vote (/vote). One ballot per user, changeable anytime — there's
// no closing date. See lib/ruleVote.ts for the questions and validation.
export const dynamic = "force-dynamic";

const BALLOT_COLUMNS = "balance_skip, event_votes, choices, follow_ups, comments";

// Everything the page needs. `results` (every ballot, with names) is null
// until this user has voted, so early votes can't sway anyone — enforced
// here rather than just hidden on the page.
async function loadVote(userId: string) {
  // "Used last season" must stay last season's count once a new one starts.
  const { data: episodes, error: episodesError } = await supabaseAdmin
    .from("episodes")
    .select("id, seasons!inner(number)")
    .eq("seasons.number", VOTE_SEASON_NUMBER);
  if (episodesError) return NextResponse.json({ error: episodesError.message }, { status: 500 });

  const [events, ballots, users] = await Promise.all([
    supabaseAdmin
      .from("event_types")
      .select("id, category, name, point_value, events(count)")
      .eq("active", true)
      .in("events.episode_id", (episodes || []).map((e) => e.id))
      .order("category", { ascending: true })
      .order("name", { ascending: true }),
    supabaseAdmin.from("rule_votes").select(`user_id, ${BALLOT_COLUMNS}`),
    supabaseAdmin.from("users").select("id, name").order("name", { ascending: true }),
  ]);

  const error = events.error || ballots.error || users.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const byUser = new Map((ballots.data || []).map(({ user_id, ...ballot }) => [user_id, ballot]));
  return NextResponse.json({
    events: (events.data || []).map(({ events: counts, ...ev }) => ({
      ...ev,
      used: (counts as unknown as { count: number }[])[0]?.count ?? 0,
    })),
    ballot: byUser.get(userId) ?? null,
    total_users: (users.data || []).length,
    results: byUser.has(userId)
      ? (users.data || [])
          .filter((u) => byUser.has(u.id))
          .map((u) => ({ user_id: u.id, user_name: u.name, ballot: byUser.get(u.id) }))
      : null,
  });
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user_id");
  if (!userId) {
    return NextResponse.json({ error: "user_id query param is required." }, { status: 400 });
  }
  return loadVote(userId);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const userId = body.user_id as string;
  if (!userId) return NextResponse.json({ error: "user_id is required." }, { status: 400 });

  const parsed = parseBallot(body.ballot);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { error } = await supabaseAdmin
    .from("rule_votes")
    .upsert(
      { user_id: userId, ...parsed.ballot, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return loadVote(userId);
}
