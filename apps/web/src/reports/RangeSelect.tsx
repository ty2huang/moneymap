import { type Range, rangeOptions, rangeText } from "./range";

interface Props {
  // The first month with anything in it.
  first: string | undefined;
  range: Range;
  onChange: (range: Range) => void;
}

export const RangeSelect = ({ first, range, onChange }: Props) => (
  <select
    className="select select-auto"
    aria-label="Dates"
    value={range}
    onChange={(e) => onChange(e.target.value)}
  >
    {rangeOptions(first, range).map((option) => (
      <option key={option} value={option}>
        {rangeText(option)}
      </option>
    ))}
  </select>
);
