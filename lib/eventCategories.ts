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
  { name: "Action", icon: "🤸", color: "#C3D166" },
  { name: "Camp Life", icon: "🏕️", color: "#7DBB6E" },
  { name: "Challenges", icon: "🏆", color: "#5FA3E0" },
  { name: "Jeff", icon: "🎤", color: "#4DB8B0" },
  { name: ADVANTAGES_CATEGORY, icon: "🗝️", color: "#B08BE0" },
  { name: "Game Event", icon: "🎲", color: "#96A2F2" },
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

// Events that share one button on Episode Events: tap the button, then pick
// which. Found by exact name, so a renamed event goes back to having its own
// button until it's updated here. (Advantages work the same way, but from
// their " - Obtains"/" - Uses" names, since admins can add new ones.)
export const EVENT_PICKERS: Record<string, { label: string; events: string[] }[]> = {
  "Said on Camera": [
    {
      label: "Mentions Person",
      events: [
        "Mentions Family or Partner",
        "Mentions Rival or Annoyance with Rival",
        "Mentions Previous Survivor",
      ],
    },
    {
      label: "Mentions Identity/Feeling",
      events: [
        "Mentions Occupation",
        "Mentions Religion & Survivor gods",
        "Mentions Race / Sexual Orientation",
        "Mentions Astrology",
        "Mentions Anxiety",
      ],
    },
    {
      label: "Mentions Game",
      events: ["Mentions Resume or My Game", "Mentions Episode Title", "Mentions Alliance Name"],
    },
    {
      label: "Survivorisms",
      events: [
        "Mentions Target on my back",
        "Mentions Line in the Sand",
        "Mentions Music to my Ears",
      ],
    },
  ],
  Challenges: [
    {
      label: "Wins Challenge",
      events: [
        "Individual Challenge - Win",
        "Team Challenge - Win",
        "Firemaking Challenge - Win",
      ],
    },
  ],
};
