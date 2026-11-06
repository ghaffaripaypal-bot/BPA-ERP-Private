export type JsonRequestOptions = RequestInit & {fetcher?: typeof fetch; timeoutMs?: number};
export function requestJson<T = unknown>(url: RequestInfo | URL, options?: JsonRequestOptions): Promise<T>;
