import { makeBook } from "@moneymap/client/categories/book";
import { type CategoryValues, categoryEdits, newCategory } from "@moneymap/client/categories/edits";
import { CATEGORY_ICONS } from "@moneymap/client/categories/icons";
import { MAX_NAME, nameProblem } from "@moneymap/client/categories/names";
import type { Category, Flow } from "@moneymap/client/data/model";
import { type IconName, iconNamed } from "@moneymap/client/look/icons";
import { NEW_ROW } from "@moneymap/client/transactions/rows";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { Card, Tile } from "../ui/Card";
import { Field, InputField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { lookOf } from "../ui/hues";
import { Icon } from "../ui/Icon";
import { Segments } from "../ui/Segments";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";

const TYPES: { key: Flow; label: string }[] = [
  { key: "expense", label: "Expenses" },
  { key: "income", label: "Income" },
];

export function CategoryForm() {
  const { id, ...params } = useLocalSearchParams<{ id: string; type?: Flow; parentId?: string }>();
  const canEdit = useHasEditAccess();
  const item = useHouseholdState((s) => s.records.category.get(id));
  const parent = useHouseholdState((s) =>
    s.records.category.get(item?.parentId ?? params.parentId ?? ""),
  );
  const isGone = id === NEW_ROW ? params.parentId !== undefined && !parent : !item;
  if (!canEdit || isGone) {
    return <CantEdit what="category" id={id} needs="Someone has removed this category." />;
  }
  return <Form item={item} parent={parent} type={params.type ?? "expense"} />;
}

interface Props {
  // Left out for a new one.
  item: Category | undefined;
  // For a subcategory.
  parent: Category | undefined;
  type: Flow;
}

function Form({ item, parent, type }: Props) {
  const router = useRouter();
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records.category);
  // As it was when the form opened, because someone else can change it meanwhile.
  const [opened] = useState(item);
  const [values, setValues] = useState<CategoryValues>({
    name: opened?.name ?? "",
    type: opened?.type ?? parent?.type ?? type,
    icon: opened?.icon ?? (parent ? "" : "tag"),
  });
  const [error, setError] = useState<string>();
  const change = (patch: Partial<CategoryValues>) => {
    setValues((now) => ({ ...now, ...patch }));
    setError(undefined);
  };
  const close = () => router.back();
  const what = parent ? "subcategory" : "category";

  function submit() {
    const book = makeBook(records, "default");
    const named = { ...values, name: values.name.trim() };
    const problem = nameProblem(book, {
      ...named,
      parentId: parent?.id ?? null,
      ...(opened && { id: opened.id }),
    });
    setError(problem);
    if (problem) return false;
    close();
    const edits = opened
      ? categoryEdits(opened, named)
      : [newCategory(book, named, parent?.id ?? null)];
    void saveEdits(client, edits).then((isSaved) => {
      if (isSaved && edits.length) toast(`${opened ? "Saved" : "Added"} ${named.name}`);
    });
    return true;
  }

  return (
    <FormPage
      title={opened ? (parent ? "Rename subcategory" : "Edit category") : `Add ${what}`}
      submitLabel={opened ? "Save" : `Add ${what}`}
      onSubmit={submit}
      onClose={close}
    >
      {!opened && !parent && (
        <Segments options={TYPES} value={values.type} onChange={(type) => change({ type })} />
      )}
      <InputField
        label={parent ? `Name, in ${parent.name}` : "Name"}
        autoFocus={!opened}
        autoComplete="off"
        maxLength={MAX_NAME}
        error={error}
        value={values.name}
        onChange={(name) => change({ name })}
      />
      {!parent && (
        <Field label="Icon">
          <Icons
            type={values.type}
            chosen={iconNamed(values.icon)}
            onChoose={(icon) => change({ icon })}
          />
        </Field>
      )}
    </FormPage>
  );
}

interface IconsProps {
  type: Flow;
  chosen: IconName;
  onChoose: (icon: IconName) => void;
}

const Icons = ({ type, chosen, onChoose }: IconsProps) => (
  <Card style={styles.icons}>
    <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Icon">
      {CATEGORY_ICONS.map(([icon, label]) => {
        const isOn = icon === chosen;
        return (
          <Pressable
            key={icon}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: isOn }}
            style={styles.cell}
            onPress={() => onChoose(icon)}
          >
            <View style={[styles.icon, isOn && styles.iconOn]}>
              {isOn ? (
                <Tile {...lookOf({ type, icon })} size={44} />
              ) : (
                <Icon name={icon} size={22} color={colors.text2} />
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  </Card>
);

const styles = StyleSheet.create({
  icons: { padding: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 6 },
  cell: { width: "16.66%", alignItems: "center" },
  icon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: 18,
    borderCurve: "continuous",
  },
  iconOn: { borderColor: colors.accent },
});
