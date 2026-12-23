import { HOURS, WEEKDAYS } from "./times";

export interface Schedule {
  weekly: boolean;
  weekday: number;
  hour: number;
}

interface Props {
  schedule: Schedule;
  error?: string | undefined;
  isDisabled?: boolean;
  onChange: (schedule: Schedule) => void;
}

export function ScheduleSetting({ schedule, error, isDisabled = false, onChange }: Props) {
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
          disabled={isDisabled}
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
          disabled={isDisabled}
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
