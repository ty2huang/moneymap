import {
  type CategoryBook,
  hasCustomOrder,
  makeBook,
  sortInUse,
} from "@moneymap/client/categories/book";
import { countIn, customOrderEdits, sortEdit } from "@moneymap/client/categories/edits";
import { type Move, orderEdits, siblingsOf } from "@moneymap/client/categories/order";
import type { Category, CategorySort, Edit, Flow } from "@moneymap/client/data/model";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { HistorySheet } from "../history/History";
import { saveEdits, useCanEdit, useHousehold, useHouseholdState } from "../household/household";
import { useShownAs } from "../household/page";
import { IconButton, TextLink } from "../ui/Button";
import { BESIDE_IMAGE, Card, Rows, Tile } from "../ui/Card";
import { confirmEdit } from "../ui/confirm";
import { Fab } from "../ui/Fab";
import { lookOf } from "../ui/hues";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { Chevron, Row } from "../ui/Row";
import { Segments } from "../ui/Segments";
import { type Action, Actions, Chooser } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";

const TYPES: { key: Flow; label: string }[] = [
  { key: "expense", label: "Expenses" },
  { key: "income", label: "Income" },
];
const SORTS: { key: CategorySort; label: string }[] = [
  { key: "default", label: "Default order" },
  { key: "name", label: "A to Z" },
  { key: "custom", label: "Your household’s order" },
];

type Open = { what: "sort" } | { what: "menu" | "history"; id: string };

