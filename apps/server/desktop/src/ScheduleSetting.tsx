import type { Schedule } from "@moneymap/web/backups/times";
import { WEEKDAYS } from "@moneymap/web/lib/dates";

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
      <div className="setting-text">
        <h3>Schedule</h3>
        <p>If the computer is off then, it backs up once it’s on again.</p>
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="schedule">
        <select
          className="select select-sm"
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
          className="select select-sm"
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
    </div>
  );
}
