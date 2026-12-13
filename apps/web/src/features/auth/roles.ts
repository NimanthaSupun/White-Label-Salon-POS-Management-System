export const roleLabels: Readonly<Record<string, string>> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  RECEPTIONIST: "Receptionist",
  STYLIST: "Stylist",
};

export const staffAccountRoles = [
  "MANAGER",
  "RECEPTIONIST",
  "STYLIST",
] as const;
export type StaffAccountRole = (typeof staffAccountRoles)[number];

export function isStaffAccountRole(value: unknown): value is StaffAccountRole {
  return staffAccountRoles.some((role) => role === value);
}
