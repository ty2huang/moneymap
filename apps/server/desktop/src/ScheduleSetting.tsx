import type { Schedule } from "@moneymap/client/backups/times";
import { WEEKDAYS } from "@moneymap/client/lib/dates";

const HOURS = Array.from({ length: 24 }, (_, hour) => ({
  hour,
  label: new Date(2000, 0, 1, hour).toLocaleTimeString("en-US", { timeStyle: "short" }),
}));

interface Props {
  schedule: Schedule;
  error?: string | undefined;
  onChange: (schedule: Schedule) => void;
}

export function ScheduleSetting({ schedule, error, onChange }: Props) {
  const { weekly, weekday, hour } = schedule;
  return (
    <div className="setting">
      <h2>Schedule</h2>
      <div className="schedule">
        <select
          className="select"
          aria-label="Day"
          value={weekly ? weekday : "daily"}
          onChange={({ target: { value } }) =>
            onChange({
              hour,
              weekly: value !== "daily",
              weekday: value === "daily" ? weekday : Number(value),
            })
          }
        >
          <option value="daily">Every day</option>
          {WEEKDAYS.map((name, day) => (
            <option key={name} value={day}>
              {name}s
            </option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Time"
          value={hour}
          onChange={({ target }) => onChange({ weekly, weekday, hour: Number(target.value) })}
        >
          {HOURS.map((option) => (
            <option key={option.hour} value={option.hour}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
