"use server";
import { redirect } from "next/navigation";
import {
  getStaffSession,
  readSessionRequest,
  sessionApiRequest,
} from "@/features/auth/session";

export async function save(
  op:
    | "category"
    | "draft"
    | "reject"
    | "post"
    | "reverse"
    | "receipt"
    | "open"
    | "movements"
    | "close",
  id: string,
  revision: number,
  requestId: string,
  data: FormData,
) {
  const req = await readSessionRequest(),
    session = await getStaffSession(req);
  if (session.status !== "ready") redirect("/login");
  if (!session.capabilities.includes("finance:manage")) redirect("/workspace");
  if (id && !/^[a-f0-9-]{36}$/.test(id)) redirect("/workspace/finance");
  const view =
    op === "category"
      ? "categories"
      : ["open", "movements", "close"].includes(op)
        ? "drawer"
        : "expenses";
  const path = "/workspace/finance?view=" + view;
  const back = path + (view === "expenses" && id ? "&id=" + id : "");
  let endpoint: Parameters<typeof sessionApiRequest>[0];
  let body: string | FormData;
  const json = (...keys: string[]) =>
    JSON.stringify({
      ...Object.fromEntries(keys.map((k) => [k, data.get(k)])),
      requestId,
      ...(id && op !== "movements" ? { revision } : {}),
      ...(op === "category" && id ? { active: data.has("active") } : {}),
      ...(["post", "reject", "reverse", "close"].includes(op)
        ? { confirmed: data.has("confirmed") }
        : {}),
      ...(op === "post" ? { allowDuplicate: data.has("allowDuplicate") } : {}),
    });
  switch (op) {
    case "category":
      endpoint = id ? `expense-categories/${id}` : "expense-categories";
      body = json("name");
      break;
    case "draft":
      endpoint = id ? `expenses/${id}` : "expenses";
      body = json(
        "categoryId",
        "paidOn",
        "method",
        "amount",
        "description",
        "reference",
      );
      break;
    case "receipt": {
      endpoint = `expenses/${id}/receipt`;
      const file = data.get("receipt");
      if (!(file instanceof File) || file.size > 800 * 1024)
        redirect(back + "&result=image");
      body = new FormData();
      body.set("requestId", requestId);
      body.set("revision", String(revision));
      body.set("receipt", file);
      break;
    }
    case "reject":
      endpoint = `expenses/${id}/reject`;
      body = json("reason");
      break;
    case "post":
    case "reverse":
      endpoint = `expenses/${id}/${op}`;
      body = op === "post" ? json("source") : json("source", "reason");
      break;
    case "open":
      endpoint = "cash-sessions";
      body = json("opening");
      break;
    case "movements":
      endpoint = `cash-sessions/${id}/movements`;
      body = json("kind", "amount", "reason");
      break;
    case "close":
      endpoint = `cash-sessions/${id}/close`;
      body = json("counted", "notes");
      break;
    default:
      redirect(path);
  }
  const res = await sessionApiRequest(endpoint, req, {
    method: id && (op === "category" || op === "draft") ? "PATCH" : "POST",
    body,
    csrfToken: session.csrfToken,
  });
  if (!res || res.status >= 500) redirect(back + "&result=unknown");
  const result = await res.json().catch(() => null);
  if (!res.ok)
    redirect(
      back +
        "&result=" +
        (res.status === 409
          ? encodeURIComponent(result?.code ?? "stale")
          : op === "receipt"
            ? "image"
            : "invalid"),
    );
  redirect(
    path + (view === "expenses" ? "&id=" + result.id : "") + "&result=saved",
  );
}
