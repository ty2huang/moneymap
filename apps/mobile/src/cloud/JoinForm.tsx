import { StyleSheet, View } from "react-native";
import { Button, ButtonRow } from "../ui/Button";
import { InputField } from "../ui/Field";
import { Txt } from "../ui/Txt";
import { useInvite } from "./useInvite";

interface Props {
  email: string;
  onDone?: () => void;
}

export function JoinForm({ email, onDone }: Props) {
  const { typed, problem, isBusy, householdName, type, submit } = useInvite(onDone);
  return (
    <View style={styles.form}>
      <InputField
        label="Invite code or link"
        placeholder="XXXX-XXXX"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        value={typed}
        error={problem}
        onChange={type}
        onSubmitEditing={submit}
      />
      {householdName !== undefined && (
        <Txt>
          Join {householdName}? Its owners see your name and {email}, and one of them has to let you
          in.
        </Txt>
      )}
      <ButtonRow>
        <Button
          label={householdName === undefined ? "Continue" : "Ask to join"}
          isDisabled={isBusy}
          onPress={submit}
        />
      </ButtonRow>
    </View>
  );
}

const styles = StyleSheet.create({ form: { gap: 14 } });
