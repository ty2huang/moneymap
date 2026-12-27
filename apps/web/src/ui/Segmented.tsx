import type { IconName } from "@moneymap/client/look/icons";
import { Icon } from "./Icon";

interface Props<T extends string> {
  label: string;
  name: string;
  options: readonly { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (value: T) => void;
  isDisabled?: boolean;
}

export const Segmented = <T extends string>(props: Props<T>) => {
  const { label, name, options, value, onChange, isDisabled = false } = props;
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            checked={value === option.value}
            disabled={isDisabled}
            onChange={() => onChange(option.value)}
          />
          <span>
            {option.icon && <Icon name={option.icon} size={15} />}
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
};
