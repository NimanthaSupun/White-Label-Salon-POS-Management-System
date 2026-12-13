"use client";

import { useFormStatus } from "react-dom";
import { saveStaffAssignment } from "./staff-assignment-actions";
import type { StaffServiceOption } from "./staff-assignments";

export function AssignStaffService({
  staffId,
  services,
}: {
  staffId: string;
  services: StaffServiceOption[];
}) {
  return (
    <form
      className="staff-assignment-add"
      action={saveStaffAssignment.bind(null, staffId, null, null, true)}
    >
      <div className="workspace-field">
        <label htmlFor="staff-assignment-service">Service</label>
        <select
          id="staff-assignment-service"
          name="serviceId"
          defaultValue=""
          required
        >
          <option value="">Choose a service</option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.name} · {service.code} · {service.categoryName}
            </option>
          ))}
        </select>
      </div>
      <AssignmentButton label="Assign service" className="workspace-primary" />
    </form>
  );
}

export function ChangeStaffAssignment({
  staffId,
  assignment,
}: {
  staffId: string;
  assignment: StaffServiceOption & { active: boolean; revision: string };
}) {
  const label = assignment.active ? "Deactivate" : "Reactivate";
  return (
    <form
      action={saveStaffAssignment.bind(
        null,
        staffId,
        assignment.id,
        assignment.revision,
        !assignment.active,
      )}
    >
      <AssignmentButton
        label={label}
        className="workspace-sign-out"
        accessibleLabel={`${label} assignment for ${assignment.name}`}
      />
    </form>
  );
}

function AssignmentButton({
  className,
  label,
  accessibleLabel,
}: {
  className: string;
  label: string;
  accessibleLabel?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      aria-label={accessibleLabel}
    >
      {pending ? "Saving…" : label}
    </button>
  );
}
