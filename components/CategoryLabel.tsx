import { getCategoryStyle } from "@/lib/eventCategories";

// An event category's icon and name, in its color.
export default function CategoryLabel({ category }: { category: string }) {
  const { icon, color } = getCategoryStyle(category);
  return (
    <span style={{ color }}>
      <span aria-hidden="true" className="mr-1.5 font-body">
        {icon}
      </span>
      {category}
    </span>
  );
}
