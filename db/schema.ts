import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const moduleRecords = sqliteTable("module_records", {
  id: text("id").primaryKey(),
  workDate: text("work_date").notNull(),
  operatorUserId: text("operator_user_id").notNull().default(""),
  operatorName: text("operator_name").notNull(),
  shift: text("shift").notNull().default("1"),
  moduleName: text("module_name").notNull(),
  productName: text("product_name").notNull(),
  workOrder: text("work_order").notNull(),
  totalCount: integer("total_count").notNull(),
  healthyCount: integer("healthy_count").notNull(),
  repairedCount: integer("repaired_count").notNull().default(0),
  scrapCount: integer("scrap_count").notNull().default(0),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  actualMinutes: integer("actual_minutes").notNull(),
  downtimeMinutes: integer("downtime_minutes").notNull().default(0),
  downtimeReason: text("downtime_reason").notNull().default(""),
  scrapDetails: text("scrap_details").notNull().default("[]"),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("idx_module_records_work_date").on(table.workDate, table.createdAt),
]);

export const factoryUsers = sqliteTable("factory_users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  roleTitle: text("role_title").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
