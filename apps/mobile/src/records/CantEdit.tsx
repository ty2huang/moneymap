import { NEW_ROW } from "@moneymap/client/transactions/rows";
import { useRouter } from "expo-router";
import { useHasEditAccess } from "../household/household";
import { NothingToEdit } from "../ui/FormPage";

interface Props {
  // Such as "transaction".
  what: string;
  id: string;
  // What has to be there before one can be added.
  needs: string;
}

// In place of a form that can't be used.
export function CantEdit({ what, id, needs }: Props) {
  const router = useRouter();
  const canEdit = useHasEditAccess();
  return (
    <NothingToEdit
      title={`${id === NEW_ROW ? "Add" : "Edit"} ${what}`}
      text={
        !canEdit
          ? "You can see this household’s records, but you can’t change them."
          : id === NEW_ROW
            ? needs
            : `Someone has deleted this ${what}.`
      }
      onClose={() => router.back()}
    />
  );
}
