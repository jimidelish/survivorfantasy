import { getCategoryStyle } from "@/lib/eventCategories";

// A subcategory's heading, in its category's color.
export default function SubcategoryPill({ category, name }: { category: string; name: string }) {
  return (
    <span
      className="inline-block rounded-full px-3 py-1 text-xs font-semibold text-jungle"
      style={{ backgroundColor: getCategoryStyle(category).color }}
    >
      {name}
    </span>
  );
}
