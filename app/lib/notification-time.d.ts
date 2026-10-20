export function notificationTimestamp(value:unknown):number|null;
export function formatNotificationDateTime(value:unknown):string;
export function sortNotificationsNewestFirst<T extends {id?:unknown;createdAt?:unknown}>(notices:readonly T[]):T[];
