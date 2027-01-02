import Link from "next/link";
import { redirect } from "next/navigation";
import { sessionApiRequest } from "@/features/auth/session";
import { staffAccess } from "./staff-access";
import { staffPath, type StaffProfile } from "./staff";

export const gradePath = `${staffPath}/grades` as const;
export type Grade = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  revision: string;
  members: number;
  rules: number;
};
type Change =
  | { action: "create" }
  | {
      action: "edit" | "archive" | "restore" | "assign";
      id: string;
      revision: string;
    };

async function save(change: Change, form: FormData) {
  "use server";
  const access = await staffAccess();
  const path =
    change.action === "assign" ? staffPath + "/" + change.id : gradePath;
  const go = (result: string) =>
    redirect(
      path +
        "?gradeResult=" +
        result +
        (change.action === "assign" ? "#grade" : ""),
    );
  if (!access) return go("unavailable");
  const data =
    change.action === "create" || change.action === "edit"
      ? { name: form.get("name"), description: form.get("description") }
      : {};
  const [gradeId, gradeRevision] = String(form.get("grade") ?? "").split("|");
  const response = await sessionApiRequest(
    change.action === "create"
      ? "commissions/grades"
      : change.action === "assign"
        ? `commissions/grades/assign/${change.id}`
        : `commissions/grades/${change.id}/${change.action}`,
    access.request,
    {
      method: "POST",
      csrfToken: access.session.csrfToken,
      body: JSON.stringify({
        ...data,
        ...(change.action === "create" ? {} : { revision: change.revision }),
        ...(change.action === "assign"
          ? { gradeId: gradeId || null, gradeRevision }
          : {}),
      }),
    },
  );
  if (response?.ok) return go("saved");
  if (response?.status === 409) {
    const error = await response.json().catch(() => null);
    return go(
      error?.code === "duplicate"
        ? "duplicate"
        : error?.code === "assigned"
          ? "assigned"
          : "stale",
    );
  }
  return go(response?.status === 400 ? "invalid" : "unavailable");
}

export function GradeNotice({ result }: { result: unknown }) {
  const errors = {
    saved: "Grade saved.",
    assigned:
      "Move all active employees to another grade or clear their grade first.",
    duplicate: "This name already exists. Check archived grades too.",
    invalid: "Check the grade details or choose a different grade.",
    stale:
      "The employee or grade changed. Review the latest details before saving again.",
    unavailable:
      "Could not confirm the change. Check the current grade before retrying.",
  };
  if (typeof result !== "string" || !Object.hasOwn(errors, result)) return null;
  return (
    <p
      className="workspace-notice"
      role={result === "saved" ? "status" : "alert"}
    >
      {errors[result as keyof typeof errors]}
    </p>
  );
}

export function GradeEditor({ grade }: { grade?: Grade }) {
  return (
    <form
      className="grid gap-3"
      action={save.bind(
        null,
        grade
          ? { action: "edit", id: grade.id, revision: grade.revision }
          : { action: "create" },
      )}
    >
      <label className="workspace-field">
        Grade name
        <input
          name="name"
          required
          maxLength={100}
          defaultValue={grade?.name}
          placeholder="Senior stylist"
        />
      </label>
      <label className="workspace-field">
        Description (optional)
        <input
          name="description"
          maxLength={500}
          defaultValue={grade?.description ?? ""}
        />
      </label>
      <button className="workspace-primary justify-self-start">
        {grade ? "Save grade" : "Add grade"}
      </button>
    </form>
  );
}

export function GradeRow({ grade }: { grade: Grade }) {
  return (
    <article className="workspace-panel workspace-editor grid gap-3 [overflow-wrap:anywhere]">
      <h3>{grade.name}</h3>
      {grade.description && <p>{grade.description}</p>}
      <p>
        Active staff · {grade.members} &nbsp; Rule versions · {grade.rules}
      </p>
      {!grade.archived && (
        <details>
          <summary className="cursor-pointer">Edit grade</summary>
          <GradeEditor grade={grade} />
        </details>
      )}
      {grade.members > 0 && !grade.archived ? (
        <p>Reassign staff before archiving.</p>
      ) : (
        <details>
          <summary className="cursor-pointer">
            {grade.archived ? "Restore grade" : "Archive grade"}
          </summary>
          <p>
            {grade.archived
              ? "Existing rules can apply again when staff are assigned."
              : "This hides the grade from new assignments and rule choices. Past earnings stay unchanged."}
          </p>
          <form
            action={save.bind(null, {
              id: grade.id,
              revision: grade.revision,
              action: grade.archived ? "restore" : "archive",
            })}
          >
            <button className="workspace-sign-out">
              {grade.archived ? "Confirm restore" : "Confirm archive"}
            </button>
          </form>
        </details>
      )}
    </article>
  );
}

export function StaffGrade({
  profile,
  grades,
  result,
}: {
  profile: StaffProfile;
  grades?: Grade[];
  result: unknown;
}) {
  const active = grades?.filter((g) => !g.archived);
  const current = active?.find((g) => g.id === profile.grade?.id);
  const option = (g: Grade) => g.id + "|" + g.revision;
  return (
    <section
      id="grade"
      className="workspace-panel workspace-editor staff-details grid gap-3"
    >
      <h2>Commission grade</h2>
      <GradeNotice result={result} />
      <p>Current grade · {profile.grade?.name ?? "No grade"}</p>
      {!profile.archivedAt &&
        (!active ? (
          <p role="alert">Grade selection unavailable. Reload to try again.</p>
        ) : (
          active.length > 0 && (
            <form
              className="grid gap-3"
              action={save.bind(null, {
                action: "assign",
                id: profile.id,
                revision: profile.revision,
              })}
            >
              <label className="workspace-field">
                Staff grade
                <select
                  name="grade"
                  key={profile.revision}
                  defaultValue={current ? option(current) : ""}
                >
                  <option value="">No grade</option>
                  {active.map((g) => (
                    <option key={g.id} value={option(g)}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Applies when a sale posts, including open drafts. Past
                commissions and sign-in permissions stay unchanged.
              </p>
              <button className="workspace-primary justify-self-start">
                Save staff grade
              </button>
            </form>
          )
        ))}
      <Link className="staff-link" href={gradePath}>
        Manage grades
      </Link>
    </section>
  );
}
