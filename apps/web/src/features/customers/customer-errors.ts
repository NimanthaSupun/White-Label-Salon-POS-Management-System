const messages: Readonly<Record<string, string>> = {
  session: "Couldn’t verify your session. Please try again.",
  fields:
    "Enter a customer name and check any phone number or email you entered.",
  stale:
    "This profile changed since you opened it. Review the latest details before saving.",
  save: "Couldn’t save the customer profile. Check the details before trying again.",
  missing: "This customer profile is no longer available.",
  "archive-access": "Only the salon owner can archive customer profiles.",
  archive:
    "Couldn’t archive this customer. Check the profile before trying again.",
};

export function customerError(value: unknown) {
  return typeof value === "string" && Object.hasOwn(messages, value)
    ? messages[value]
    : undefined;
}
