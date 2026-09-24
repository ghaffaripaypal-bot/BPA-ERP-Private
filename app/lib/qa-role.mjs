export const QA_ROLE_TITLE = "ممیز جامع سامانه";

// The audit role is deliberately limited to the system owner's account.
// A matching role title on another account must never grant broad access.
export function isQaOwner(user) {
  return user?.id === "usr-milad-zamani" && user?.roleTitle === QA_ROLE_TITLE;
}

export function isQcInspector(user) {
  return Boolean(user?.roleTitle?.includes("QC") || isQaOwner(user));
}
