import { PGlite } from "@electric-sql/pglite";
import { prisma } from "../../lib/prisma";
import { ApiError } from "../../middleware/error";
import { logger } from "../../lib/logger";

const MAX_RETURNED_ROWS = 500;
const QUERY_TIMEOUT_MS = 8_000;
const INIT_TIMEOUT_MS = 12_000;
const MAX_WORKSPACES = Math.max(1, Math.min(15, Number(process.env.SQL_MAX_WORKSPACES || 4)));
const WORKSPACE_TTL_MS = 3 * 60_000;
const RSS_SOFT_LIMIT_BYTES = 420 * 1024 * 1024;

interface SqlWorkspaceEntry {
  key: string;
  userId: string;
  db: PGlite;
  lastUsedAt: number;
  running: boolean;
}

const workspaces = new Map<string, SqlWorkspaceEntry>();

// Defense-in-depth alongside full WASM isolation (no network, no OS, no production DATABASE_URL)
const BLOCKED_SQL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bCOPY\b[\s\S]*\bPROGRAM\b/i, reason: "COPY FROM/TO PROGRAM is disabled for security" },
  { pattern: /\bpg_read_file\b|\bpg_read_binary_file\b|\bpg_ls_dir\b|\bpg_stat_file\b/i, reason: "Filesystem access functions are disabled" },
  { pattern: /\bdblink\b|\bpostgres_fdw\b/i, reason: "External database connections are disabled" },
  { pattern: /\blo_import\b|\blo_export\b/i, reason: "Large object OS import/export is disabled" },
  { pattern: /\bpg_terminate_backend\b|\bpg_cancel_backend\b/i, reason: "Server backend control functions are disabled" },
  { pattern: /\bCREATE\s+EXTENSION\b/i, reason: "Creating arbitrary extensions is disabled in practice workspaces" },
];

function checkSqlSafety(sql: string) {
  for (const rule of BLOCKED_SQL_PATTERNS) {
    if (rule.pattern.test(sql)) {
      throw new ApiError(rule.reason, 403);
    }
  }
}

async function evictIfNeeded() {
  const now = Date.now();
  for (const [k, entry] of workspaces.entries()) {
    if (!entry.running && now - entry.lastUsedAt > WORKSPACE_TTL_MS) {
      workspaces.delete(k);
      await entry.db.close().catch(() => {});
    }
  }
  const rss = typeof process.memoryUsage === "function" ? process.memoryUsage().rss : 0;
  while (workspaces.size >= MAX_WORKSPACES || (rss > RSS_SOFT_LIMIT_BYTES && workspaces.size >= 1)) {
    const oldestKey = Array.from(workspaces.entries())
      .filter(([, e]) => !e.running)
      .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt)[0]?.[0];
    if (!oldestKey) break;
    const old = workspaces.get(oldestKey);
    workspaces.delete(oldestKey);
    await old?.db.close().catch(() => {});
  }
}

function makeWorkspaceKey(userId: string, workspaceKey?: string): string {
  const safe = String(workspaceKey || "default")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 48) || "default";
  return `${userId}::${safe}`;
}

async function getOrCreateWorkspace(userId: string, workspaceKey?: string): Promise<SqlWorkspaceEntry> {
  const key = makeWorkspaceKey(userId, workspaceKey);
  const existing = workspaces.get(key);
  if (existing) {
    existing.lastUsedAt = Date.now();
    return existing;
  }
  await evictIfNeeded();
  let db: PGlite;
  try {
    db = new PGlite();
    await withTimeout(db.waitReady, INIT_TIMEOUT_MS);
  } catch (err: any) {
    logger.warn("[SQL] Isolated PGlite initialization failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    throw new ApiError(
      "SQL sandbox is temporarily busy or initializing. Please retry in a few seconds.",
      503
    );
  }
  const entry: SqlWorkspaceEntry = {
    key,
    userId,
    db,
    lastUsedAt: Date.now(),
    running: false,
  };
  workspaces.set(key, entry);
  return entry;
}

export interface SqlResultSet {
  index: number;
  command: string;
  columns: Array<{ name: string; dataTypeID?: number }>;
  rows: Record<string, any>[];
  rowCount: number;
  affectedRows: number;
  truncated: boolean;
}

