import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  FeedbackComment,
  ProjectRecord,
  RevisionRecord,
} from "@webmorph/shared-schema";

export interface SupabaseStoreStatus {
  configured: boolean;
  url?: string;
  tablesReady: boolean;
  message: string;
}

export class SupabaseRepository {
  readonly client: SupabaseClient | null;
  readonly url: string | undefined;

  constructor(options: { url?: string; key?: string } = {}) {
    const url =
      options.url ??
      process.env["SUPABASE_URL"] ??
      process.env["NEXT_PUBLIC_SUPABASE_URL"];
    const key =
      options.key ??
      process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
      process.env["SUPABASE_PUBLISHABLE_KEY"] ??
      process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];

    this.url = url;
    this.client =
      url && key
        ? createClient(url, key, {
            auth: { persistSession: false, autoRefreshToken: false },
          })
        : null;
  }

  get isConfigured(): boolean {
    return this.client !== null;
  }

  async checkStatus(): Promise<SupabaseStoreStatus> {
    if (!this.client) {
      return {
        configured: false,
        tablesReady: false,
        message: "Supabase env vars not set; using in-memory store.",
      };
    }
    const { error } = await this.client.from("projects").select("id").limit(1);
    if (error) {
      return {
        configured: true,
        url: this.url,
        tablesReady: false,
        message: `Connected to Supabase (${this.url}), but tables need migration: ${error.message}. Run apps/api/supabase/migrations/0001_webmorph_init.sql in Supabase SQL Editor.`,
      };
    }
    return {
      configured: true,
      url: this.url,
      tablesReady: true,
      message: `Connected to Supabase (${this.url}) with BrightAnts AI schema ready.`,
    };
  }

  async listProjects(): Promise<ProjectRecord[] | null> {
    if (!this.client) return null;
    const { data, error } = await this.client
      .from("projects")
      .select("*")
      .order("updated_at", { ascending: false });
    if (error || !data) return null;
    return data.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      origin: String(r.origin),
      baseUrl: String(r.base_url),
      archived: Boolean(r.archived),
      localProjectPath: r.local_project_path ? String(r.local_project_path) : undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  async upsertProject(project: ProjectRecord): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client.from("projects").upsert({
      id: project.id,
      name: project.name,
      origin: project.origin,
      base_url: project.baseUrl,
      archived: project.archived,
      local_project_path: project.localProjectPath ?? null,
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    });
    return !error;
  }

  async deleteProject(projectId: string): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client.from("projects").delete().eq("id", projectId);
    return !error;
  }

  async listRevisions(projectId: string): Promise<RevisionRecord[] | null> {
    if (!this.client) return null;
    const { data, error } = await this.client
      .from("revisions")
      .select("*")
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false });
    if (error || !data) return null;
    return data.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      pageId: String(r.page_id),
      name: String(r.name),
      notes: String(r.notes ?? ""),
      status: r.status as RevisionRecord["status"],
      transactions: Array.isArray(r.transactions) ? r.transactions : [],
      beforeScreenshotUrl: r.before_screenshot_url ? String(r.before_screenshot_url) : undefined,
      afterScreenshotUrl: r.after_screenshot_url ? String(r.after_screenshot_url) : undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  async upsertRevision(rev: RevisionRecord): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client.from("revisions").upsert({
      id: rev.id,
      project_id: rev.projectId,
      page_id: rev.pageId,
      name: rev.name,
      notes: rev.notes,
      status: rev.status,
      transactions: rev.transactions,
      before_screenshot_url: rev.beforeScreenshotUrl ?? null,
      after_screenshot_url: rev.afterScreenshotUrl ?? null,
      created_at: rev.createdAt,
      updated_at: rev.updatedAt,
    });
    return !error;
  }

  async listComments(projectId: string): Promise<FeedbackComment[] | null> {
    if (!this.client) return null;
    const { data, error } = await this.client
      .from("comments")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true });
    if (error || !data) return null;
    return data.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      pageUrl: String(r.page_url),
      revisionId: r.revision_id ? String(r.revision_id) : undefined,
      scope: r.scope as FeedbackComment["scope"],
      targetSelector: r.target_selector ? String(r.target_selector) : undefined,
      targetEditorId: r.target_editor_id ? String(r.target_editor_id) : undefined,
      author: String(r.author),
      body: String(r.body),
      status: r.status as FeedbackComment["status"],
      screenshotDataUrl: r.screenshot_data_url ? String(r.screenshot_data_url) : undefined,
      annotations: Array.isArray(r.annotations) ? r.annotations : [],
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  async upsertComment(comment: FeedbackComment): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client.from("comments").upsert({
      id: comment.id,
      project_id: comment.projectId,
      page_url: comment.pageUrl,
      revision_id: comment.revisionId ?? null,
      scope: comment.scope,
      target_selector: comment.targetSelector ?? null,
      target_editor_id: comment.targetEditorId ?? null,
      author: comment.author,
      body: comment.body,
      status: comment.status,
      screenshot_data_url: comment.screenshotDataUrl ?? null,
      annotations: comment.annotations,
      created_at: comment.createdAt,
      updated_at: comment.updatedAt,
    });
    return !error;
  }

  async logAiUsage(entry: {
    id: string;
    provider: string;
    model: string;
    estimatedInputTokens?: number;
    durationMs: number;
    status: string;
    createdAt: number;
  }): Promise<void> {
    if (!this.client) return;
    await this.client
      .from("ai_usage_logs")
      .insert({
        id: entry.id,
        provider: entry.provider,
        model: entry.model,
        estimated_input_tokens: entry.estimatedInputTokens ?? 0,
        duration_ms: entry.durationMs,
        status: entry.status,
        created_at: entry.createdAt,
      })
      .then(() => {});
  }
}
