import { CHOSEN_METHODS, METHODS } from "@moneymap/client/data/assets";
import type { ValuationMethod } from "@moneymap/client/data/model";
import { SelectField } from "../ui/Field";

const OPTIONS = CHOSEN_METHODS.map((key) => ({
  key,
  label: METHODS[key],
}));

interface Props {
  value: ValuationMethod;
  onChange: (method: ValuationMethod) => void;
}

export const MethodField = (props: Props) => (
  <SelectField<ValuationMethod> label="How you got this value" options={OPTIONS} {...props} />
);