export interface SqlExecutionOutput {
  status: "SUCCESS" | "ERROR" | "TIMEOUT";
  durationMs: number;
  resultSets: SqlResultSet[];
  totalRowsReturned: number;
  totalRowsAffected: number;
  error: {
    message: string;
    code?: string;
    detail?: string;
    hint?: string;
    position?: string;
  } | null;
  engine: "PGLITE_POSTGRES_WASM_ISOLATED";
}

function serializeValue(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === "bigint") return val.toString();
  if (val instanceof Date) return val.toISOString();
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) return `<bytea ${val.length}B>`;
  if (typeof val === "object") return val;
  return val;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      reject(Object.assign(new Error(`Query exceeded timeout of ${ms}ms`), { isTimeout: true }));
    }, ms);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch((e) => {
        clearTimeout(t);
        reject(e);
      });
  });
}

function mapExecResults(raw: any[]): {
  resultSets: SqlResultSet[];
  totalRowsReturned: number;
  totalRowsAffected: number;
} {
  let totalRowsReturned = 0;
  let totalRowsAffected = 0;
  const resultSets: SqlResultSet[] = raw.map((res: any, idx: number) => {
    const rawRows: any[] = Array.isArray(res?.rows) ? res.rows : [];
    const truncated = rawRows.length > MAX_RETURNED_ROWS;
    const sliced = truncated ? rawRows.slice(0, MAX_RETURNED_ROWS) : rawRows;
    const fields: any[] = Array.isArray(res?.fields) ? res.fields : [];
    const columns = fields.map((f) => ({
      name: String(f.name || ""),
      dataTypeID: typeof f.dataTypeID === "number" ? f.dataTypeID : undefined,
    }));
    const rows = sliced.map((r) => {
      const clean: Record<string, any> = {};
      for (const k of Object.keys(r || {})) {
        clean[k] = serializeValue(r[k]);
      }
      return clean;
    });
    const affected = typeof res?.affectedRows === "number" ? res.affectedRows : 0;
    totalRowsReturned += rows.length;
    totalRowsAffected += affected;
    const inferredCmd = columns.length > 0 ? "SELECT" : affected > 0 ? "DML" : "STATEMENT";
    return {
      index: idx + 1,
      command: inferredCmd,
      columns,
      rows,
      rowCount: rawRows.length,
      affectedRows: affected,
      truncated,
    };
  });
  return { resultSets, totalRowsReturned, totalRowsAffected };
}

export async function executeSqlInWorkspace(
  userId: string,
  sql: string,
  workspaceKey?: string,
  options?: { recordHistory?: boolean; timeoutMs?: number }
): Promise<SqlExecutionOutput> {
  const trimmed = String(sql || "").trim();
  if (!trimmed) {
    throw new ApiError("SQL query cannot be empty", 400);
  }
  if (trimmed.length > 100_000) {
    throw new ApiError("SQL query exceeds maximum size (100 KB)", 400);
  }
  checkSqlSafety(trimmed);

  const entry = await getOrCreateWorkspace(userId, workspaceKey);
  if (entry.running) {
    throw new ApiError("Another query is already running in your SQL workspace. Please wait or stop it.", 429);
  }

  const startedAt = Date.now();
  const timeoutMs = Math.min(15_000, Math.max(1_000, options?.timeoutMs || QUERY_TIMEOUT_MS));
  entry.running = true;
  entry.lastUsedAt = startedAt;

  let output: SqlExecutionOutput;
  try {
    // Use PGlite's native PostgreSQL exec() parser — handles multi-statement scripts,
    // dollar-quoted functions, strings containing semicolons, CTEs, triggers, transactions!
    const rawResults = (await withTimeout(entry.db.exec(trimmed), timeoutMs)) as any[];
    const durationMs = Date.now() - startedAt;
    const mapped = mapExecResults(Array.isArray(rawResults) ? rawResults : []);
    output = {
      status: "SUCCESS",
      durationMs,
      ...mapped,
      error: null,
      engine: "PGLITE_POSTGRES_WASM_ISOLATED",
    };
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    const isTimeout = Boolean(err?.isTimeout);
    if (isTimeout) {
      // Evict hung workspace so future queries start clean
      workspaces.delete(entry.key);
      void entry.db.close().catch(() => {});
    }
    output = {
      status: isTimeout ? "TIMEOUT" : "ERROR",
      durationMs,
      resultSets: [],
      totalRowsReturned: 0,
      totalRowsAffected: 0,
      error: {
        message: err?.message || "SQL execution error",
        code: err?.code ? String(err.code) : undefined,
        detail: err?.detail ? String(err.detail) : undefined,
        hint: err?.hint ? String(err.hint) : undefined,
        position: err?.position ? String(err.position) : undefined,
      },
      engine: "PGLITE_POSTGRES_WASM_ISOLATED",
    };
  } finally {
    entry.running = false;
    entry.lastUsedAt = Date.now();
  }

  if (options?.recordHistory !== false) {
    void prisma.sqlQueryHistory
      .create({
        data: {
          userId,
          workspaceKey: String(workspaceKey || "default").slice(0, 48),
          sqlText: trimmed.slice(0, 20_000),
          status: output.status,
          durationMs: output.durationMs,
          rowsReturned: output.totalRowsReturned,
          rowsAffected: output.totalRowsAffected,
          errorMessage: output.error?.message?.slice(0, 500) || null,
        },
      })
      .catch((e) => logger.warn("[SQL] History persist skipped", { error: String(e) }));
  }

  return output;
}

