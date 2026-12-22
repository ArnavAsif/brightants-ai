import { pgTable, text, boolean, bigint, jsonb, integer } from "drizzle-orm/pg-core";

export const projectsTable = pgTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  origin: text("origin").notNull(),
  baseUrl: text("base_url").notNull(),
  archived: boolean("archived").notNull().default(false),
  localProjectPath: text("local_project_path"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const revisionsTable = pgTable("revisions", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  pageId: text("page_id").notNull(),
  name: text("name").notNull(),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull().default("pending"),
  transactions: jsonb("transactions").notNull().default([]),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const commentsTable = pgTable("comments", {
  id: text("id").primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectsTable.id, { onDelete: "cascade" }),
  pageUrl: text("page_url").notNull(),
  revisionId: text("revision_id"),
  scope: text("scope").notNull(),
  targetSelector: text("target_selector"),
  author: text("author").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("pending"),
  annotations: jsonb("annotations").notNull().default([]),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const aiUsageLogsTable = pgTable("ai_usage_logs", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  estimatedInputTokens: integer("estimated_input_tokens").notNull().default(0),
  durationMs: integer("duration_ms").notNull().default(0),
  status: text("status").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});
