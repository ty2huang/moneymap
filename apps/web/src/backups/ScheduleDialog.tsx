import { hourText, type Schedule } from "@moneymap/client/backups/times";
import { WEEKDAYS } from "@moneymap/client/lib/dates";
import { useState } from "react";
import { Dialog, Field } from "../ui/Dialog";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface Props {
  schedule: Schedule;
  onSave: (schedule: Schedule) => void;
  onClose: () => void;
}

export function ScheduleDialog({ schedule, onSave, onClose }: Props) {
  const [weekly, setWeekly] = useState(schedule.weekly);
  const [weekday, setWeekday] = useState(schedule.weekday);
  const [hour, setHour] = useState(schedule.hour);
  const isChanged =
    weekly !== schedule.weekly ||
    hour !== schedule.hour ||
    (weekly && weekday !== schedule.weekday);
  return (
    <Dialog
      title="Backup schedule"
      size="sm"
      submitLabel="Save"
      onSubmit={() => {
        onClose();
        if (isChanged) onSave({ weekly, weekday, hour });
      }}
      onClose={onClose}
    >
      <div className="form-grid">
        <Field label="How often" isWide>
          {(field) => (
            <select
              {...field}
              className="select"
              value={weekly ? "week" : "day"}
              onChange={(e) => setWeekly(e.target.value === "week")}
            >
              <option value="day">Every day</option>
              <option value="week">Every week</option>
            </select>
          )}
        </Field>
        {weekly && (
          <Field label="Day">
            {(field) => (
              <select
                {...field}
                className="select"
                value={weekday}
                onChange={(e) => setWeekday(Number(e.target.value))}
              >
                {WEEKDAYS.map((name, day) => (
                  <option key={name} value={day}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Time" isWide={!weekly}>
          {(field) => (
            <select
              {...field}
              className="select"
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
            >
              {HOURS.map((option) => (
                <option key={option} value={option}>
                  {hourText(option)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <p className="field-hint span-2">
          The time is in the household’s time zone. If the computer is off then, it backs up once
          it’s back on.
        </p>
      </div>
    </Dialog>
  );
}
