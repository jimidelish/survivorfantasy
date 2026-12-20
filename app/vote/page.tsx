"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import CategoryLabel from "@/components/CategoryLabel";
import SubcategoryPill from "@/components/SubcategoryPill";
import { eventLabel, groupByCategory, groupBySubcategory } from "@/lib/eventCategories";
import { AppUser, LOCAL_STORAGE_KEY } from "@/lib/types";
import {
  BALANCE_SECTION_ID,
  Ballot,
  CastBallot,
  MAX_COMMENT_LENGTH,
  MAX_EVENT_POINTS,
  VOTE_SECTIONS,
  VoteEvent,
  VoteQuestion,
  getSuggestion,
  tallyEvent,
  tallyQuestion,
} from "@/lib/ruleVote";

interface VoteData {
  events: VoteEvent[];
  ballot: Ballot | null;
  total_users: number;
  results: CastBallot[] | null;
}

// Point values stay as text while editing, so "-" or an empty box is fine
// mid-keystroke. Blank = no opinion.
type Entries = Record<string, { text: string; group: boolean }>;

const EMPTY_BALLOT: Ballot = {
  balance_skip: false,
  event_votes: {},
  choices: {},
  follow_ups: {},
  comments: {},
};

function isValidPoints(text: string) {
  return /^-?\d+$/.test(text.trim()) && Math.abs(Number(text)) <= MAX_EVENT_POINTS;
}

function toEntries(ballot: Ballot): Entries {
  return Object.fromEntries(
    Object.entries(ballot.event_votes).map(([id, v]) => [
      id,
      { text: String(v.value), group: v.group },
    ])
  );
}

