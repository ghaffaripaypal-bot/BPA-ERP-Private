export function mergeChatMessages<T extends { id: string; createdAt: string }>(current: T[], incoming: T[]): T[];
