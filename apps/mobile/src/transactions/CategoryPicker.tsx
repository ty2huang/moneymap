import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Category, Flow } from "@moneymap/client/data/model";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { TextLink } from "../ui/Button";
import { Tile } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { lookOf } from "../ui/hues";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { CategoryChooser, SubcategoryChooser } from "./choosers";

interface Props {
  book: CategoryBook;
  type: Flow;
  // Whole categories.
  suggested: readonly Category[];
  // The chosen category's, in the order to show them.
  subs: readonly Category[];
  categoryId: string | null;
  onChange: (categoryId: string | null) => void;
}

export function CategoryPicker(props: Props) {
  const { book, type, suggested, subs, categoryId, onChange } = props;
  const [choosing, setChoosing] = useState<"category" | "subcategory" | null>(null);
  const category = book.categoryOf(categoryId);
  const shown = category && !suggested.includes(category) ? [category, ...suggested] : suggested;
  // One picked from all of them could be past the edge of the screen. One that's tapped stays where it is.
  const [front, setFront] = useState({ id: categoryId, picks: 0 });
  const orderedSubs = [
    ...subs.filter(({ id }) => id === front.id),
    ...subs.filter(({ id }) => id !== front.id),
  ];
  // Someone else can delete the category meanwhile.
  if (choosing === "subcategory" && !category) setChoosing(null);
  const chooser = { book, categoryId, onChange, onClose: () => setChoosing(null) };
  return (
    <View style={styles.parts}>
      <View>
        <Header
          label="Category"
          all="See all categories"
          onSeeAll={() => setChoosing("category")}
        />
        {shown.length ? (
          <Chips>
            {shown.map((x) => (
              <Suggestion
                key={x.id}
                role="radio"
                name={x.name}
                image={<Tile {...lookOf(x)} size={28} />}
                isOn={x === category}
                onPress={() => {
                  // That would lose the subcategory too.
                  if (x !== category) onChange(x.id);
                }}
              />
            ))}
          </Chips>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose a category"
            style={({ pressed }) => [styles.suggestion, styles.alone, pressed && styles.pressed]}
            onPress={() => setChoosing("category")}
          >
            <Tile {...lookOf(undefined)} size={28} />
            <Txt look="strong" style={styles.name}>
              Choose a category
            </Txt>
          </Pressable>
        )}
      </View>
      {category && subs.length > 0 && (
        <View>
          <Header
            label="Subcategory"
            all="See all subcategories"
            onSeeAll={() => setChoosing("subcategory")}
          />
          {/* Another key scrolls back to the first one. */}
          <Chips key={`${category.id} ${front.picks}`}>
            {orderedSubs.map(({ id, name }) => (
              <Suggestion
                key={id}
                role="checkbox"
                name={name}
                spoken={book.pathOf(id)}
                isOn={id === categoryId}
                onPress={() => onChange(id === categoryId ? category.id : id)}
              />
            ))}
          </Chips>
        </View>
      )}
      {choosing === "category" && <CategoryChooser type={type} {...chooser} />}
      {choosing === "subcategory" && (
        <SubcategoryChooser
          {...chooser}
          onChange={(id) => {
            setFront({ id, picks: front.picks + 1 });
            onChange(id);
          }}
        />
      )}
    </View>
  );
}

interface HeaderProps {
  label: string;
  all: string;
  onSeeAll: () => void;
}

const Header = ({ label, all, onSeeAll }: HeaderProps) => (
  <View style={styles.header}>
    <Txt look="strong" style={styles.label}>
      {label}
    </Txt>
    <TextLink label="See all" spoken={all} onPress={onSeeAll} />
  </View>
);

interface SuggestionProps {
  // A checkbox can be tapped again to choose nothing.
  role: "radio" | "checkbox";
  name: string;
  spoken?: string;
  image?: ReactNode;
  isOn: boolean;
  onPress: () => void;
}

const Suggestion = ({ role, name, spoken = name, image, isOn, onPress }: SuggestionProps) => (
  <Pressable
    accessibilityRole={role}
    accessibilityState={{ checked: isOn }}
    accessibilityLabel={spoken}
    style={({ pressed }) => [
      styles.suggestion,
      !image && styles.plain,
      isOn && styles.on,
      pressed && !isOn && styles.pressed,
    ]}
    onPress={onPress}
  >
    {image}
    <Txt look="strong" style={styles.name}>
      {name}
    </Txt>
  </Pressable>
);

const styles = StyleSheet.create({
  parts: { gap: 10 },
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
  plain: { minHeight: 44, paddingLeft: 14 },
  alone: { alignSelf: "flex-start", marginTop: 4 },
  on: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  pressed: { backgroundColor: colors.track },
  name: { fontSize: 15 },
});
