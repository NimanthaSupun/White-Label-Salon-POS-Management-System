"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { writeWorkspaceState } from "@/features/workspace/browser-state";
import {
  appointmentAvailabilityAccess,
  availabilityPath,
} from "./availability";
import {
  appointmentPath,
  bookingCustomerSearch,
  bookingDraftCookie,
  bookingError,
  bookingIdPattern,
  bookingPath,
  bookingSources,
  bookingTimePattern,
  bookingUrl,
  isBookingContext,
  type BookingContext,
  type BookingDraft,
  type BookingSource,
} from "./booking";

export async function searchBookingCustomers(
  context: BookingContext,
  form: FormData,
) {
  if (!isBookingContext(context)) redirect(availabilityPath);
  const access = await appointmentAvailabilityAccess();
  if (!access?.request.origin) redirect(bookingUrl(context, "session"));
  const input = form.get("q");
  const term =
    typeof input === "string" && !form.has("clear")
      ? Array.from(input.trim().replace(/[\p{Cc}\p{Cs}]/gu, ""))
          .slice(0, 80)
          .join("")
      : "";
  await writeWorkspaceState(
    bookingCustomerSearch,
    access.session.csrfToken,
    access.request.origin,
    term ? { key: bookingUrl(context), term } : null,
    bookingPath,
  );
  redirect(bookingUrl(context));
}

export async function createAppointment(
  context: BookingContext,
  expectedDurationMinutes: number,
  requestId: string,
  form: FormData,
) {
  if (!isBookingContext(context) || !bookingIdPattern.test(requestId))
    redirect(availabilityPath);
  const access = await appointmentAvailabilityAccess();
  if (!access?.request.origin) redirect(bookingUrl(context, "session"));
  if (!access.session.capabilities.includes("appointments:create"))
    redirect("/workspace?notice=availability-access");

  const startTime = form.get("startTime");
  const source = form.get("source");
  const notes = form.get("notes");
  const customer = form.get("customerId");
  if (
    typeof startTime !== "string" ||
    !bookingTimePattern.test(startTime) ||
    typeof source !== "string" ||
    !Object.hasOwn(bookingSources, source) ||
    typeof notes !== "string" ||
    notes.length > 500 ||
    typeof customer !== "string" ||
    (customer && !bookingIdPattern.test(customer))
  )
    redirect(bookingUrl(context, "fields"));

  const draft: BookingDraft = {
    key: bookingUrl(context),
    requestId,
    startTime,
    source: source as BookingSource,
    customerId: customer || null,
    notes,
  };
  const response = await sessionApiRequest("appointments", access.request, {
    method: "POST",
    body: JSON.stringify({
      ...context,
      startTime,
      source,
      notes,
      customerId: draft.customerId,
      requestId,
      expectedDurationMinutes,
    }),
    csrfToken: access.session.csrfToken,
  });
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=availability-access");
  const result = await response?.json().catch(() => null);
  if (
    response?.ok &&
    typeof result?.id === "string" &&
    bookingIdPattern.test(result.id)
  ) {
    await writeWorkspaceState(
      bookingDraftCookie,
      access.session.csrfToken,
      access.request.origin,
      null,
      bookingPath,
    );
    revalidatePath(availabilityPath);
    redirect(`${appointmentPath}/${result.id}`);
  }
  if (
    result?.code === "booking_request_used" &&
    typeof result.appointmentId === "string" &&
    bookingIdPattern.test(result.appointmentId)
  ) {
    redirect(`${appointmentPath}/${result.appointmentId}?alreadySaved=1`);
  }
  const error =
    typeof result?.code === "string" && bookingError(result.code)
      ? result.code
      : response?.status === 400
        ? "fields"
        : "save";
  await writeWorkspaceState(
    bookingDraftCookie,
    access.session.csrfToken,
    access.request.origin,
    draft,
    bookingPath,
  );
  redirect(bookingUrl(context, error));
}
