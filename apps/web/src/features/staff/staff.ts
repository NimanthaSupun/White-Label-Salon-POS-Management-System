export const staffPath = "/workspace/staff";
export const staffIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const passwordErrors = {
  short: "Use at least 15 characters for the password.",
  long: "The password is too long. Use at most 1,024 bytes.",
  mismatch: "The passwords don’t match.",
  reuse: "Choose a password different from the current one.",
  session: "Couldn’t verify your session. Please try again.",
  forbidden: "You don’t have permission to reset this password.",
  missing: "This sign-in account is no longer available.",
  stale:
    "The sign-in account changed. Reload the profile before resetting the password.",
  invalid: "Check the new password and try again.",
  unavailable:
    "Couldn’t confirm the password reset. Check the account before trying again.",
};

export type StaffPasswordError = keyof typeof passwordErrors;

export function staffPasswordError(code: unknown): string | undefined {
  if (typeof code === "string" && Object.hasOwn(passwordErrors, code))
    return passwordErrors[code as StaffPasswordError];
}

export type StaffFields = {
  displayName: string;
  employeeCode: string;
  phone: string;
  hiredOn: string;
  canTakeBookings: boolean;
};

export type StaffSummary = Pick<
  StaffFields,
  "displayName" | "employeeCode" | "canTakeBookings"
> & {
  id: string;
  grade: { id: string; name: string } | null;
  archivedAt: string | null;
};

export type StaffProfile = StaffSummary & {
  phone: string | null;
  hiredOn: string | null;
  revision: string;
  hasLogin: boolean;
  account: {
    email: string;
    role: string;
    enabled: boolean;
    revision: string;
  } | null;
};

export type StaffList = {
  items: StaffSummary[];
  page: number;
  hasNext: boolean;
};

export type StaffFormState = {
  error?: string;
  fields?: StaffFields;
};
