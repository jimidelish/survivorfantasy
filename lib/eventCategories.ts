// How each event category looks, in the order an episode tends to go. The
// category an event belongs to is event_types.category in the database; a
// category that isn't listed here still works, with a plain style, after
// these.
interface CategoryStyle {
  name: string;
  icon: string;
  color: string;
}

export const ADVANTAGES_CATEGORY = "Advantages";

export const EVENT_CATEGORIES: CategoryStyle[] = [
  { name: "Reactions", icon: "😭", color: "#E583A8" },
  { name: "Said on Camera", icon: "💬", color: "#E0B84F" },
  { name: "Camp Life", icon: "🏕️", color: "#7DBB6E" },
  { name: "Challenges", icon: "🏆", color: "#5FA3E0" },
  { name: "Jeff", icon: "🎤", color: "#4DB8B0" },
  { name: ADVANTAGES_CATEGORY, icon: "🗝️", color: "#B08BE0" },
  { name: "Tribal & Endgame", icon: "🔥", color: "#F0814F" },
  { name: "The Edit", icon: "🎬", color: "#B9C4BC" },
];

export function getCategoryStyle(name: string): CategoryStyle {
  return EVENT_CATEGORIES.find((c) => c.name === name) ?? { name, icon: "📋", color: "#C9A24C" };
}

// Groups events by category, in the order above. Keeps each group's order.
export function groupByCategory<T extends { category: string }>(items: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.category);
    if (group) group.push(item);
    else groups.set(item.category, [item]);
  }
  const position = (name: string) => {
    const i = EVENT_CATEGORIES.findIndex((c) => c.name === name);
    return i === -1 ? EVENT_CATEGORIES.length : i;
  };
  return Array.from(groups.entries()).sort(
    ([a], [b]) => position(a) - position(b) || a.localeCompare(b)
  );
}
