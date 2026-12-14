"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { availabilityPath } from "./availability";
import { appointmentPath, bookingIdPattern } from "./booking";
import { calendarAccess, type AppointmentStatus } from "./calendar";

export async function changeAppointmentStatus(
  id: string,
  expectedStatus: AppointmentStatus,
  status: AppointmentStatus,
  form: FormData,
) {
  if (!bookingIdPattern.test(id)) notFound();
  const path = `${appointmentPath}/${id}` as const;
  const access = await calendarAccess();
  if (!access?.request.origin) redirect(`${path}?status=session`);
  if (
    !access.session.capabilities.includes("appointments:update-status") ||
    (status === "CANCELLED" &&
      !access.session.capabilities.includes("appointments:cancel"))
  )
    redirect(`${path}?status=permission`);

  const response = await sessionApiRequest(
    `appointments/${id}/status`,
    access.request,
    {
      method: "POST",
      body: JSON.stringify({
        expectedStatus,
        status,
        reason: status === "CANCELLED" ? form.get("reason") : undefined,
      }),
      csrfToken: access.session.csrfToken,
    },
  );
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403) redirect(`${path}?status=permission`);
  if (response?.status === 404) notFound();
  if (response?.status === 400) redirect(`${path}?status=invalid`);
  if (response?.status === 409) redirect(`${path}?status=changed`);
  if (!response?.ok) redirect(`${path}?status=unavailable`);

  revalidatePath(appointmentPath);
  revalidatePath(availabilityPath);
  redirect(`${path}?status=updated`);
}
