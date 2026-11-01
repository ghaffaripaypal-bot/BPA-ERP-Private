export const QA_ROLE_TITLE: string;
export function isQaOwner(user: { id: string; roleTitle: string } | null | undefined): boolean;
export function isQcInspector(user: { id: string; roleTitle: string } | null | undefined): boolean;
