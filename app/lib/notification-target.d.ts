export function purchaseRecordIdFromNotificationKey(dedupeKey: unknown, userId: unknown): string;
export function transferRecordIdFromNotificationKey(dedupeKey:unknown,userId:unknown):string;
export function cleanroomRequestIdFromNotificationKey(dedupeKey:unknown):string;
export function qualityReleaseIdFromNotificationKey(dedupeKey:unknown,userId:unknown):string;
export function assignmentRecordIdFromNotificationKey(dedupeKey:unknown,userId:unknown):string;
export function hrReviewNotificationTarget(dedupeKey:unknown,userId:unknown):{id:string;section:'work'|'leaves'}|null;
