"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { availabilityPath } from "./availability";
import {
  appointmentPath,
  bookingIdPattern,
  bookingTimePattern,
} from "./booking";
import { calendarAccess } from "./calendar";
import { rescheduleMessage, reschedulePath } from "./reschedule";

export async function rescheduleAppointment(
  id: string,
  date: string,
  staffId: string,
  version: number,
  form: FormData,
) {
  if (!bookingIdPattern.test(id)) notFound();
  const access = await calendarAccess();
  if (!access?.request.origin)
    redirect(reschedulePath(id, date, "unavailable"));
  if (!access.session.capabilities.includes("appointments:reschedule"))
    redirect("/workspace?notice=appointments-access");
  const startTime = form.get("startTime");
  if (typeof startTime !== "string" || !bookingTimePattern.test(startTime))
    redirect(reschedulePath(id, date, "fields"));

  const response = await sessionApiRequest(
    `appointments/${id}/reschedule`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({ date, staffId, version, startTime }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=appointments-access");
  if (response?.status === 404) notFound();
  if (!response?.ok) {
    const error = await response?.json().catch(() => null);
    redirect(
      reschedulePath(
        id,
        date,
        rescheduleMessage(error?.code)
          ? error.code
          : response?.status === 400
            ? "fields"
            : "unavailable",
      ),
    );
  }

  revalidatePath(availabilityPath);
  revalidatePath(appointmentPath);
  redirect(`${appointmentPath}/${id}?rescheduled=1`);
}
