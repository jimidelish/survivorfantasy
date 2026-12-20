// How events are sorted and named on screen. Which category and subcategory
// an event is in comes from event_types in the database; this file only sets
// the order, icons and colors. Ones that aren't listed here still work, after
// these.
interface CategoryStyle {
  name: string;
  icon: string;
  color: string;
  subcategories: string[];
}

export const ADVANTAGES_CATEGORY = "Advantages";
// An event in one of these grants or uses up the advantage it's named after
// (see lib/eventTriggers.ts).
export const OBTAINS = "Obtains";
export const USES = "Uses";

export const EVENT_CATEGORIES: CategoryStyle[] = [
  {
    name: "Actions & Reactions",
    icon: "😭",
    color: "#E583A8",
    subcategories: ["Basic Actions", "Camp Life", "Reactions"],
  },
  {
    name: "Said on Camera",
    icon: "💬",
    color: "#E0B84F",
    subcategories: ["Mentions Game", "Mentions Identity", "Mentions Person", "Survivorism"],
  },
  { name: "Challenges", icon: "🏆", color: "#5FA3E0", subcategories: ["Wins Challenge"] },
  { name: "Jeff", icon: "🎤", color: "#4DB8B0", subcategories: ["Vocal", "Action", "Jeffism"] },
  {
    name: ADVANTAGES_CATEGORY,
    icon: "🗝️",
    color: "#B08BE0",
    subcategories: [OBTAINS, USES, "Played", "Beware Advantage"],
  },
  {
    name: "Game Event",
    icon: "🔥",
    color: "#F0814F",
    subcategories: ["Gameplay", "Tribal", "Eliminated", "Finale"],
  },
  { name: "Camera & Editing", icon: "🎬", color: "#B9C4BC", subcategories: ["Camera", "Edit"] },
];

export function getCategoryStyle(name: string): CategoryStyle {
  return (
    EVENT_CATEGORIES.find((c) => c.name === name) ?? {
      name,
      icon: "📋",
      color: "#C9A24C",
      subcategories: [],
    }
  );
}

function groupInOrder<T>(items: T[], keyOf: (item: T) => string, order: string[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  const position = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return Array.from(groups.entries()).sort(
    ([a], [b]) => position(a) - position(b) || a.localeCompare(b)
  );
}

// Keeps the order items came in within each category.
export function groupByCategory<T extends { category: string }>(items: T[]): [string, T[]][] {
  return groupInOrder(items, (i) => i.category, EVENT_CATEGORIES.map((c) => c.name));
}

// One category's events by subcategory, A-Z in each. Events without one come
// first, under "".
export function groupBySubcategory<T extends { subcategory: string; name: string }>(
  category: string,
  items: T[]
): [string, T[]][] {
  return groupInOrder([...items].sort(byName), (i) => i.subcategory, [
    "",
    ...getCategoryStyle(category).subcategories,
  ]);
}

// A-Z, ignoring quotes and brackets, so "Dig deep" sorts under D.
function byName(a: { name: string }, b: { name: string }): number {
  const key = (name: string) => name.replace(/[^a-z0-9 ]/gi, "").trim();
  return key(a.name).localeCompare(key(b.name));
}

// Subcategories whose events make sense without it. Everywhere else a name
// like "Team" or "Extra Vote" needs it: "Wins Challenge: Team".
const CLEAR_ALONE = new Set([
  "",
  "Basic Actions",
  "Camp Life",
  "Reactions",
  "Survivorism",
  "Vocal",
  "Action",
  "Gameplay",
  "Tribal",
  "Camera",
  "Edit",
]);

// An event's name for anywhere its subcategory isn't already shown above it.
export function eventLabel(event: { subcategory: string; name: string }): string {
  return CLEAR_ALONE.has(event.subcategory) ? event.name : `${event.subcategory}: ${event.name}`;
}
