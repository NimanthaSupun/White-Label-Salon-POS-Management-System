"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { writeWorkspaceState } from "./browser-state";
import { openingHoursAccess } from "./opening-hours-access";
import {
  openingHoursDraft,
  openingHoursPath,
  openingWeekdays,
} from "./opening-hours";

function timeValue(form: FormData, key: string) {
  const value = form.get(key);
  if (typeof value !== "string" || (value && !/^\d{2}:\d{2}$/.test(value)))
    redirect(`${openingHoursPath}?error=fields`);
  return value || null;
}

export async function saveOpeningHours(
  revision: string | null,
  form: FormData,
) {
  const access = await openingHoursAccess();
  if (!access?.request.origin) redirect(`${openingHoursPath}?error=session`);
  const days = openingWeekdays.map((_, index) => {
    const weekday = index + 1;
    return {
      weekday,
      opensAt: timeValue(form, `opens-${weekday}`),
      closesAt: timeValue(form, `closes-${weekday}`),
    };
  });
  const response = await sessionApiRequest(
    "admin/business-hours",
    access.request,
    {
      method: "PATCH",
      body: JSON.stringify({ days, revision }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect("/workspace?notice=settings-access");

  const { csrfToken } = access.session;
  const origin = access.request.origin;
  if (response?.status === 400) {
    await writeWorkspaceState(
      openingHoursDraft,
      csrfToken,
      origin,
      days,
      openingHoursPath,
    );
    const result = await response.json().catch(() => null);
    const weekday =
      result?.code === "business_hours_invalid_day" &&
      Number.isInteger(result.weekday) &&
      result.weekday >= 1 &&
      result.weekday <= openingWeekdays.length
        ? result.weekday
        : undefined;
    redirect(
      `${openingHoursPath}?error=fields${weekday ? `&day=${weekday}` : ""}`,
    );
  }
  if (response?.status === 409) redirect(`${openingHoursPath}?error=stale`);
  if (!response?.ok) {
    await writeWorkspaceState(
      openingHoursDraft,
      csrfToken,
      origin,
      days,
      openingHoursPath,
    );
    redirect(`${openingHoursPath}?error=save`);
  }

  await writeWorkspaceState(
    openingHoursDraft,
    csrfToken,
    origin,
    null,
    openingHoursPath,
  );
  revalidatePath(openingHoursPath);
  redirect(`${openingHoursPath}?saved=1`);
}