export default function VotePage() {
  const router = useRouter();
  const [user, setUser] = useState<AppUser | null>(null);
  const [data, setData] = useState<VoteData | null>(null);
  const [ballot, setBallot] = useState<Ballot>(EMPTY_BALLOT);
  const [entries, setEntries] = useState<Entries>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    let stored: AppUser | null = null;
    try {
      stored = raw ? JSON.parse(raw) : null;
    } catch {
      // ignore malformed storage — treated as signed out
    }
    if (!stored) {
      router.push("/login");
      return;
    }
    setUser(stored);
    fetch("/api/rule-votes")
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error);
        applyData(body);
      })
      .catch((e) => setLoadError(e.message || "Something went wrong."));
  }, [router]);

  function applyData(next: VoteData) {
    setData(next);
    setBallot(next.ballot ?? EMPTY_BALLOT);
    setEntries(toEntries(next.ballot ?? EMPTY_BALLOT));
    setDirty(false);
  }

  const categories = useMemo(
    () => groupByCategory(data?.events ?? []),
    [data]
  );

  function update(change: (prev: Ballot) => Ballot) {
    setBallot(change);
    setDirty(true);
    setError(null);
  }

  function updateEntries(change: (prev: Entries) => Entries) {
    setEntries(change);
    setDirty(true);
    setError(null);
  }

  function togglePick(questionId: string, optionId: string) {
    update((prev) => {
      const current = prev.choices[questionId] ?? { picks: [], favorite: null };
      const ticked = current.picks.includes(optionId);
      return {
        ...prev,
        choices: {
          ...prev.choices,
          [questionId]: {
            picks: ticked
              ? current.picks.filter((id) => id !== optionId)
              : [...current.picks, optionId],
            favorite: ticked && current.favorite === optionId ? null : current.favorite,
          },
        },
      };
    });
  }

  // Starring an option also ticks it — a favorite you wouldn't be happy with
  // makes no sense.
  function toggleFavorite(questionId: string, optionId: string) {
    update((prev) => {
      const current = prev.choices[questionId] ?? { picks: [], favorite: null };
      return {
        ...prev,
        choices: {
          ...prev.choices,
          [questionId]: {
            picks: current.picks.includes(optionId)
              ? current.picks
              : [...current.picks, optionId],
            favorite: current.favorite === optionId ? null : optionId,
          },
        },
      };
    });
  }

  function agreeWithAll() {
    updateEntries((prev) => {
      const next = { ...prev };
      for (const ev of data?.events ?? []) {
        if (!next[ev.id]?.text.trim()) {
          next[ev.id] = { text: String(getSuggestion(ev)), group: true };
        }
      }
      return next;
    });
  }

  async function save() {
    if (!user || !data) return;
    const filled = Object.entries(entries).filter(([, e]) => e.text.trim() !== "");
    if (!ballot.balance_skip && filled.some(([, e]) => !isValidPoints(e.text))) {
      setError(`Point values must be whole numbers up to ${MAX_EVENT_POINTS}. Fix the boxes outlined in orange.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/rule-votes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ballot: {
            ...ballot,
            event_votes: ballot.balance_skip
              ? {}
              : Object.fromEntries(
                  filled.map(([id, e]) => [id, { value: Number(e.text), group: e.group }])
                ),
          },
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      applyData(body);
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Your votes weren't saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!user) return null;
  if (loadError) return <p className="text-sm text-ember">Couldn&apos;t load the vote: {loadError}</p>;
  if (!data) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Vote on next season&apos;s rules</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Voting as <span className="text-parchment">{user.name}</span>. Skip anything you don&apos;t
        have an opinion on. You can change your votes anytime, and everyone who has voted can see
        who voted for what.
      </p>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        For each question, tick every option you&apos;d be happy with, then star your favorite. The
        most ticks wins, and stars break ties.
      </p>

      {VOTE_SECTIONS.map((section, i) => (
        <section key={section.id}>
          <div className="mt-8 rope-divider" />
          <h2 className="mt-8 font-display text-xl font-semibold text-gold">
            {i + 1}. {section.title}
          </h2>
          <p className="mt-1 text-sm text-muted">{section.intro}</p>
          {section.questions.map((q) => (
            <Question
              key={q.id}
              question={q}
              ballot={ballot}
              onPick={togglePick}
              onFavorite={toggleFavorite}
              onFollowUp={(id, value) =>
                update((prev) => ({ ...prev, follow_ups: { ...prev.follow_ups, [id]: value } }))
              }
            />
          ))}
          <CommentBox sectionId={section.id} title={section.title} ballot={ballot} onChange={update} />
        </section>
      ))}

      <section>
        <div className="mt-8 rope-divider" />
        <h2 className="mt-8 font-display text-xl font-semibold text-gold">
          {VOTE_SECTIONS.length + 1}. Balance changes
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Common events would be worth less and rare ones more. For each event, press the current
          or suggested number to use it, or type your own. You can also agree with all the
          suggestions at once. The middle vote wins.
        </p>
        <button
          type="button"
          aria-pressed={ballot.balance_skip}
          onClick={() => update((prev) => ({ ...prev, balance_skip: !prev.balance_skip }))}
          className={`mt-4 rounded-md border px-4 py-2 text-left text-sm ${
            ballot.balance_skip
              ? "border-gold bg-gold/10 text-gold"
              : "border-surface2 text-parchment hover:border-gold/50"
          }`}
        >
          {ballot.balance_skip ? "✓ " : ""}I don&apos;t care to do this math - whatever group decides
        </button>
        {ballot.balance_skip ? (
          <p className="mt-2 text-xs text-muted">
            No numbers will be counted from you. Click again if you change your mind.
          </p>
        ) : (
          <BalanceEditor
            categories={categories}
            entries={entries}
            onAgree={agreeWithAll}
            onChange={(id, text) =>
              updateEntries((prev) => ({ ...prev, [id]: { text, group: false } }))
            }
          />
        )}
        <CommentBox
          sectionId={BALANCE_SECTION_ID}
          title="Balance changes"
          ballot={ballot}
          onChange={update}
        />
      </section>

      <div className="mt-8 rope-divider" />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save my votes"}
        </button>
        <span role="status" className={`text-sm ${error ? "text-ember" : dirty ? "text-gold" : "text-muted"}`}>
          {error ??
            (dirty ? "Unsaved changes" : data.ballot ? "Votes saved" : "Results appear after you vote.")}
        </span>
      </div>

      {data.results && (
        <Results data={data} results={data.results} categories={categories} isAdmin={user.is_admin} />
      )}
    </div>
  );
}

function Question({
  question,
  ballot,
  onPick,
  onFavorite,
  onFollowUp,
}: {
  question: VoteQuestion;
  ballot: Ballot;
  onPick: (questionId: string, optionId: string) => void;
  onFavorite: (questionId: string, optionId: string) => void;
  onFollowUp: (id: string, value: string) => void;
}) {
  const choice = ballot.choices[question.id];
  return (
    <div className="mt-5">
      {question.label && <h3 className="font-display text-base">{question.label}</h3>}
      <div className="mt-2 space-y-2">
        {question.options.map((o) => {
          const ticked = !!choice?.picks.includes(o.id);
          const favorite = choice?.favorite === o.id;
          return (
            <div key={o.id}>
              <div
                className={`flex items-start gap-3 rounded-md border bg-surface px-4 py-3 ${
                  ticked ? "border-gold/60" : "border-surface2"
                }`}
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={ticked}
                    onChange={() => onPick(question.id, o.id)}
                    className="mt-1 accent-ember"
                  />
                  <span className="min-w-0">
                    {o.label}
                    {o.recommended && (
                      <span className="ml-2 whitespace-nowrap rounded-full border border-gold/60 px-2 py-0.5 text-[11px] text-gold">
                        Recommended
                      </span>
                    )}
                    {o.description && (
                      <span className="mt-0.5 block text-xs text-muted">{o.description}</span>
                    )}
                  </span>
                </label>
                <button
                  type="button"
                  aria-pressed={favorite}
                  aria-label={`Favorite: ${o.label}`}
                  title="Favorite"
                  onClick={() => onFavorite(question.id, o.id)}
                  className={`h-8 w-8 shrink-0 rounded-md border text-base leading-none ${
                    favorite
                      ? "border-gold bg-gold text-jungle"
                      : "border-surface2 text-muted hover:border-gold/50"
                  }`}
                >
                  {favorite ? "★" : "☆"}
                </button>
              </div>
              {ticked &&
                o.followUps?.map((f) => (
                  <fieldset key={f.id} className="ml-4 mt-2 border-l-2 border-gold/60 pl-4 text-sm">
                    <legend className="float-left w-full text-muted">{f.label}</legend>
                    {f.options.map((fo) => (
                      <label key={fo.id} className="clear-left flex cursor-pointer items-center gap-2 py-0.5">
                        <input
                          type="radio"
                          name={f.id}
                          checked={ballot.follow_ups[f.id] === fo.id}
                          onChange={() => onFollowUp(f.id, fo.id)}
                          className="accent-ember"
                        />
                        {fo.label}
                      </label>
                    ))}
                  </fieldset>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CommentBox({
  sectionId,
  title,
  ballot,
  onChange,
}: {
  sectionId: string;
  title: string;
  ballot: Ballot;
  onChange: (change: (prev: Ballot) => Ballot) => void;
}) {
  return (
    <textarea
      aria-label={`Comments on ${title.toLowerCase()}`}
      placeholder={`Comments on ${title.toLowerCase()}`}
      maxLength={MAX_COMMENT_LENGTH}
      rows={2}
      value={ballot.comments[sectionId] ?? ""}
      onChange={(e) => {
        const text = e.target.value;
        onChange((prev) => ({ ...prev, comments: { ...prev.comments, [sectionId]: text } }));
      }}
      className="mt-4 w-full rounded-md border border-surface2 bg-surface px-3 py-2 text-sm placeholder:text-muted"
    />
  );
}

// On phones the event name takes its own line above the numbers — sharing
// one leaves it too narrow to read.
const EDIT_ROW =
  "grid grid-cols-4 items-center gap-x-2 gap-y-1 border-b border-surface2 py-1.5 text-sm sm:grid-cols-[minmax(0,1fr)_4rem_4rem_4rem_4rem]";

// The current or suggested value as a button that fills in the voter's
// number. Pressing it again clears their vote. The suggested one gets an
// arrow when it's higher or lower than now.
function ValueButton({
  event,
  kind,
  entry,
  onChange,
}: {
  event: VoteEvent;
  kind: "current" | "suggested";
  entry: Entries[string] | undefined;
  onChange: (id: string, text: string) => void;
}) {
  const value = kind === "current" ? event.point_value : getSuggestion(event);
  const diff = value - event.point_value;
  const selected = entry?.text.trim() === String(value);
  const direction = diff > 0 ? ", higher than now" : diff < 0 ? ", lower than now" : "";
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Use ${kind} value for ${eventLabel(event)}: ${value}${direction}`}
      onClick={() => onChange(event.id, selected ? "" : String(value))}
      className={`w-full rounded-md border px-1 py-1 text-center text-sm ${
        selected
          ? "border-gold bg-gold/10 text-gold"
          : "border-muted/40 text-parchment hover:border-gold/60"
      }`}
    >
      {value}
      {diff !== 0 && (
        <span aria-hidden className={`ml-1 text-[10px] ${diff > 0 ? "text-green-400" : "text-red-400"}`}>
          {diff > 0 ? "▲" : "▼"}
        </span>
      )}
    </button>
  );
}