export async function getSqlWorkspaceSchema(userId: string, workspaceKey?: string) {
  const entry = await getOrCreateWorkspace(userId, workspaceKey);
  entry.lastUsedAt = Date.now();

  const tablesRes = await entry.db.query(`
    SELECT table_name, table_type
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_type, table_name;
  `);

  const colsRes = await entry.db.query(`
    SELECT table_name, column_name, data_type, is_nullable, column_default, ordinal_position
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position;
  `);

  const pkRes = await entry.db.query(`
    SELECT tc.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public';
  `);

  const fkRes = await entry.db.query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public';
  `);

  const pkByTable = new Map<string, Set<string>>();
  for (const r of pkRes.rows as any[]) {
    const set = pkByTable.get(r.table_name) || new Set<string>();
    set.add(r.column_name);
    pkByTable.set(r.table_name, set);
  }
  const fkByTable = new Map<string, Array<{ column: string; referencesTable: string; referencesColumn: string }>>();
  for (const r of fkRes.rows as any[]) {
    const arr = fkByTable.get(r.table_name) || [];
    arr.push({
      column: r.column_name,
      referencesTable: r.foreign_table_name,
      referencesColumn: r.foreign_column_name,
    });
    fkByTable.set(r.table_name, arr);
  }

  const tables: Array<{
    name: string;
    type: "TABLE" | "VIEW";
    columns: Array<{
      name: string;
      dataType: string;
      nullable: boolean;
      defaultValue: string | null;
      isPrimaryKey: boolean;
    }>;
    foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
  }> = [];

  for (const t of tablesRes.rows as any[]) {
    const pks = pkByTable.get(t.table_name) || new Set<string>();
    const cols = (colsRes.rows as any[])
      .filter((c) => c.table_name === t.table_name)
      .map((c) => ({
        name: c.column_name,
        dataType: c.data_type,
        nullable: c.is_nullable === "YES",
        defaultValue: c.column_default || null,
        isPrimaryKey: pks.has(c.column_name),
      }));
    tables.push({
      name: t.table_name,
      type: t.table_type === "VIEW" ? "VIEW" : "TABLE",
      columns: cols,
      foreignKeys: fkByTable.get(t.table_name) || [],
    });
  }

  return {
    tables: tables.filter((t) => t.type === "TABLE"),
    views: tables.filter((t) => t.type === "VIEW"),
    engine: "PostgreSQL (Isolated WASM Sandbox)",
  };
}

export async function resetSqlWorkspace(userId: string, workspaceKey?: string) {
  const key = makeWorkspaceKey(userId, workspaceKey);
  const existing = workspaces.get(key);
  if (existing) {
    workspaces.delete(key);
    await existing.db.close().catch(() => {});
  }
  return { reset: true, workspaceKey: String(workspaceKey || "default") };
}

export async function getSqlQueryHistory(userId: string, workspaceKey?: string) {
  return prisma.sqlQueryHistory.findMany({
    where: {
      userId,
      ...(workspaceKey ? { workspaceKey } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

function normalizeRowsForComparison(rows: Record<string, any>[], ordered: boolean): string {
  const canonical = rows.map((r) => {
    const sortedEntries = Object.keys(r || {})
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map((k) => [k.toLowerCase(), serializeValue(r[k])]);
    return JSON.stringify(sortedEntries);
  });
  if (!ordered) canonical.sort();
  return JSON.stringify(canonical);
}

/**
 * Evaluates a SQL submission in a fresh isolated PostgreSQL sandbox.
 * Supports equivalent queries (result comparison, NOT string matching!),
 * ordered vs unordered result sets, and DDL/DML verification queries.
 */
export async function evaluateSqlSubmission(params: {
  schemaSql?: string;
  seedSql?: string;
  submittedSql: string;
  expectedRows?: Record<string, any>[];
  referenceSql?: string;
  verificationSql?: string;
  ordered?: boolean;
  maxMarks?: number;
  timeoutMs?: number;
}) {
  checkSqlSafety(params.submittedSql);
  const maxMarks = Number(params.maxMarks ?? 10);
  const timeoutMs = Math.min(10_000, Math.max(1_000, params.timeoutMs || 5_000));
  const ordered = Boolean(params.ordered);

  const runInSchema = async (db: PGlite, schemaName: string, sqlToRun: string) => {
    try {
      await db.exec(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE; CREATE SCHEMA "${schemaName}"; SET search_path TO "${schemaName}";`);
      if (params.schemaSql?.trim()) await withTimeout(db.exec(params.schemaSql), timeoutMs);
      if (params.seedSql?.trim()) await withTimeout(db.exec(params.seedSql), timeoutMs);
      const res = (await withTimeout(db.exec(sqlToRun), timeoutMs)) as any[];
      let finalRes =
        [...res].reverse().find((r) => Array.isArray(r?.fields) && r.fields.length > 0) ||
        res[res.length - 1];
      if (params.verificationSql?.trim()) {
        const vRes = (await withTimeout(db.exec(params.verificationSql), timeoutMs)) as any[];
        finalRes = vRes[vRes.length - 1];
      }
      return {
        ok: true,
        rows: (finalRes?.rows || []).map((r: any) => {
          const clean: Record<string, any> = {};
          for (const k of Object.keys(r || {})) clean[k] = serializeValue(r[k]);
          return clean;
        }),
        error: null as string | null,
      };
    } catch (err: any) {
      return { ok: false, rows: [], error: err?.message || "SQL evaluation error" };
    }
  };

  // Use a single ephemeral PGlite instance with separate schemas to halve memory & startup time
  const startedAt = Date.now();
  const evalDb = new PGlite();
  let actual: { ok: boolean; rows: Record<string, any>[]; error: string | null };
  let refResult: { ok: boolean; rows: Record<string, any>[]; error: string | null } | null = null;
  try {
    await evalDb.waitReady;
    actual = await runInSchema(evalDb, "student_eval", params.submittedSql);
    if (actual.ok && !params.expectedRows && params.referenceSql?.trim()) {
      refResult = await runInSchema(evalDb, "ref_eval", params.referenceSql);
    }
  } finally {
    await evalDb.close().catch(() => {});
  }
  const executionTimeMs = Date.now() - startedAt;

  if (!actual.ok) {
    return {
      passed: false,
      status: "RUNTIME_ERROR" as const,
      obtainedMarks: 0,
      maxMarks,
      executionTimeMs,
      error: actual.error,
      actualRowCount: 0,
    };
  }

  let expectedRows = params.expectedRows;
  if (!expectedRows && refResult) {
    if (!refResult.ok) {
      throw new ApiError("Reference SQL failed to execute during evaluation", 500);
    }
    expectedRows = refResult.rows;
  }

  if (!expectedRows) {
    return {
      passed: true,
      status: "ACCEPTED" as const,
      obtainedMarks: maxMarks,
      maxMarks,
      executionTimeMs,
      error: null,
      actualRowCount: actual.rows.length,
    };
  }

  const matched =
    normalizeRowsForComparison(actual.rows, ordered) ===
    normalizeRowsForComparison(expectedRows, ordered);

  return {
    passed: matched,
    status: matched ? ("ACCEPTED" as const) : ("WRONG_ANSWER" as const),
    obtainedMarks: matched ? maxMarks : 0,
    maxMarks,
    executionTimeMs,
    error: null,
    actualRowCount: actual.rows.length,
    expectedRowCount: expectedRows.length,
  };
}
