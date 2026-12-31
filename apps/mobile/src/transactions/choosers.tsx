import { type CategoryBook, listedCategories, listedSubs } from "@moneymap/client/categories/book";
import type { Flow } from "@moneymap/client/data/model";
import { Tile } from "../ui/Card";
import { lookOf } from "../ui/hues";
import { Chooser } from "../ui/Sheet";

interface Props {
  book: CategoryBook;
  // The subcategory, or else the category.
  categoryId: string | null;
  onChange: (categoryId: string | null) => void;
  onClose: () => void;
}

// Another category leaves the subcategory empty.
export function CategoryChooser({
  book,
  type,
  categoryId,
  onChange,
  onClose,
}: Props & { type: Flow }) {
  const chosen = book.categoryOf(categoryId)?.id ?? null;
  return (
    <Chooser<string | null>
      title="Category"
      options={[
        { key: null, label: "No category" },
        ...listedCategories(book, type, categoryId).map((category) => ({
          key: category.id,
          label: category.name,
          image: <Tile {...lookOf(category)} size={32} />,
        })),
      ]}
      chosen={chosen}
      onChoose={(id) => {
        if (id !== chosen) onChange(id);
      }}
      onClose={onClose}
    />
  );
}

export function SubcategoryChooser({ book, categoryId, onChange, onClose }: Props) {
  const category = book.categoryOf(categoryId);
  return (
    category && (
      <Chooser<string | null>
        title="Subcategory"
        options={[
          { key: null, label: "No subcategory" },
          ...listedSubs(book, category, categoryId).map(({ id, name }) => ({
            key: id,
            label: name,
          })),
        ]}
        chosen={book.subOf(categoryId)?.id ?? null}
        onChoose={(id) => onChange(id ?? category.id)}
        onClose={onClose}
      />
    )
  );
}
