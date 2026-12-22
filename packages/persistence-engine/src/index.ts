import Dexie, { type Table } from "dexie";
import {
  PROJECT_FORMAT_VERSION,
  ProjectExportBundleSchema,
  type FeedbackComment,
  type FeedbackStatus,
  type PageRecord,
  type PatchTransaction,
  type PersistenceScope,
  type ProjectExportBundle,
  type ProjectRecord,
  type RevisionRecord,
} from "@webmorph/shared-schema";
import { createId } from "@webmorph/utils";

export class WebMorphDatabase extends Dexie {
  projects!: Table<ProjectRecord, string>;
  pages!: Table<PageRecord, string>;
  revisions!: Table<RevisionRecord, string>;
  comments!: Table<FeedbackComment, string>;

  constructor(name = "WebMorphAIDB") {
    super(name);
    this.version(1).stores({
      projects: "id, origin, archived, updatedAt",
      pages: "id, projectId, url, pathname, scope, updatedAt",
      revisions: "id, projectId, pageId, status, updatedAt",
      comments: "id, projectId, pageUrl, revisionId, status, createdAt",
    });
  }
}

export function normalizeUrlKey(rawUrl: string): { origin: string; pathname: string; full: string } {
  try {
    const parsed = new URL(rawUrl);
    return {
      origin: parsed.origin,
      pathname: parsed.pathname.replace(/\/+$/, "") || "/",
      full: `${parsed.origin}${parsed.pathname.replace(/\/+$/, "") || "/"}`,
    };
  } catch {
    return { origin: "local", pathname: "/", full: rawUrl };
  }
}

export class PersistenceEngine {
  readonly db: WebMorphDatabase;

  constructor(dbName = "WebMorphAIDB") {
    this.db = new WebMorphDatabase(dbName);
  }

