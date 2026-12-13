"use client";

import { useFormStatus } from "react-dom";
import { saveOpeningHours } from "./opening-hours-actions";
import { openingWeekdays, type OpeningHoursDay } from "./opening-hours";

export function OpeningHoursForm({
  days,
  revision,
  invalidDay,
}: {
  days: OpeningHoursDay[];
  revision: string | null;
  invalidDay?: number;
}) {
  return (
    <form
      action={saveOpeningHours.bind(null, revision)}
      className="workspace-panel workspace-editor opening-hours-form"
    >
      <div className="opening-days">
        {days.map(({ weekday, opensAt, closesAt }) => {
          const dayName = openingWeekdays[weekday - 1];
          return (
            <fieldset className="opening-day" key={weekday}>
              <legend>{dayName}</legend>
              <div className="opening-time-fields">
                <div className="workspace-field">
                  <label htmlFor={`opens-${weekday}`}>Opens</label>
                  <input
                    id={`opens-${weekday}`}
                    name={`opens-${weekday}`}
                    type="time"
                    aria-invalid={weekday === invalidDay || undefined}
                    defaultValue={opensAt ?? ""}
                  />
                </div>
                <div className="workspace-field">
                  <label htmlFor={`closes-${weekday}`}>Closes</label>
                  <input
                    id={`closes-${weekday}`}
                    name={`closes-${weekday}`}
                    type="time"
                    aria-invalid={weekday === invalidDay || undefined}
                    defaultValue={
                      closesAt === "24:00" ? "00:00" : (closesAt ?? "")
                    }
                  />
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>
      <OpeningHoursSubmit />
    </form>
  );
}

function OpeningHoursSubmit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="workspace-primary" disabled={pending}>
      {pending ? "Saving…" : "Save opening hours"}
    </button>
  );
}
