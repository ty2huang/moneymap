import { hourText, type Schedule } from "@moneymap/client/backups/times";
import { WEEKDAYS } from "@moneymap/client/lib/dates";
import { useState } from "react";
import { Button, ButtonRow } from "../ui/Button";
import { Fields, SelectField } from "../ui/Field";
import { Segments } from "../ui/Segments";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";

const HOURS = Array.from({ length: 24 }, (_, hour) => ({
  key: String(hour),
  label: hourText(hour),
}));
const DAYS = WEEKDAYS.map((label, day) => ({ key: String(day), label }));

interface Props {
  schedule: Schedule;
  onSave: (schedule: Schedule) => void;
  onClose: () => void;
}

export function ScheduleSheet({ schedule, onSave, onClose }: Props) {
  const [weekly, setWeekly] = useState(schedule.weekly);
  const [weekday, setWeekday] = useState(schedule.weekday);
  const [hour, setHour] = useState(schedule.hour);
  const isChanged =
    weekly !== schedule.weekly ||
    hour !== schedule.hour ||
    (weekly && weekday !== schedule.weekday);
  return (
    <Sheet title="Backup schedule" onClose={onClose}>
      <SheetBody>
        <Segments
          options={[
            { key: "day", label: "Every day" },
            { key: "week", label: "Every week" },
          ]}
          value={weekly ? "week" : "day"}
          onChange={(often) => setWeekly(often === "week")}
        />
        <Fields>
          {weekly && (
            <SelectField
              label="Day"
              options={DAYS}
              value={String(weekday)}
              onChange={(day) => setWeekday(Number(day))}
            />
          )}
          <SelectField
            label="Time"
            options={HOURS}
            value={String(hour)}
            onChange={(chosen) => setHour(Number(chosen))}
          />
        </Fields>
        <Txt look="small">
          In the household’s time zone. If the computer is off then, it backs up once it’s back on.
        </Txt>
        <ButtonRow>
          <Button
            label="Save"
            onPress={() => {
              onClose();
              if (isChanged) onSave({ weekly, weekday, hour });
            }}
          />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}
