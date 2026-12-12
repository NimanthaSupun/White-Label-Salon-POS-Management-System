export const staffPath = "/workspace/staff";
export const staffIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  archivedAt: string | null;
};

export type StaffProfile = StaffSummary & {
  phone: string | null;
  hiredOn: string | null;
  revision: string;
  hasLogin: boolean;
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
