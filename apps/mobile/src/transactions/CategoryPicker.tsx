import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Category, Flow } from "@moneymap/client/data/model";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { TextLink } from "../ui/Button";
import { Tile } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { lookOf } from "../ui/hues";
import { Chooser } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { categoryOptions } from "./options";

interface Props {
  book: CategoryBook;
  type: Flow;
  suggested: readonly Category[];
  categoryId: string | null;
  onChange: (categoryId: string | null) => void;
}

export function CategoryPicker({ book, type, suggested, categoryId, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const chosen = book.get(categoryId);
  const shown =
    chosen && !suggested.some(({ id }) => id === categoryId) ? [chosen, ...suggested] : suggested;
  return (
    <View>
      <View style={styles.header}>
        <Txt look="strong" style={styles.label}>
          Category
        </Txt>
        <TextLink label="See all" onPress={() => setIsOpen(true)} />
      </View>
      {shown.length ? (
        <Chips>
          {shown.map((category) => (
            <Suggestion
              key={category.id}
              category={category}
              book={book}
              isOn={category.id === categoryId}
              onPress={() => onChange(category.id === categoryId ? null : category.id)}
            />
          ))}
        </Chips>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose a category"
          style={({ pressed }) => [styles.suggestion, styles.alone, pressed && styles.pressed]}
          onPress={() => setIsOpen(true)}
        >
          <Tile {...lookOf(undefined)} size={28} />
          <Txt look="strong" style={styles.name}>
            Choose a category
          </Txt>
        </Pressable>
      )}
      {isOpen && (
        <Chooser<string | null>
          title="Category"
          options={[
            { key: null, label: "No category" },
            ...categoryOptions(book, type, categoryId),
          ]}
          chosen={categoryId}
          onChoose={onChange}
          onClose={() => setIsOpen(false)}
        />
      )}
    </View>
  );
}

interface SuggestionProps {
  category: Category;
  book: CategoryBook;
  isOn: boolean;
  onPress: () => void;
}

const Suggestion = ({ category, book, isOn, onPress }: SuggestionProps) => (
  <Pressable
    accessibilityRole="checkbox"
    accessibilityState={{ checked: isOn }}
    accessibilityLabel={book.pathOf(category.id)}
    style={({ pressed }) => [
      styles.suggestion,
      isOn && styles.on,
      pressed && !isOn && styles.pressed,
    ]}
    onPress={onPress}
  >
    <Tile {...lookOf(book.categoryOf(category.id))} size={28} />
    <Txt look="strong" style={styles.name}>
      {category.name}
    </Txt>
  </Pressable>
);

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  label: { fontSize: 15 },
  suggestion: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 8,
    paddingRight: 14,
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  alone: { alignSelf: "flex-start", marginTop: 4 },
  on: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  pressed: { backgroundColor: colors.track },
  name: { fontSize: 15 },
});
