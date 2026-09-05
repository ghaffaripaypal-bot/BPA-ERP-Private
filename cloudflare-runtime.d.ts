import type * as WorkerRuntime from "./worker-configuration";
declare global {
  type D1Database = WorkerRuntime.D1Database;
  type D1PreparedStatement = WorkerRuntime.D1PreparedStatement;
  type R2Bucket = WorkerRuntime.R2Bucket;
  type R2Object = WorkerRuntime.R2Object;
  // Browser-compatible subset used by the ASSETS binding and vinext.
  type Fetcher = { fetch(request: Request): Promise<Response> };
  type ExecutionContext = WorkerRuntime.ExecutionContext;
  type ScheduledController = WorkerRuntime.ScheduledController;
}
