"use client";

import { useEffect, useMemo, useState } from "react";
import { AppUser, EventType, LOCAL_STORAGE_KEY } from "@/lib/types";
import { isProtectedEvent } from "@/lib/eventTriggers";
import {
  ADVANTAGES_CATEGORY,
  eventLabel,
  groupByCategory,
  groupBySubcategory,
} from "@/lib/eventCategories";
import CategoryLabel from "@/components/CategoryLabel";
import SubcategoryPill from "@/components/SubcategoryPill";

interface NewTypeDraft {
  tempId: string;
  subcategory: string;
  name: string;
  pointValue: string;
}

type NewTypeInput = Omit<NewTypeDraft, "tempId">;
const EMPTY_INPUT: NewTypeInput = { subcategory: "", name: "", pointValue: "" };

export default function ScoringPage() {
  const [user, setUser] = useState<AppUser | null>(null);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // All of these are staged — nothing actually hits the API until Save
  // changes is clicked, consistent across point-value edits, renames,
  // adds, and removals.
  const [pendingEdits, setPendingEdits] = useState<Record<string, number>>({});
  const [pendingNames, setPendingNames] = useState<Record<string, string>>({});
  const [pendingNewTypes, setPendingNewTypes] = useState<Record<string, NewTypeDraft[]>>({});
  const [pendingRemovals, setPendingRemovals] = useState<Set<string>>(new Set());

  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [newTypeInput, setNewTypeInput] = useState<Record<string, NewTypeInput>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const [addAdvantageOpen, setAddAdvantageOpen] = useState(false);

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      try {
        setUser(JSON.parse(raw));
      } catch {
        // ignore malformed storage
      }
    }
  }, []);

  function refresh() {
    fetch("/api/event-types")
      .then((r) => r.json())
      .then(setEventTypes)
      .finally(() => setLoading(false));
  }

  useEffect(refresh, []);

  const grouped = useMemo(() => groupByCategory(eventTypes), [eventTypes]);

  function setPendingValue(id: string, value: number | undefined) {
    setPendingEdits((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  }

  function setPendingName(id: string, value: string | undefined) {
    setPendingNames((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  }

  async function saveChanges() {
    setSaving(true);
    const patchIds = new Set([...Object.keys(pendingEdits), ...Object.keys(pendingNames)]);
    const patches = Array.from(patchIds).map((id) => {
      const body: { point_value?: number; name?: string } = {};
      if (pendingEdits[id] !== undefined) body.point_value = pendingEdits[id];
      if (pendingNames[id] !== undefined) body.name = pendingNames[id];
      return fetch(`/api/admin/event-types/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    });
    const creates = Object.entries(pendingNewTypes).flatMap(([category, drafts]) =>
      drafts.map((d) =>
        fetch("/api/admin/event-types", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category,
            subcategory: d.subcategory,
            name: d.name,
            point_value: Number(d.pointValue),
          }),
        })
      )
    );
    const deletes = Array.from(pendingRemovals).map((id) =>
      fetch(`/api/admin/event-types/${id}`, { method: "DELETE" })
    );
    await Promise.all([...patches, ...creates, ...deletes]);
    setPendingEdits({});
    setPendingNames({});
    setPendingNewTypes({});
    setPendingRemovals(new Set());
    setSaving(false);
    refresh();
  }

  // Only one category editable at a time — opening a new one closes
  // (and discards unsaved drafts for) whichever was open, same as
  // explicitly clicking "Done" on it.
  function toggleEdit(category: string, types: EventType[]) {
    setEditingCategory((prev) => {
      if (prev === category) {
        discardPendingFor(category, types);
        return null;
      }
      if (prev) {
        const prevTypes = grouped.find(([c]) => c === prev)?.[1] ?? [];
        discardPendingFor(prev, prevTypes);
      }
      return category;
    });
  }

  function discardPendingFor(category: string, types: EventType[]) {
    setPendingEdits((pe) => {
      const copy = { ...pe };
      for (const t of types) delete copy[t.id];
      return copy;
    });
    setPendingNames((pn) => {
      const copy = { ...pn };
      for (const t of types) delete copy[t.id];
      return copy;
    });
    setPendingNewTypes((prev) => {
      const copy = { ...prev };
      delete copy[category];
      return copy;
    });
    setPendingRemovals((prev) => {
      const next = new Set(prev);
      for (const t of types) next.delete(t.id);
      return next;
    });
  }

  function updateNewTypeInput(category: string, field: keyof NewTypeInput, value: string) {
    setNewTypeInput((prev) => {
      const current = prev[category] ?? EMPTY_INPUT;
      return { ...prev, [category]: { ...current, [field]: value } };
    });
  }

  // Stages a new row locally — nothing is sent to the server until Save
  // changes, same as a point-value edit.
  function stageNewType(category: string) {
    const input = newTypeInput[category];
    const name = input?.name.trim();
    const pointValue = Number(input?.pointValue);
    if (!name) {
      setActionError("Enter a name for the new event type.");
      return;
    }
    if (!input?.pointValue || !Number.isFinite(pointValue)) {
      setActionError("Enter a numeric point value.");
      return;
    }
    setActionError(null);
    setPendingNewTypes((prev) => ({
      ...prev,
      [category]: [
        ...(prev[category] ?? []),
        {
          tempId: crypto.randomUUID(),
          subcategory: input.subcategory.trim(),
          name,
          pointValue: input.pointValue,
        },
      ],
    }));
    // Keeps the subcategory, since adding several to one is common.
    setNewTypeInput((prev) => ({
      ...prev,
      [category]: { ...EMPTY_INPUT, subcategory: input.subcategory },
    }));
  }

  function unstageNewType(category: string, tempId: string) {
    setPendingNewTypes((prev) => ({
      ...prev,
      [category]: (prev[category] ?? []).filter((d) => d.tempId !== tempId),
    }));
  }

  function toggleRemoval(id: string) {
    setPendingRemovals((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (loading) return <p className="text-sm text-muted">Loading scoring guide…</p>;

  // Only the open category can have entries across these (toggleEdit
  // discards any other category's drafts), so this alone is enough to
  // block switching or closing out of unsaved changes anywhere on the page.
  const hasUnsavedChanges =
    Object.keys(pendingEdits).length > 0 ||
    Object.keys(pendingNames).length > 0 ||
    Object.values(pendingNewTypes).some((list) => list.length > 0) ||
    pendingRemovals.size > 0;

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Scoring Guide</h1>
      <p className="mt-2 text-sm text-muted">
        How survivors earn (or lose) points during an episode.
        {user?.is_admin &&
          " Click Edit on a category to change its point values or names, or add/remove event types."}
      </p>

      {actionError && <p className="mt-4 text-sm text-rust">{actionError}</p>}

      <div className="mt-8 space-y-8">
        {grouped.map(([category, types]) => {
          const newDrafts = pendingNewTypes[category] ?? [];
          const categoryHasChanges =
            types.some(
              (t) =>
                pendingEdits[t.id] !== undefined ||
                pendingNames[t.id] !== undefined ||
                pendingRemovals.has(t.id)
            ) || newDrafts.length > 0;
          const editing = editingCategory === category;
          const input = newTypeInput[category];
          return (
            <div key={category}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-semibold">
                  <CategoryLabel category={category} />
                </h2>
                <div className="flex items-center gap-2">
                  {category === ADVANTAGES_CATEGORY && user?.is_admin && (
                    <button
                      type="button"
                      onClick={() => setAddAdvantageOpen(true)}
                      disabled={hasUnsavedChanges}
                      title={
                        hasUnsavedChanges
                          ? "Save or discard your unsaved changes first"
                          : undefined
                      }
                      className="rounded-full border border-surface2 px-3 py-1 text-xs text-muted hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Add/remove advantage
                    </button>
                  )}
                  {user?.is_admin && (
                    <button
                      type="button"
                      onClick={() => toggleEdit(category, types)}
                      disabled={hasUnsavedChanges}
                      title={
                        hasUnsavedChanges
                          ? "Save or discard your unsaved changes first"
                          : undefined
                      }
                      className={`rounded-full border px-3 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40 ${
                        editing
                          ? "border-gold bg-gold/10 text-gold"
                          : "border-surface2 text-muted hover:border-gold/50"
                      }`}
                    >
                      {editing ? "Done" : "Edit"}
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-3 rope-divider" />
              {groupBySubcategory(category, types).map(([sub, items]) => (
                <div key={sub} className="mt-4">
                  {sub && <SubcategoryPill category={category} name={sub} />}
                  <div className={`grid gap-2 sm:grid-cols-2 lg:grid-cols-3 ${sub ? "mt-2" : ""}`}>
                    {items.map((t) => (
                      <ScoringRow
                        key={t.id}
                        eventType={t}
                        editable={editing}
                        pendingValue={pendingEdits[t.id]}
                        onChange={setPendingValue}
                        pendingName={pendingNames[t.id]}
                        onChangeName={setPendingName}
                        onToggleRemove={editing ? () => toggleRemoval(t.id) : undefined}
                        pendingRemoval={pendingRemovals.has(t.id)}
                        isProtected={isProtectedEvent(t)}
                      />
                    ))}
                  </div>
                </div>
              ))}
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {newDrafts.map((d) => (
                  <div
                    key={d.tempId}
                    className="flex items-center justify-between gap-3 rounded-md border border-gold/50 bg-surface px-4 py-3"
                  >
                    <span className="text-sm text-parchment">
                      {eventLabel(d)} <span className="ml-1 text-[10px] text-gold">new</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-display text-sm text-gold">{d.pointValue}</span>
                      <button
                        type="button"
                        onClick={() => unstageNewType(category, d.tempId)}
                        title={`Remove staged ${d.name}`}
                        className="h-6 w-6 shrink-0 rounded-full border border-surface2 text-xs text-rust hover:border-rust"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {editing && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-surface2 px-4 py-3">
                  <input
                    placeholder="Subcategory (optional)"
                    aria-label="Subcategory (optional)"
                    list="scoring-subcategories"
                    value={input?.subcategory ?? ""}
                    onChange={(e) => updateNewTypeInput(category, "subcategory", e.target.value)}
                    className="w-56 rounded-md border border-surface2 bg-surface2 px-3 py-1.5 text-sm"
                  />
                  <datalist id="scoring-subcategories">
                    {groupBySubcategory(category, types)
                      .filter(([sub]) => sub)
                      .map(([sub]) => (
                        <option key={sub} value={sub} />
                      ))}
                  </datalist>
                  <input
                    placeholder="New event name"
                    value={input?.name ?? ""}
                    onChange={(e) => updateNewTypeInput(category, "name", e.target.value)}
                    className="min-w-[10rem] flex-1 rounded-md border border-surface2 bg-surface2 px-3 py-1.5 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="Points"
                    value={input?.pointValue ?? ""}
                    onChange={(e) => updateNewTypeInput(category, "pointValue", e.target.value)}
                    className="w-20 rounded-md border border-surface2 bg-surface2 px-2 py-1.5 text-right text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => stageNewType(category)}
                    className="rounded-md bg-ember px-3 py-1.5 text-xs font-medium text-jungle hover:opacity-90"
                  >
                    Add event type
                  </button>
                </div>
              )}

              {editing && categoryHasChanges && (
                <div className="mt-3 flex items-center gap-3">
                  <span className="text-xs text-gold">{saving ? "Saving…" : "Unsaved changes"}</span>
                  <button
                    type="button"
                    onClick={saveChanges}
                    disabled={saving}
                    className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
                  >
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {addAdvantageOpen && (
        <AdvantageTypeModal
          onClose={() => setAddAdvantageOpen(false)}
          onChanged={() => {
            setAddAdvantageOpen(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ScoringRow({
  eventType,
  editable,
  pendingValue,
  onChange,
  pendingName,
  onChangeName,
  onToggleRemove,
  pendingRemoval,
  isProtected,
}: {
  eventType: EventType;
  editable: boolean;
  pendingValue: number | undefined;
  onChange: (id: string, value: number | undefined) => void;
  pendingName: string | undefined;
  onChangeName: (id: string, value: string | undefined) => void;
  onToggleRemove?: () => void;
  pendingRemoval?: boolean;
  isProtected?: boolean;
}) {
  const [text, setText] = useState(String(pendingValue ?? eventType.point_value));
  const [nameText, setNameText] = useState(pendingName ?? eventType.name);

  useEffect(() => {
    setText(String(pendingValue ?? eventType.point_value));
  }, [eventType.point_value, pendingValue]);

  useEffect(() => {
    setNameText(pendingName ?? eventType.name);
  }, [eventType.name, pendingName]);

  function handleChange(v: string) {
    setText(v);
    const n = Number(v);
    if (v.trim() !== "" && !Number.isNaN(n) && n !== eventType.point_value) {
      onChange(eventType.id, n);
    } else {
      onChange(eventType.id, undefined);
    }
  }

  function handleNameChange(v: string) {
    setNameText(v);
    const trimmed = v.trim();
    if (trimmed !== "" && trimmed !== eventType.name) {
      onChangeName(eventType.id, trimmed);
    } else {
      onChangeName(eventType.id, undefined);
    }
  }

  const dirty = pendingValue !== undefined || pendingName !== undefined;
  const positive = eventType.point_value > 0;
  const negative = eventType.point_value < 0;

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 ${
        pendingRemoval
          ? "border-rust/50 bg-surface opacity-60"
          : dirty
          ? "border-gold/50 bg-surface"
          : "border-surface2 bg-surface"
      }`}
    >
      {editable && !isProtected && !pendingRemoval ? (
        <input
          type="text"
          value={nameText}
          onChange={(e) => handleNameChange(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-surface2 bg-surface2 px-2 py-1 text-sm"
        />
      ) : (
        <span
          className={`truncate text-sm text-parchment ${pendingRemoval ? "line-through" : ""}`}
          title={isProtected && editable ? "Required by built-in game logic — can't be renamed" : undefined}
        >
          {eventType.name}
        </span>
      )}
      <div className="flex shrink-0 items-center gap-2">
        {pendingRemoval ? (
          <span className="text-xs text-rust">Removing</span>
        ) : editable ? (
          <input
            type="number"
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            className="w-16 shrink-0 rounded-md border border-surface2 bg-surface2 px-2 py-1 text-right text-sm"
          />
        ) : (
          <span
            className={`shrink-0 font-display text-sm ${
              positive ? "text-gold" : negative ? "text-rust" : "text-muted"
            }`}
          >
            {eventType.point_value > 0 ? "+" : ""}
            {eventType.point_value}
          </span>
        )}
        {editable && onToggleRemove && !isProtected && (
          <button
            type="button"
            onClick={onToggleRemove}
            title={pendingRemoval ? `Undo removing ${eventType.name}` : `Remove ${eventType.name}`}
            className={`h-6 w-6 shrink-0 rounded-full border text-xs ${
              pendingRemoval
                ? "border-gold/50 text-gold hover:border-gold"
                : "border-surface2 text-rust hover:border-rust"
            }`}
          >
            {pendingRemoval ? "↺" : "×"}
          </button>
        )}
        {editable && isProtected && (
          <span
            title="Required by built-in game logic — can't be removed"
            className="h-6 w-6 shrink-0 rounded-full border border-surface2 text-center text-xs leading-6 text-muted/50"
          >
            ×
          </span>
        )}
      </div>
    </div>
  );
}

interface CustomAdvantageType {
  name: string;
  color: string;
  activeHolders: number;
}

function AdvantageTypeModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<"add" | "remove">("add");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-jungle/80 px-4">
      <div className="w-full max-w-md rounded-md border border-surface2 bg-surface px-5 py-5">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`flex-1 rounded-md border px-3 py-2 text-sm ${
              tab === "add"
                ? "border-gold/50 bg-surface2 text-parchment"
                : "border-surface2 text-muted"
            }`}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setTab("remove")}
            className={`flex-1 rounded-md border px-3 py-2 text-sm ${
              tab === "remove"
                ? "border-gold/50 bg-surface2 text-parchment"
                : "border-surface2 text-muted"
            }`}
          >
            Remove
          </button>
        </div>

        {tab === "add" ? (
          <AddAdvantageTab onClose={onClose} onAdded={onChanged} />
        ) : (
          <RemoveAdvantageTab onClose={onClose} onRemoved={onChanged} />
        )}
      </div>
    </div>
  );
}

function AddAdvantageTab({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#8FA294");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    const res = await fetch("/api/admin/advantage-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), color }),
    });
    const data = await res.json();
    setSubmitting(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    onAdded();
  }

  return (
    <>
      <p className="mt-4 text-sm text-muted">
        This creates a brand-new advantage type and adds matching episode event categories. When
        logged, these categories will automatically add or remove the advantage.
      </p>
      <p className="mt-2 text-xs text-muted">
        Both event types start at 10 points; adjust them afterward via this category&apos;s Edit
        button.
      </p>

      <label className="mt-4 block text-xs text-muted">Advantage name</label>
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Safety Without Power"
        className="mt-1 w-full rounded-md border border-surface2 bg-surface2 px-3 py-2 text-sm"
      />

      <label className="mt-4 block text-xs text-muted">Color</label>
      <div className="mt-1 flex items-center gap-2">
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="h-9 w-12 cursor-pointer rounded-md border border-surface2 bg-surface2"
        />
        <span
          className="rounded-full border px-3 py-1 text-xs font-semibold text-jungle"
          style={{ backgroundColor: color, borderColor: color }}
        >
          {name.trim() || "Preview"}
        </span>
      </div>

      {error && <p className="mt-3 text-sm text-rust">{error}</p>}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="rounded-md border border-surface2 px-4 py-2 text-sm text-muted hover:border-gold/50 disabled:opacity-40"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={submitting || !name.trim()}
          className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
        >
          {submitting ? "Adding…" : "Add advantage"}
        </button>
      </div>
    </>
  );
}

function RemoveAdvantageTab({ onClose, onRemoved }: { onClose: () => void; onRemoved: () => void }) {
  const [types, setTypes] = useState<CustomAdvantageType[] | null>(null);
  const [selected, setSelected] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/advantage-types")
      .then((r) => r.json())
      .then((data: CustomAdvantageType[]) => {
        setTypes(data);
        setSelected(data[0]?.name ?? "");
      });
  }, []);

  const selectedType = types?.find((t) => t.name === selected);

  async function submit() {
    if (!selected) return;
    const holders = selectedType?.activeHolders ?? 0;
    const confirmed = window.confirm(
      `Remove "${selected}"? This retires it and its Obtains and Uses events from ` +
        `future logging. Past events that already used it keep their recorded points.` +
        (holders > 0
          ? ` ${holders} survivor${holders > 1 ? "s" : ""} currently hold${
              holders > 1 ? "" : "s"
            } this advantage — removing it won't take it away from them.`
          : "")
    );
    if (!confirmed) return;

    setSubmitting(true);
    setError(null);
    const res = await fetch(`/api/admin/advantage-types/${encodeURIComponent(selected)}`, {
      method: "DELETE",
    });
    setSubmitting(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Something went wrong.");
      return;
    }
    onRemoved();
  }

  return (
    <>
      <p className="mt-4 text-sm text-muted">
        This will remove an advantage entirely, including its episode event categories. ONLY use
        if this advantage has been retired from the game.
      </p>

      {types === null ? (
        <p className="mt-4 text-sm text-muted">Loading advantage types…</p>
      ) : types.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          No custom advantage types to remove — the 9 built-in ones can&apos;t be removed here.
        </p>
      ) : (
        <>
          <label className="mt-4 block text-xs text-muted">Which advantage?</label>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="mt-1 w-full rounded-md border border-surface2 bg-surface2 px-3 py-2 text-sm"
          >
            {types.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>

          {selectedType && selectedType.activeHolders > 0 && (
            <p className="mt-3 text-sm text-gold">
              ⚠ {selectedType.activeHolders} survivor{selectedType.activeHolders > 1 ? "s" : ""}{" "}
              currently hold{selectedType.activeHolders > 1 ? "" : "s"} this advantage. Removing
              it won&apos;t take it away from them — it just retires it from future event logging.
            </p>
          )}
        </>
      )}

      {error && <p className="mt-3 text-sm text-rust">{error}</p>}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="rounded-md border border-surface2 px-4 py-2 text-sm text-muted hover:border-gold/50 disabled:opacity-40"
        >
          Cancel
        </button>
        {types && types.length > 0 && (
          <button
            type="button"
            onClick={submit}
            disabled={submitting || !selected}
            className="rounded-md border border-rust/50 px-4 py-2 text-sm font-medium text-rust hover:bg-rust/10 disabled:opacity-40"
          >
            {submitting ? "Removing…" : "Remove advantage"}
          </button>
        )}
      </div>
    </>
  );
}
