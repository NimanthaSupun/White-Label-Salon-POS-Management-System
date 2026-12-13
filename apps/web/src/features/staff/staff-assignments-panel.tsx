import Link from "next/link";
import {
  AssignStaffService,
  ChangeStaffAssignment,
} from "./staff-assignment-forms";
import {
  staffAssignmentError,
  type StaffServiceAssignments,
} from "./staff-assignments";
import { staffPath } from "./staff";

const notices: Readonly<Record<string, string>> = {
  assigned: "Service assigned.",
  deactivated: "Service assignment deactivated.",
  reactivated: "Service assignment reactivated.",
};

export function StaffAssignmentsPanel({
  staffId,
  archived,
  canTakeBookings,
  data,
  notice,
  errorCode,
}: {
  staffId: string;
  archived: boolean;
  canTakeBookings: boolean;
  data?: StaffServiceAssignments;
  notice: unknown;
  errorCode: unknown;
}) {
  const error = staffAssignmentError(errorCode);
  const saved =
    typeof notice === "string" && Object.hasOwn(notices, notice)
      ? notices[notice]
      : undefined;
  return (
    <section
      className="workspace-panel staff-account staff-details"
      id="assigned-services"
      aria-labelledby="staff-assignments-heading"
    >
      <h2 id="staff-assignments-heading">Assigned services</h2>
      {error && (
        <p className="workspace-notice workspace-error" role="alert">
          {error}
        </p>
      )}
      {saved && data && (
        <p className="workspace-notice" role="status">
          {saved}
        </p>
      )}
      {data ? (
        <>
          {!archived && !canTakeBookings && (
            <p className="staff-account-help">
              Enable <strong>Can take bookings</strong> above when this staff
              member is ready to accept bookings.
            </p>
          )}
          {data.assignments.length ? (
            <ul className="staff-assignment-list">
              {data.assignments.map((assignment) => (
                <li key={assignment.id}>
                  <div className="staff-identity">
                    <strong>{assignment.name}</strong>
                    <span>
                      {assignment.categoryName} · {assignment.code}
                    </span>
                    <span>
                      {!assignment.active
                        ? "Assignment inactive"
                        : assignment.serviceActive
                          ? "Assigned"
                          : "Service inactive"}
                    </span>
                  </div>
                  {!archived &&
                    (assignment.active || assignment.serviceActive) && (
                      <ChangeStaffAssignment
                        staffId={staffId}
                        assignment={assignment}
                      />
                    )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="staff-account-help">No services assigned yet.</p>
          )}
          {!archived &&
            (data.available.length ? (
              <AssignStaffService staffId={staffId} services={data.available} />
            ) : (
              <p className="staff-account-help">
                No additional active services are available to assign.{" "}
                <Link href="/workspace/catalog" className="staff-link">
                  View service catalog
                </Link>
              </p>
            ))}
        </>
      ) : (
        <div>
          <p role="alert">Service assignments are temporarily unavailable.</p>
          <Link
            className="staff-link"
            href={`${staffPath}/${staffId}#assigned-services`}
          >
            Try again
          </Link>
        </div>
      )}
    </section>
  );
}