function BalanceEditor({
  categories,
  entries,
  onAgree,
  onChange,
}: {
  categories: [string, VoteEvent[]][];
  entries: Entries;
  onAgree: () => void;
  onChange: (id: string, text: string) => void;
}) {
  const filled = categories
    .flatMap(([, events]) => events.map((ev) => entries[ev.id]))
    .filter((e) => e?.text.trim());
  const agreed = filled.filter((e) => e.group).length;
  const typed = filled.length - agreed;
  const status = [typed && `${typed} chosen by you`, agreed && `${agreed} agreed as a group`]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="mt-4 rounded-md bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onAgree}
          className="rounded-md border border-gold/50 px-3 py-1.5 text-xs text-gold hover:bg-gold/10"
        >
          Agree with all
        </button>
        <span className="text-xs text-muted">{status}</span>
      </div>
      <p className="mt-2 text-xs text-muted">
        * Split into two events since last season, so this counts both together.
      </p>
      <div className={`${EDIT_ROW} mt-2 !text-[11px] text-muted`}>
        <span className="hidden sm:block">Event</span>
        <span className="text-center">Used last season</span>
        <span className="text-center">Use current</span>
        <span className="text-center">Use suggested</span>
        <span className="text-center">Yours</span>
      </div>
      {categories.map(([category, events]) => (
        <div key={category}>
          <h3 className="mt-5 font-display text-base">
            <CategoryLabel category={category} />
          </h3>
          {groupBySubcategory(category, events).map(([subcategory, items]) => (
            <div key={subcategory} className="mt-3">
              {subcategory && <SubcategoryPill category={category} name={subcategory} />}
              {items.map((ev) => {
                const entry = entries[ev.id];
                const invalid = !!entry?.text.trim() && !isValidPoints(entry.text);
                return (
                  <div key={ev.id} className={EDIT_ROW}>
                    <span className="col-span-4 break-words sm:col-span-1">{ev.name}</span>
                    <span className="text-center text-muted">
                      {ev.used}
                      {ev.used_before_split && "*"}
                    </span>
                    <ValueButton event={ev} kind="current" entry={entry} onChange={onChange} />
                    <ValueButton event={ev} kind="suggested" entry={entry} onChange={onChange} />
                    <input
                      type="text"
                      aria-label={`Your number for ${eventLabel(ev)}`}
                      aria-invalid={invalid}
                      value={entry?.text ?? ""}
                      onChange={(e) => onChange(ev.id, e.target.value)}
                      className={`w-full rounded-md border bg-jungle px-2 py-1 text-center text-sm ${
                        invalid
                          ? "border-ember"
                          : entry?.group
                          ? "border-dashed border-muted/60 text-muted"
                          : "border-surface2"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// At most one decimal: "2", "2.5", or a dash when nobody voted.
function formatPoints(value: number | null) {
  return value === null ? "–" : String(Math.round(value * 10) / 10);
}

function Results({
  data,
  results,
  categories,
  isAdmin,
}: {
  data: VoteData;
  results: CastBallot[];
  categories: [string, VoteEvent[]][];
  isAdmin: boolean;
}) {
  const skipped = results.filter((r) => r.ballot.balance_skip).map((r) => r.user_name);
  // Admins get two extra columns, so on phones their event names move to
  // their own line, same as the voting rows above.
  const nameCell = isAdmin ? "col-span-4 sm:col-span-1" : "";
  const row = `grid items-center gap-2 text-sm ${
    isAdmin
      ? "grid-cols-4 sm:grid-cols-[minmax(0,1fr)_2.25rem_3rem_3rem_4.5rem]"
      : "grid-cols-[minmax(0,1fr)_2.25rem_3rem]"
  }`;

  return (
    <section>
      <div className="mt-10 rope-divider" />
      <h2 className="mt-8 font-display text-2xl font-semibold">Results so far</h2>
      <p className="mt-1 text-sm text-muted">
        {results.length} of {data.total_users} people have voted: {results.map((r) => r.user_name).join(", ")}
      </p>

      {VOTE_SECTIONS.map((section) => (
        <div key={section.id} className="mt-8">
          <h3 className="font-display text-lg text-gold">{section.title}</h3>
          {section.questions.map((q) => (
            <div key={q.id} className="mt-3">
              {q.label && <p className="text-sm">{q.label}</p>}
              {tallyQuestion(q, results).map(({ option, voters, favorites }) => (
                <div key={option.id} className="mt-3">
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{option.label}</span>
                    <span className="shrink-0 text-muted">
                      {voters.length} {voters.length === 1 ? "tick" : "ticks"}, {favorites} ★
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface2">
                    <div
                      className="h-full bg-ember"
                      style={{ width: `${(voters.length / results.length) * 100}%` }}
                    />
                  </div>
                  {voters.length > 0 && (
                    <p className="mt-1 text-xs text-muted">
                      {voters.map((v) => v.user_name + (v.favorite ? " ★" : "")).join(", ")}
                    </p>
                  )}
                  {voters.length > 0 &&
                    option.followUps?.map((f) => (
                      <p key={f.id} className="mt-1 pl-3 text-xs text-muted">
                        {f.label}{" "}
                        {f.options
                          .map((fo) => {
                            const names = voters
                              .filter((v) => v.follow_ups[f.id] === fo.id)
                              .map((v) => v.user_name);
                            return `${fo.label}: ${names.length ? names.join(", ") : "nobody"}`;
                          })
                          .join(" · ")}
                      </p>
                    ))}
                </div>
              ))}
            </div>
          ))}
          <Comments sectionId={section.id} results={results} />
        </div>
      ))}

      <div className="mt-8">
        <h3 className="font-display text-lg text-gold">Balance changes</h3>
        <p className="mt-1 text-xs text-muted">
          The result is the middle vote. Click an event to see who voted for what.
          {isAdmin &&
            " Only admins see the averages: one with every vote, and one without people who clicked “Agree with all.”"}
        </p>
        {skipped.length > 0 && (
          <p className="mt-2 text-sm text-muted">Whatever the group decides: {skipped.join(", ")}</p>
        )}
        {categories.map(([category, events]) => (
          <details key={category} className="mt-3 rounded-md bg-surface px-4 py-3">
            <summary className="cursor-pointer font-display text-base">
              <CategoryLabel category={category} /> ({events.length})
            </summary>
            <div className={`${row} mt-3 !text-[11px] text-muted`}>
              <span className={isAdmin ? "hidden sm:block" : ""}>Event</span>
              <span className="text-center">Now</span>
              <span className="text-center">Result</span>
              {isAdmin && <span className="text-center">Average</span>}
              {isAdmin && <span className="text-center">Without group votes</span>}
            </div>
            {groupBySubcategory(category, events).map(([subcategory, items]) => (
              <div key={subcategory} className="mt-3">
                {subcategory && <SubcategoryPill category={category} name={subcategory} />}
                {items.map((ev) => {
                  const tally = tallyEvent(ev.id, results);
                  return (
                    <details key={ev.id} className="border-b border-surface2 py-1.5">
                      <summary className={`${row} cursor-pointer`}>
                        <span className={`break-words ${nameCell}`}>{ev.name}</span>
                        <span className="text-center text-muted">{ev.point_value}</span>
                        <span className="text-center text-gold">{formatPoints(tally.result)}</span>
                        {isAdmin && (
                          <span className="text-center">{formatPoints(tally.averageAll)}</span>
                        )}
                        {isAdmin && (
                          <span className="text-center">{formatPoints(tally.averageTyped)}</span>
                        )}
                      </summary>
                      <div className="py-1 text-xs text-muted">
                        {tally.typed.length > 0 && (
                          <p>
                            Chose a number:{" "}
                            {tally.typed.map((v) => `${v.user_name} ${v.value}`).join(", ")}
                          </p>
                        )}
                        {tally.agreed.length > 0 && (
                          <p>
                            Agreed with all suggestions:{" "}
                            {tally.agreed.map((v) => `${v.user_name} ${v.value}`).join(", ")}
                          </p>
                        )}
                        {tally.result === null && <p>No votes yet.</p>}
                      </div>
                    </details>
                  );
                })}
              </div>
            ))}
          </details>
        ))}
        <Comments sectionId={BALANCE_SECTION_ID} results={results} />
      </div>
    </section>
  );
}

function Comments({ sectionId, results }: { sectionId: string; results: CastBallot[] }) {
  const comments = results.filter((r) => r.ballot.comments[sectionId]);
  if (comments.length === 0) return null;
  return (
    <div className="mt-4 space-y-2">
      {comments.map((r) => (
        <p key={r.user_id} className="whitespace-pre-wrap break-words rounded-md bg-surface px-3 py-2 text-sm">
          <span className="text-gold">{r.user_name}:</span> {r.ballot.comments[sectionId]}
        </p>
      ))}
    </div>
  );
}
