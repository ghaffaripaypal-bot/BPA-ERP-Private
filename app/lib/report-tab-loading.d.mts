export function createReportTabLoader(): {
 clear(): void;
 load<T>(owner: string, url: string, request: () => Promise<T>): Promise<T>;
 prefetch<T>(owner: string, url: string, request: (signal: AbortSignal) => Promise<T>): Promise<void>;
};
