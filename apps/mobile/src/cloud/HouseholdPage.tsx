import { MAX_NAME } from "@moneymap/client/cloud/calls";
import { whyStay } from "@moneymap/client/cloud/members";
import { isServerOnline } from "@moneymap/client/cloud/serverStates";
import { ServerState } from "@moneymap/contract/cloud";
import { useState } from "react";
import { losingText } from "../household/leave";
import { Button, ButtonRow, IconButton } from "../ui/Button";
import { Rows, Tile } from "../ui/Card";
import { confirm } from "../ui/confirm";
import { InputField } from "../ui/Field";
import { RED } from "../ui/hues";
import { Page } from "../ui/Page";
import { RenameSheet } from "../ui/RenameSheet";
import { Chevron, Row } from "../ui/Row";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { households } from "./api";
import { useHouseholdChange, useHouseholdDetails } from "./householdDetails";
import { InviteCard } from "./InviteCard";
import { JoinRequests } from "./JoinRequests";
import { Members } from "./Members";
import { MoveSheet } from "./MoveSheet";
import { ServerCard } from "./ServerCard";
import { useLinked } from "./useDevices";

interface Props {
  householdId: string;
  // How many of this person's edits the household's computer doesn't have yet.
  unsaved: number;
  onBack: () => void;
}

// Works while the household can't be opened too.
export function HouseholdPage({ householdId, unsaved, onBack }: Props) {
  const { user } = useLinked();
  const { data: details } = useHouseholdDetails(householdId, { isWatched: true });
  const { change } = useHouseholdChange(householdId);
  const [open, setOpen] = useState<"rename" | "move" | "delete" | null>(null);
  const close = () => setOpen(null);
  const household = details?.household;
  if (!details || !household) return null;

  const { name, server, move } = household;
  // Another owner started one, or this phone did but didn't get the answer.
  if (open === "move" && move) close();
  const isOwner = details.people.some(
    (one) => one.userId === user.id && one.role === "owner" && !one.hasLeft,
  );
  const stays = whyStay(details, user.id);
  const card = { householdId, details, isOwner };
  const isUpdating = server?.state === ServerState.UPDATING;

  const askToLeave = () =>
    confirm({
      title: `Leave ${name}?`,
      text: [
        losingText(unsaved),
        "You’ll lose access to its accounts and assets. To come back, you’d need a new invite link from an owner.",
      ]
        .filter(Boolean)
        .join(" "),
      action: "Leave household",
      isDanger: true,
      onConfirm() {
        // Not once it's done, because another page can be open by then.
        onBack();
        change({ save: () => households.leaveHousehold({ householdId }) });
      },
    });

  return (
    <Page
      title={name}
      onBack={onBack}
      action={
        isOwner && (
          <IconButton icon="pencil" label="Rename household" onPress={() => setOpen("rename")} />
        )
      }
    >
      {isOwner && <JoinRequests {...card} />}
      <Members {...card} userId={user.id} />
      {isOwner && <InviteCard {...card} />}
      <ServerCard {...card} />
      <Rows>
        {isOwner && server && !move && (
          <Row
            image={<Tile icon="computer" />}
            title="Move to another computer"
            text={isUpdating ? "Once the server is updated" : undefined}
            after={!isUpdating && <Chevron />}
            onPress={isUpdating ? undefined : () => setOpen("move")}
          />
        )}
        <Row
          image={<Tile icon="logout" hue={stays ? undefined : RED} />}
          title="Leave household"
          after={!stays && <Chevron />}
          onPress={stays ? undefined : askToLeave}
        >
          {stays && <Txt look="small">{stays}</Txt>}
        </Row>
        {isOwner && (
          <Row
            image={<Tile icon="trash" hue={RED} />}
            title="Delete household"
            after={<Chevron />}
            onPress={() => setOpen("delete")}
          />
        )}
      </Rows>
      {open === "rename" && (
        <RenameSheet
          title="Rename household"
          label="Household name"
          name={name}
          onSave={(next) =>
            change({
              save: () => households.updateHousehold({ householdId, name: next }),
              after: (now) => ({
                ...now,
                household: { ...(now.household ?? household), name: next },
              }),
              done: "Household renamed",
            })
          }
          onClose={close}
        />
      )}
      {open === "move" && server && (
        <MoveSheet
          householdId={householdId}
          oldComputer={server.label}
          isOldOnline={isServerOnline(server)}
          onClose={close}
        />
      )}
      {open === "delete" && (
        <DeleteSheet
          name={name}
          losing={losingText(unsaved)}
          onDelete={() => {
            onBack();
            change({ save: () => households.deleteHousehold({ householdId, confirmName: name }) });
          }}
          onClose={close}
        />
      )}
    </Page>
  );
}

interface DeleteProps {
  name: string;
  losing: string | undefined;
  onDelete: () => void;
  onClose: () => void;
}

function DeleteSheet({ name, losing, onDelete, onClose }: DeleteProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const submit = () => {
    if (typed.trim() !== name) {
      setError("The name doesn’t match.");
      return;
    }
    onClose();
    onDelete();
  };
  return (
    <Sheet title={`Delete ${name}?`} onClose={onClose}>
      <SheetBody>
        <Txt color={colors.text2}>
          Nobody in it can open it any more, and that can’t be undone. Its records stay in a file on
          its computer.{losing && ` ${losing}`}
        </Txt>
        <InputField
          label={`Type “${name}” to confirm`}
          autoComplete="off"
          autoCorrect={false}
          maxLength={MAX_NAME}
          value={typed}
          error={error}
          onChange={(text) => {
            setTyped(text);
            setError(undefined);
          }}
          onSubmitEditing={submit}
        />
        <ButtonRow>
          <Button label="Delete household" look="danger" onPress={submit} />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}
