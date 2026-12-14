import "server-only";

import { randomUUID } from "node:crypto";
import {
  readWorkspaceState,
  writeWorkspaceState,
} from "@/features/workspace/browser-state";
import { suppliersPath, type SupplierFields } from "./suppliers";

const contactCookie = "supplier_contact_draft";
const addressCookie = "supplier_address_draft";

type Draft = {
  path: string;
  revision: string | null;
  fields: SupplierFields;
  requestId?: string;
};
type ContactDraft = Omit<Draft, "fields"> & {
  stamp: string;
  fields: Omit<SupplierFields, "address">;
};
type AddressDraft = { stamp: string; value: string };

function boundText(value: string, limit: number) {
  return Array.from(value.replace(/[\p{Cc}\p{Cs}]/gu, ""))
    .slice(0, limit)
    .join("");
}

export async function writeSupplierDraft(
  token: string,
  origin: string,
  draft: Draft | null,
) {
  if (!draft) {
    await writeWorkspaceState(
      contactCookie,
      token,
      origin,
      null,
      suppliersPath,
    );
    await writeWorkspaceState(
      addressCookie,
      token,
      origin,
      null,
      suppliersPath,
    );
    return;
  }

  // Two cookies fit the maximum Unicode contact details and multiline address.
  const stamp = randomUUID();
  const { name, phone, email, address } = draft.fields;
  const contact = {
    path: draft.path,
    revision: draft.revision,
    requestId: draft.requestId,
    stamp,
    fields: {
      name: boundText(name, 160),
      phone: boundText(phone, 32),
      email: boundText(email, 254),
    },
  } satisfies ContactDraft;
  const addressText = Array.from(
    address
      .replace(/\r\n?/g, "\n")
      .replace(/[\p{Cc}\p{Cs}]/gu, (character) =>
        character === "\n" ? "\n" : "",
      ),
  )
    .slice(0, 500)
    .join("");
  await writeWorkspaceState(
    contactCookie,
    token,
    origin,
    contact,
    suppliersPath,
  );
  await writeWorkspaceState(
    addressCookie,
    token,
    origin,
    { stamp, value: addressText } satisfies AddressDraft,
    suppliersPath,
  );
}

export async function readSupplierDraft(
  token: string,
  path: string,
): Promise<(Draft & { stamp: string }) | null> {
  const [contact, address] = await Promise.all([
    readWorkspaceState<ContactDraft>(contactCookie, token),
    readWorkspaceState<AddressDraft>(addressCookie, token),
  ]);
  if (contact?.path !== path) return null;
  return {
    path,
    stamp: contact.stamp,
    revision: contact.revision,
    requestId: contact.requestId,
    fields: {
      ...contact.fields,
      address: address?.stamp === contact.stamp ? address.value : "",
    },
  };
}
