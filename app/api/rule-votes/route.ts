import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireUser } from "@/lib/session";
import { countUses } from "@/lib/eventUse";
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
      .select("id, category, subcategory, name, point_value, active, split_from, events(count)")
      .in("events.episode_id", (episodes || []).map((e) => e.id))
      .order("category", { ascending: true })
      .order("name", { ascending: true }),
    supabaseAdmin.from("rule_votes").select(`user_id, ${BALLOT_COLUMNS}`),
    supabaseAdmin.from("users").select("id, name").order("name", { ascending: true }),
  ]);

  const error = events.error || ballots.error || users.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const uses = countUses(events.data || []);
  const byUser = new Map((ballots.data || []).map(({ user_id, ...ballot }) => [user_id, ballot]));
  return NextResponse.json({
    events: (events.data || [])
      .filter((ev) => ev.active)
      .map(({ events: _events, active: _active, split_from, ...ev }) => ({
        ...ev,
        used: uses.get(ev.id) ?? 0,
        used_before_split: !!split_from,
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
  const { user, denied } = await requireUser(req);
  if (denied) return denied;
  return loadVote(user.id);
}

export async function POST(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const body = await req.json();
  const parsed = parseBallot(body.ballot);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { error } = await supabaseAdmin
    .from("rule_votes")
    .upsert(
      { user_id: user.id, ...parsed.ballot, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return loadVote(user.id);
}
