import { makeBook } from "@moneymap/client/categories/book";
import { fetchRecordHistory } from "@moneymap/client/data/reports";
import { eventsOf, type HistoryEvent, type Line } from "@moneymap/client/history/events";
import { ago } from "@moneymap/client/lib/dates";
import { Fragment } from "react";
import { StyleSheet, View } from "react-native";
import {
  useAnswer,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { Avatar } from "../ui/Avatar";
import { Card, Divider } from "../ui/Card";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

const VERBS: Record<HistoryEvent["what"], string> = {
  added: "added it",
  changed: "changed it",
  deleted: "deleted it",
  restored: "restored it",
};

interface SheetProps {
  // Such as "account".
  what: string;
  id: string;
  onClose: () => void;
}

export const HistorySheet = ({ what, id, onClose }: SheetProps) => (
  <Sheet title={`Changes to this ${what}`} onClose={onClose}>
    <SheetBody>
      <History id={id} />
    </SheetBody>
  </Sheet>
);

// Who changed a record, and what.
export function History({ id }: { id: string }) {
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const isLive = useHouseholdState((s) => s.status === "live");
  const home = useHomeCurrency();
  const { data, isError } = useAnswer(["history", id], (client) => fetchRecordHistory(client, id));
  if (!data) {
    return (
      <Card>
        <Note
          text={
            !isLive
              ? "This shows once you’re connected to your home server again."
              : isError
                ? "Your home server couldn’t show this. It may need an update."
                : "Loading…"
          }
        />
      </Card>
    );
  }
  const book = makeBook(records.category, "default");
  const events = eventsOf(id, data, { records, book, people, home });
  return (
    <Card>
      {events.map((event, i) => (
        <Fragment key={event.id}>
          {i > 0 && <Divider inset={62} />}
          <Event event={event} />
        </Fragment>
      ))}
      {!events.length && !data.hasOlder && <Note text="No changes yet." />}
      {data.hasOlder && <Note text="Older changes aren’t shown." />}
    </Card>
  );
}

const Note = ({ text }: { text: string }) => (
  <Txt look="label" style={styles.note}>
    {text}
  </Txt>
);

function Event({ event: { userId, at, what, lines } }: { event: HistoryEvent }) {
  const person = useHousehold().people.find((p) => p.userId === userId);
  const name = person?.name ?? "Former member";
  return (
    <View
      style={styles.event}
      accessible
      // Its lines only show what was taken out by crossing it out.
      accessibilityLabel={[
        `${name} ${VERBS[what]} ${ago(at)}`,
        ...lines.map((line) => `${line.label}: ${spoken(line)}`),
      ].join(". ")}
    >
      <Avatar person={person} size={34} />
      <View style={styles.texts}>
        <View style={styles.head}>
          <Txt look="label" style={styles.who}>
            <Txt style={styles.name}>{name}</Txt> {VERBS[what]}
          </Txt>
          <Txt look="small">{ago(at)}</Txt>
        </View>
        {lines.map((line) => (
          <Txt key={line.id} look="small">
            {line.label}: <Values {...line} />
          </Txt>
        ))}
      </View>
    </View>
  );
}

function spoken({ from, to }: Line): string {
  if (from === undefined) return to || "Empty";
  return to === undefined
    ? `Removed ${from || "Empty"}`
    : `From ${from || "Empty"} to ${to || "Empty"}`;
}

const Values = ({ from, to }: Line) => (
  <>
    {from !== undefined && (
      <Txt look="small" style={from ? styles.old : undefined}>
        {from || "Empty"}
      </Txt>
    )}
    {from !== undefined && to !== undefined && " → "}
    {to !== undefined && (
      <Txt look="small" color={to ? colors.text : colors.text3}>
        {to || "Empty"}
      </Txt>
    )}
  </>
);

const styles = StyleSheet.create({
  note: { paddingHorizontal: 16, paddingVertical: 14 },
  event: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  texts: { flex: 1, gap: 3, paddingTop: 6 },
  head: { flexDirection: "row", gap: 10 },
  who: { flex: 1 },
  name: { fontWeight: "600" },
  old: { textDecorationLine: "line-through" },
});