export function CategoriesPage() {
  useShownAs("categories");
  const router = useRouter();
  const { client, me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const isLive = useHouseholdState((s) => s.status === "live");
  const canEdit = useCanEdit();
  const [type, setType] = useState<Flow>("expense");
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const [isShowingHidden, setIsShowingHidden] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  if (!isLive && open?.what === "sort") setOpen(null);
  const close = () => setOpen(null);

  const sort = sortInUse(records, me.userId);
  const book = makeBook(records.category, sort);
  const all = siblingsOf(book, { type, parentId: null });
  const hiddenCount = all.flatMap((x) => [x, ...book.subsOf(x)]).filter((x) => x.hidden).length;
  const shown = (list: Category[]) => list.filter((x) => isShowingHidden || !x.hidden);
  const chosen = open && "id" in open ? book.get(open.id) : undefined;

  function toggle(id: string) {
    const next = new Set(openIds);
    if (!next.delete(id)) next.add(id);
    setOpenIds(next);
  }
  const save = async (edits: Edit[], message: string) => {
    if (await saveEdits(client, edits, { allOrNothing: true })) toast(message);
  };
  const add = (params: { type: Flow; parentId?: string }) =>
    router.navigate({ pathname: "/category-form/[id]", params: { id: "new", ...params } });

  function move(item: Category, to: Move["to"]) {
    const edits = () => customOrderEdits(book, records, me.userId, { id: item.id, to });
    const go = () => void save(edits(), `Moved ${item.name}`);
    if (!hasCustomOrder(records.category) || !orderEdits(book, records.category).length)
      return go();
    confirmEdit(client, {
      title: "Replace your household’s order?",
      text: `Moving ${item.name} here makes the order you see now the one for everyone in your household. The current one will be lost.`,
      action: "Replace",
      isDanger: true,
      onConfirm: go,
    });
  }

  function actionsFor(item: Category): Action[] {
    const history: Action = {
      label: "Change history",
      icon: "history",
      onPress: () => setOpen({ what: "history", id: item.id }),
    };
    // Subcategories of a hidden category can't be changed until it's shown again.
    if (!canEdit || book.get(item.parentId)?.hidden) return [history];
    // Moves step over what isn't on screen.
    const siblings = shown(siblingsOf(book, item));
    const index = siblings.findIndex(({ id }) => id === item.id);
    const [before, after] = [siblings[index - 1], siblings[index + 1]];
    const hide = () =>
      void save(
        [{ op: "update", kind: "category", id: item.id, patch: { hidden: !item.hidden } }],
        item.hidden ? `${item.name} is visible again` : `Hid ${item.name}`,
      );
    const moves: Action[] = [
      ...(before
        ? [
            {
              label: "Move up",
              icon: "arrowUp" as const,
              onPress: () => move(item, { before: before.id }),
            },
          ]
        : []),
      ...(after
        ? [
            {
              label: "Move down",
              icon: "arrowDown" as const,
              onPress: () => move(item, { after: after.id }),
            },
          ]
        : []),
    ];
    const hiding: Action = {
      label: item.hidden ? "Unhide" : "Hide",
      icon: item.hidden ? "eye" : "eyeOff",
      onPress: hide,
    };
    if (item.builtin) return [...moves, hiding, history];
    return [
      {
        label: item.parentId ? "Rename" : "Edit",
        icon: "pencil",
        onPress: () =>
          router.navigate({ pathname: "/category-form/[id]", params: { id: item.id } }),
      },
      ...moves,
      hiding,
      history,
      {
        label: "Remove",
        icon: "trash",
        isDanger: true,
        onPress: () =>
          confirmEdit(client, {
            title: `Remove ${item.name}?`,
            text: removalText(item, book, countIn(item, book, records)),
            action: "Remove",
            isDanger: true,
            onConfirm: () =>
              void save([{ op: "delete", kind: "category", id: item.id }], `Removed ${item.name}`),
          }),
      },
    ];
  }

  const rows = shown(all);
  return (
    <Page
      title="Categories"
      onBack={() => router.back()}
      action={
        <IconButton
          icon="selector"
          isDisabled={!isLive}
          label="Sort categories"
          onPress={() => setOpen({ what: "sort" })}
        />
      }
      fab={canEdit && <Fab label="Add category" onPress={() => add({ type })} />}
    >
      <Segments options={TYPES} value={type} onChange={setType} />
      {rows.length > 0 ? (
        <Rows>
          {rows.map((category) => {
            const subs = shown(book.subsOf(category));
            const isOpen = openIds.has(category.id);
            return (
              <View key={category.id}>
                <Row
                  image={<Tile {...lookOf(category)} />}
                  title={category.name}
                  text={isOpen ? undefined : aboutSubs(category, subs.length)}
                  isFaded={category.hidden}
                  isExpanded={isOpen}
                  after={<Chevron isDown={isOpen} />}
                  onPress={() => toggle(category.id)}
                />
                {isOpen && (
                  <View style={styles.subs}>
                    <View style={styles.pills}>
                      {subs.map((sub) => (
                        <Sub
                          key={sub.id}
                          sub={sub}
                          isHidden={sub.hidden || category.hidden}
                          onPress={() => setOpen({ what: "menu", id: sub.id })}
                        />
                      ))}
                    </View>
                    <View style={styles.links}>
                      {canEdit && !category.hidden && (
                        <TextLink
                          label="Add subcategory"
                          onPress={() => add({ type, parentId: category.id })}
                        />
                      )}
                      <TextLink
                        label="More…"
                        onPress={() => setOpen({ what: "menu", id: category.id })}
                      />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </Rows>
      ) : (
        <Card isPadded>
          <Txt look="label">All of these are hidden.</Txt>
        </Card>
      )}
      {hiddenCount > 0 && (
        <View style={styles.hidden}>
          <TextLink
            label={isShowingHidden ? "Don’t show hidden" : `Show hidden (${hiddenCount})`}
            onPress={() => setIsShowingHidden((now) => !now)}
          />
        </View>
      )}
      {open?.what === "sort" && (
        <Chooser
          title="Sort categories"
          options={SORTS.filter(({ key }) => key !== "custom" || hasCustomOrder(records.category))}
          chosen={sort}
          onChoose={(key) => {
            if (client.store.getState().status === "live")
              void saveEdits(client, [sortEdit(me.userId, key)]);
          }}
          onClose={close}
        />
      )}
      {open?.what === "menu" && chosen && (
        <Actions
          title={chosen.name}
          actions={actionsFor(chosen)}
          onClose={() => setOpen((now) => (now?.what === "menu" ? null : now))}
        />
      )}
      {open?.what === "history" && chosen && (
        <HistorySheet what="category" id={chosen.id} onClose={close} />
      )}
    </Page>
  );
}

function aboutSubs({ hidden }: Category, count: number): string {
  if (hidden) return "Hidden";
  if (!count) return "No subcategories";
  return count === 1 ? "1 subcategory" : `${count} subcategories`;
}

function removalText(item: Category, book: CategoryBook, count: number): string {
  const subs = book.subsOf(item);
  const parent = book.get(item.parentId);
  const withSubs = subs.length
    ? `Its ${subs.length === 1 ? "subcategory" : `${subs.length} subcategories`} (${subs.map(({ name }) => name).join(", ")}) will be removed too. `
    : "";
  if (!count) return `${withSubs}No transactions use it.`;
  const transactions = count === 1 ? "The transaction" : `The ${count} transactions`;
  const then = parent
    ? `stay in ${parent.name}, without a subcategory.`
    : "be left without a category.";
  return `${withSubs}${transactions} in it will ${then}`;
}

interface SubProps {
  sub: Category;
  isHidden: boolean;
  onPress: () => void;
}

const Sub = ({ sub, isHidden, onPress }: SubProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={isHidden ? `${sub.name}, hidden` : sub.name}
    hitSlop={{ top: 4, bottom: 4 }}
    style={({ pressed }) => [
      styles.pill,
      !sub.builtin && styles.own,
      isHidden && styles.faded,
      pressed && styles.pressed,
    ]}
    onPress={onPress}
  >
    {isHidden && <Icon name="eyeOff" size={15} color={colors.text3} />}
    <Txt color={sub.builtin ? colors.text2 : colors.deep} style={styles.pillText}>
      {sub.name}
    </Txt>
  </Pressable>
);

const styles = StyleSheet.create({
  subs: { gap: 14, paddingLeft: BESIDE_IMAGE, paddingRight: 16, paddingBottom: 18 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: colors.surface3,
  },
  own: { backgroundColor: colors.accentSoft },
  faded: { opacity: 0.6 },
  pressed: { backgroundColor: colors.borderStrong },
  pillText: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: "500" },
  links: { flexDirection: "row", gap: 24 },
  hidden: { alignItems: "center" },
});
