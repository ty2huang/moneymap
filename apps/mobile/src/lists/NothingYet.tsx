import type { Account, AccountType } from "@moneymap/client/data/model";
import type { IconName } from "@moneymap/client/look/icons";
import { type Href, useRouter } from "expo-router";
import { useCanEdit } from "../household/household";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Card";

interface Props {
  icon: IconName;
  title: string;
  text: string;
  add: { label: string; href: Href };
  // Those that it can be added to, along with disabled ones.
  accounts: readonly Account[];
  // What to say when there are none to add it to. The type is what a new account starts as.
  needs: { title: string; text: string; type?: AccountType };
}

// For a list that's still empty.
export function NothingYet({ icon, title, text, add, accounts, needs }: Props) {
  const router = useRouter();
  const canEdit = useCanEdit();
  if (accounts.some((a) => !a.disabledOn)) {
    return (
      <Empty icon={icon} title={title} text={text}>
        {canEdit && (
          <Button label={add.label} icon="plus" onPress={() => router.navigate(add.href)} />
        )}
      </Empty>
    );
  }
  const { type } = needs;
  return (
    <Empty icon={icon} title={needs.title} text={needs.text}>
      {canEdit && (
        <Button
          label="Add an account"
          icon="plus"
          onPress={() =>
            router.navigate({
              pathname: "/account-form/[id]",
              params: { id: "new", ...(type && { type }) },
            })
          }
        />
      )}
    </Empty>
  );
}
