import "server-only";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export const availabilityPath = "/workspace/appointments/availability";

type AvailabilityOptions = {
  date: string;
  timezone: string;
  services: {
    id: string;
    name: string;
    code: string;
    durationMinutes: number;
  }[];
};

export type Availability = {
  date: string;
  timezone: string;
  service: { id: string; name: string; durationMinutes: number };
  status:
    | "hours_unset"
    | "closed"
    | "no_qualified_staff"
    | "no_windows"
    | "available";
  staff: {
    id: string;
    displayName: string;
    windows: { earliestStart: string; latestStart: string; endsBy: string }[];
  }[];
};

export async function appointmentAvailabilityAccess() {
  const request = await readSessionRequest();
  const session = await getStaffSession(request);
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "expired") redirect("/login?reason=expired");
  if (session.status === "unavailable") return null;
  if (!session.capabilities.includes("appointments:availability"))
    redirect("/workspace?notice=availability-access");
  return { request, session };
}

type Request = Awaited<ReturnType<typeof readSessionRequest>>;

async function readAvailability<T>(
  path:
    "appointments/availability/options" | `appointments/availability?${string}`,
  request: Request,
) {
  const response = await sessionApiRequest(path, request);
  if (response?.status === 401) redirect("/login?reason=expired");
  if (response?.status === 403)
    redirect("/workspace?notice=availability-access");
  if (response?.status === 404)
    return {
      status: "invalid",
      error: "Choose an active service from the catalog.",
    } as const;
  if (response?.status === 400) {
    const result = await response.json().catch(() => null);
    const error =
      result?.code === "availability_past"
        ? "Choose today or a future date."
        : "Choose a valid date and service.";
    return { status: "invalid", error } as const;
  }
  if (response?.ok) {
    try {
      return { status: "ready", data: (await response.json()) as T } as const;
    } catch {
      // Treat an incomplete response as unavailable.
    }
  }
  return { status: "unavailable" } as const;
}

export function getAvailabilityOptions(request: Request) {
  return readAvailability<AvailabilityOptions>(
    "appointments/availability/options",
    request,
  );
}

export function getAvailability(
  request: Request,
  date: string,
  serviceId: string,
) {
  return readAvailability<Availability>(
    `appointments/availability?${new URLSearchParams({ date, serviceId })}`,
    request,
  );
}
