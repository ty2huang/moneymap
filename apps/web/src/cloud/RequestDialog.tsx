import type { Household } from "@moneymap/contract/cloud";
import { Dialog } from "../ui/Dialog";
import { useCancelRequest } from "./CancelRequest";

interface Props {
  household: Household;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function RequestDialog({ household: { id, name }, onClose, returnFocus }: Props) {
  const cancel = useCancelRequest(id);
  return (
    <Dialog
      title={`Waiting for ${name}`}
      size="sm"
      cancelLabel="Keep waiting"
      submitLabel="Cancel request"
      isBusy={cancel.isPending}
      onSubmit={() => cancel.mutate(undefined, { onSuccess: onClose })}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <p className="confirm-text">You’ll have access once one of its owners lets you in.</p>
    </Dialog>
  );
}
