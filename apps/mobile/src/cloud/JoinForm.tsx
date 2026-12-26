import { StyleSheet, View } from "react-native";
import { CLOUD } from "../device/build";
import { Button, ButtonRow } from "../ui/Button";
import { InputField } from "../ui/Field";
import { Txt } from "../ui/Txt";
import { useLinked } from "./useDevices";
import { useInvite } from "./useInvite";

export function JoinForm({ onDone }: { onDone?: () => void }) {
  const { user } = useLinked();
  const { typed, problem, isBusy, found, type, submit } = useInvite(onDone);
  return (
    <View style={styles.form}>
      <InputField
        label="Invite link"
        placeholder={`${CLOUD}/join#…`}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        keyboardType="url"
        value={typed}
        error={problem}
        onChange={type}
        onSubmitEditing={submit}
      />
      {found && (
        <Txt>
          {found.verb === "rejoin" ? "Rejoin" : "Join"} {found.name}?{" "}
          {found.hasLostDevices
            ? "The devices you used there before stop working once an owner lets you in."
            : `Its owners see your name and ${user.email}, and one of them has to let you in.`}
        </Txt>
      )}
      <ButtonRow>
        <Button
          label={found ? `Ask to ${found.verb}` : "Continue"}
          isDisabled={isBusy}
          onPress={submit}
        />
      </ButtonRow>
    </View>
  );
}

const styles = StyleSheet.create({ form: { gap: 14 } });
