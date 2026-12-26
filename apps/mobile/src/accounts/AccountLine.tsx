import { changeText, creditUsed, rateText } from "@moneymap/client/accounts/accountList";
import { ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import type { Account, Member } from "@moneymap/client/data/model";
import type { Balance } from "@moneymap/client/data/reports";
import { type Currency, money } from "@moneymap/client/lib/money";
import { firstName } from "@moneymap/client/lib/words";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Bar } from "../ui/Bar";
import { Row } from "../ui/Row";
import { colors } from "../ui/theme";
import { AccountBadge } from "./AccountBadge";

export function ownerText({ ownerId }: Account, people: readonly Member[]): string {
  if (!ownerId) return "Joint";
  const owner = people.find((p) => p.userId === ownerId);
  return owner ? firstName(owner) : "Former member";
}

export const kindText = (a: Account) =>
  [ACCOUNT_TYPES[a.type].label, a.last4 && `••${a.last4}`].filter(Boolean).join(" ");

interface Props {
  account: Account;
  people: readonly Member[];
  // Undefined until the server has worked it out.
  balance: Balance | undefined;
  home: Currency;
}

export function AccountLine({ account: a, people, balance, home }: Props) {
  const router = useRouter();
  const used = balance && creditUsed(a, balance);
  const isGrowth = !isOwed(groupOf(a)) && balance && balance.growth;
  // A loan’s name often says what kind it is.
  const kind = (isOwed(groupOf(a)) && rateText(a)) || kindText(a);
  const inHome =
    balance?.home != null && a.currency !== home ? `≈ ${money(balance.home, home)}` : undefined;
  const note = used
    ? `${Math.round(used.share * 100)}% of ${used.limit}`
    : (balance && changeText(a, balance)) || inHome;
  return (
    <Row
      image={<AccountBadge account={a} />}
      title={a.name}
      text={[a.disabledOn && "Disabled", kind, ownerText(a, people)].filter(Boolean).join(" · ")}
      value={balance ? money(balance.amount, a.currency) : "…"}
      note={note}
      noteColor={isGrowth ? (isGrowth > 0 ? colors.success : colors.down) : undefined}
      isFaded={Boolean(a.disabledOn)}
      onPress={() => router.navigate({ pathname: "/account/[id]", params: { id: a.id } })}
    >
      {used && (
        <View style={styles.used}>
          <Bar share={used.share} height={5} color={colorOfUse(used.share)} />
        </View>
      )}
    </Row>
  );
}

// Close to the limit is worth a look.
export const colorOfUse = (share: number) => (share > 0.9 ? colors.danger : colors.accent);

const styles = StyleSheet.create({ used: { width: 96, paddingTop: 6 } });