  async createProject(input: {
    name: string;
    url: string;
    localProjectPath?: string;
  }): Promise<ProjectRecord> {
    const now = Date.now();
    const norm = normalizeUrlKey(input.url);
    const project: ProjectRecord = {
      id: createId("proj"),
      name: input.name.trim(),
      origin: norm.origin,
      baseUrl: input.url,
      archived: false,
      localProjectPath: input.localProjectPath,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.projects.put(project);
    return project;
  }

  async listProjects(includeArchived = false): Promise<ProjectRecord[]> {
    const all = await this.db.projects.orderBy("updatedAt").reverse().toArray();
    return includeArchived ? all : all.filter((p) => !p.archived);
  }

  async renameProject(projectId: string, name: string): Promise<void> {
    await this.db.projects.update(projectId, { name: name.trim(), updatedAt: Date.now() });
  }

  async archiveProject(projectId: string, archived = true): Promise<void> {
    await this.db.projects.update(projectId, { archived, updatedAt: Date.now() });
  }

  async deleteProject(projectId: string): Promise<void> {
    await this.db.transaction(
      "rw",
      this.db.projects,
      this.db.pages,
      this.db.revisions,
      this.db.comments,
      async () => {
        await this.db.comments.where("projectId").equals(projectId).delete();
        await this.db.revisions.where("projectId").equals(projectId).delete();
        await this.db.pages.where("projectId").equals(projectId).delete();
        await this.db.projects.delete(projectId);
      },
    );
  }

  async ensurePage(input: {
    projectId: string;
    url: string;
    title: string;
    scope?: PersistenceScope;
  }): Promise<PageRecord> {
    const norm = normalizeUrlKey(input.url);
    const existing = await this.db.pages
      .where("projectId")
      .equals(input.projectId)
      .filter((p) => normalizeUrlKey(p.url).full === norm.full)
      .first();
    if (existing) return existing;

    const page: PageRecord = {
      id: createId("page"),
      projectId: input.projectId,
      url: input.url,
      pathname: norm.pathname,
      title: input.title || norm.pathname,
      scope: input.scope ?? "page",
      autoRestore: true,
      updatedAt: Date.now(),
    };
    await this.db.pages.put(page);
    return page;
  }

  async createRevision(input: {
    projectId: string;
    pageId: string;
    name: string;
    notes?: string;
    transactions: PatchTransaction[];
  }): Promise<RevisionRecord> {
    const now = Date.now();
    const rev: RevisionRecord = {
      id: createId("rev"),
      projectId: input.projectId,
      pageId: input.pageId,
      name: input.name,
      notes: input.notes ?? "",
      status: "pending",
      transactions: input.transactions,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.revisions.put(rev);
    await this.db.pages.update(input.pageId, { activeRevisionId: rev.id, updatedAt: now });
    await this.db.projects.update(input.projectId, { updatedAt: now });
    return rev;
  }

  async duplicateRevision(revisionId: string, newName?: string): Promise<RevisionRecord | null> {
    const src = await this.db.revisions.get(revisionId);
    if (!src) return null;
    return this.createRevision({
      projectId: src.projectId,
      pageId: src.pageId,
      name: newName ?? `${src.name} (Copy)`,
      notes: src.notes,
      transactions: structuredClone(src.transactions),
    });
  }

  async updateRevisionStatus(revisionId: string, status: FeedbackStatus, notes?: string): Promise<void> {
    await this.db.revisions.update(revisionId, {
      status,
      ...(notes !== undefined ? { notes } : {}),
      updatedAt: Date.now(),
    });
  }

  async listRevisionsForPage(pageId: string): Promise<RevisionRecord[]> {
    return this.db.revisions.where("pageId").equals(pageId).reverse().sortBy("updatedAt");
  }

  /**
   * Finds saved revisions matching the current page URL strictly according to scope.
   * Never applies saved changes to unrelated origins or pages.
   */
  async findRestorableRevisionForUrl(url: string): Promise<{
    project: ProjectRecord;
    page: PageRecord;
    revision: RevisionRecord;
  } | null> {
    const norm = normalizeUrlKey(url);
    const projects = await this.db.projects.where("origin").equals(norm.origin).toArray();
    const activeProjects = projects.filter((p) => !p.archived);

    for (const project of activeProjects) {
      const pages = await this.db.pages.where("projectId").equals(project.id).toArray();
      // Exact page match takes priority over domain-scoped fallback
      const exactPage = pages.find(
        (p) => p.autoRestore && p.scope === "page" && normalizeUrlKey(p.url).full === norm.full,
      );
      const domainPage = pages.find((p) => p.autoRestore && p.scope === "domain");
      const matchedPage = exactPage ?? domainPage;

      if (matchedPage?.activeRevisionId) {
        const rev = await this.db.revisions.get(matchedPage.activeRevisionId);
        if (rev) return { project, page: matchedPage, revision: rev };
      }
    }
    return null;
  }

  async addComment(input: Omit<FeedbackComment, "id" | "createdAt" | "updatedAt">): Promise<FeedbackComment> {
    const now = Date.now();
    const comment: FeedbackComment = {
      ...input,
      id: createId("cmt"),
      createdAt: now,
      updatedAt: now,
    };
    await this.db.comments.put(comment);
    return comment;
  }

  async listComments(projectId: string): Promise<FeedbackComment[]> {
    return this.db.comments.where("projectId").equals(projectId).sortBy("createdAt");
  }

  async updateCommentStatus(commentId: string, status: FeedbackStatus): Promise<void> {
    await this.db.comments.update(commentId, { status, updatedAt: Date.now() });
  }

  async exportProjectBundle(projectId: string): Promise<ProjectExportBundle | null> {
    const project = await this.db.projects.get(projectId);
    if (!project) return null;
    const [pages, revisions, comments] = await Promise.all([
      this.db.pages.where("projectId").equals(projectId).toArray(),
      this.db.revisions.where("projectId").equals(projectId).toArray(),
      this.db.comments.where("projectId").equals(projectId).toArray(),
    ]);
    return {
      formatVersion: PROJECT_FORMAT_VERSION,
      exportedAt: Date.now(),
      project,
      pages,
      revisions,
      comments,
    };
  }

  async importProjectBundle(rawBundle: unknown): Promise<ProjectRecord> {
    const parsed = ProjectExportBundleSchema.parse(rawBundle);
    // Future migrations would transform parsed.formatVersion < PROJECT_FORMAT_VERSION here
    await this.db.transaction(
      "rw",
      this.db.projects,
      this.db.pages,
      this.db.revisions,
      this.db.comments,
      async () => {
        await this.db.projects.put(parsed.project);
        if (parsed.pages.length) await this.db.pages.bulkPut(parsed.pages);
        if (parsed.revisions.length) await this.db.revisions.bulkPut(parsed.revisions);
        if (parsed.comments.length) await this.db.comments.bulkPut(parsed.comments);
      },
    );
    return parsed.project;
  }

  async clearAll(): Promise<void> {
    await this.db.transaction(
      "rw",
      this.db.projects,
      this.db.pages,
      this.db.revisions,
      this.db.comments,
      async () => {
        await this.db.comments.clear();
        await this.db.revisions.clear();
        await this.db.pages.clear();
        await this.db.projects.clear();
      },
    );
  }
}
