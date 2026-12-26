import { currencySymbol, money } from "@moneymap/client/lib/money";
import { type LinkOption, linkOptions, planLinks } from "@moneymap/client/transactions/links";
import {
  aboutLinked,
  isExactMatch,
  leftText,
  listedOptions,
  pickedAlready,
  pickingTexts,
  readPicked,
  suggestedAmount,
  summaryOf,
  withPick,
} from "@moneymap/client/transactions/picking";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { saveEdits, useCanEdit, useHousehold, useTransactions } from "../household/household";
import { Bar } from "../ui/Bar";
import { Card, Divider } from "../ui/Card";
import { InputField } from "../ui/Field";
import { FormPage, NothingToEdit } from "../ui/FormPage";
import { Icon } from "../ui/Icon";
import { Pill } from "../ui/Pill";
import { Row } from "../ui/Row";
import { SearchBox } from "../ui/Sheet";
import { Toggle } from "../ui/Toggle";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { amountColor, amountText } from "./TransactionLine";

// Drawing more would be slow, and nobody looks through so many.
const MOST_SHOWN = 40;
const TONES = {
  "": colors.text,
  owed: colors.warning,
  done: colors.success,
  over: colors.danger,
};

export function LinksPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const canEdit = useCanEdit();
  const { rows } = useTransactions();
  // As it was when the page opened, because someone else can change it meanwhile.
  const [row] = useState(() => rows.find((r) => r.id === id));
  if (canEdit && row?.amount) return <Links row={row} />;
  return (
    <NothingToEdit
      title="Reimbursement"
      text={
        !canEdit
          ? "You can see this household’s records, but you can’t change them."
          : row
            ? "Add an amount to this transaction first."
            : "Someone has deleted this transaction."
      }
      onClose={() => router.back()}
    />
  );
}

function Links({ row }: { row: TransactionRow }) {
  const router = useRouter();
  const { client } = useHousehold();
  const { rows, categories: book, accountName } = useTransactions();
  // Kept from when it opened, so that saving can tell this person's changes from other people's.
  const [options] = useState(() =>
    linkOptions(row, rows, client.store.getState().records.reimbursement),
  );
  const [picked, setPicked] = useState(() => pickedAlready(options));
  const [q, setQ] = useState("");
  const [isAll, setIsAll] = useState(false);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const listed = listedOptions(
    { row, options, canEdit: true, accountName, book },
    picked,
    q,
    isAll,
  );
  const shown = listed.filter((option, i) => i < MOST_SHOWN || picked.has(option.id));
  const { title, others, empty } = pickingTexts(row, true);
  const { share, parts } = summaryOf(row, picked);

  function pick(id: string, text: string | null) {
    setPicked(withPick(picked, id, text));
    setProblem(null);
  }

  function submit(): boolean {
    const read = readPicked({ row, options }, picked);
    if ("problem" in read) {
      setQ("");
      setProblem(read.problem);
      return false;
    }
    router.back();
    const edits = planLinks(row, read.changes, client.store.getState().records.reimbursement);
    if (edits.length) void save(edits);
    return true;
  }

  async function save(edits: ReturnType<typeof planLinks>) {
    if (!(await saveEdits(client, edits, { allOrNothing: true }))) return;
    const total = [...client.store.getState().records.reimbursement.values()]
      .filter((link) => link.expenseId === row.id || link.depositId === row.id)
      .reduce((sum, link) => sum + link.amount, 0);
    toast(total ? `Linked ${money(total, row.currency)}` : "Links removed");
  }

  return (
    <FormPage
      title={title}
      submitLabel="Save links"
      onSubmit={submit}
      onClose={() => router.back()}
      summary={
        <View style={styles.summary} accessible accessibilityLiveRegion="polite">
          <Bar share={share} color={colors.success} />
          <View style={styles.parts}>
            {parts.map(({ label, cents, tone }) => (
              <View key={label}>
                <Txt look="small">{label}</Txt>
                <Txt look="strong" isNumber color={TONES[tone]}>
                  {money(cents, row.currency)}
                </Txt>
              </View>
            ))}
          </View>
        </View>
      }
    >
      <Card>
        <Row
          title={row.payee || "No name"}
          text={aboutLinked(row, accountName)}
          value={amountText(row)}
          valueColor={amountColor(row)}
        />
      </Card>
      <SearchBox label={`Search ${others}`} value={q} onChange={setQ} />
      <Card>
        <Toggle label={`Show all ${others}`} isOn={isAll} onChange={setIsAll} />
      </Card>
      {shown.length ? (
        <Card>
          {shown.map((option, i) => (
            <Fragment key={option.id}>
              {i > 0 && <Divider inset={54} />}
              <OptionRow
                option={option}
                about={aboutLinked(option, accountName)}
                left={leftText(row, option)}
                isMatch={isExactMatch(row, option)}
                text={picked.get(option.id)}
                error={problem?.id === option.id ? problem.message : undefined}
                onTick={(isOn) =>
                  pick(option.id, isOn ? suggestedAmount(row, picked, option) : null)
                }
                onType={(text) => pick(option.id, text)}
              />
            </Fragment>
          ))}
        </Card>
      ) : (
        <Txt look="label" style={styles.empty}>
          {q ? "No matches." : empty}
        </Txt>
      )}
      {shown.length < listed.length && (
        <Txt look="small" style={styles.empty}>
          Search to find the other {listed.length - shown.length}.
        </Txt>
      )}
    </FormPage>
  );
}

interface OptionProps {
  option: LinkOption;
  about: string;
  left: string;
  isMatch: boolean;
  // Undefined if it isn't ticked.
  text: string | undefined;
  error: string | undefined;
  onTick: (isOn: boolean) => void;
  onType: (text: string) => void;
}

function OptionRow(props: OptionProps) {
  const { option, about, left, isMatch, text, error, onTick, onType } = props;
  const isOn = text !== undefined;
  const name = option.payee || "No name";
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isOn }}
        style={({ pressed }) => [styles.option, pressed && styles.pressed]}
        onPress={() => onTick(!isOn)}
      >
        <View style={[styles.box, isOn && styles.on]}>
          {isOn && <Icon name="check" size={16} color="#ffffff" />}
        </View>
        <View style={styles.texts}>
          <Txt look="strong" numberOfLines={1}>
            {name}
          </Txt>
          <Txt look="small" numberOfLines={1}>
            {about}
          </Txt>
          {isMatch && <Pill parts={["Same amount"]} tone="accent" />}
        </View>
        <Txt look="small" isNumber>
          {left}
        </Txt>
      </Pressable>
      {isOn && (
        <View style={styles.amount}>
          <InputField
            label="Amount"
            accessibilityLabel={`Amount linked to ${name}`}
            testID={`Amount linked to ${name}`}
            prefix={currencySymbol(option.currency)}
            autoFocus={!text}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            error={error}
            value={text}
            onChange={onType}
            isTinted
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: 8 },
  parts: { flexDirection: "row", justifyContent: "space-between" },
  empty: { paddingVertical: 12, paddingHorizontal: 8, textAlign: "center" },
  option: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  box: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#8b9a95",
    borderRadius: 8,
  },
  on: { borderColor: colors.accent, backgroundColor: colors.accent },
  texts: { flex: 1 },
  amount: { paddingLeft: 54, paddingRight: 16, paddingBottom: 14 },
});
