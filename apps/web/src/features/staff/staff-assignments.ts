export type StaffServiceOption = {
  id: string;
  name: string;
  code: string;
  categoryName: string;
  serviceActive: boolean;
};

export type StaffServiceAssignments = {
  available: StaffServiceOption[];
  assignments: (StaffServiceOption & { active: boolean; revision: string })[];
};

const errors: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Try again.",
  fields: "Choose a service and try again.",
  missing: "This staff profile or service is no longer available.",
  unavailable:
    "Couldn’t confirm the change. Check the assignments before trying again.",
  staff_archived: "This staff profile is archived.",
  staff_assignment_stale:
    "The assignment changed. Review the latest status before trying again.",
  staff_service_inactive:
    "Activate the service in the catalog before assigning it.",
};

export function staffAssignmentError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(errors, code)
    ? errors[code]
    : undefined;
}
