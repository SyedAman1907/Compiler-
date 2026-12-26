import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Editor from "@monaco-editor/react";
import {
  AlertCircle,
  Database,
  Download,
  History,
  KeyRound,
  Play,
  RefreshCw,
  RotateCcw,
  Table2,
  Trash2,
} from "lucide-react";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";

const SQL_DRAFT_KEY = "rgmcse-sql-workspace-draft-v1";
const STARTER_SQL = `-- Isolated PostgreSQL Practice Workspace (does not touch production DB)
CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  dept TEXT NOT NULL,
  score INT CHECK (score >= 0 AND score <= 100)
);

INSERT INTO students (name, dept, score) VALUES
  ('Ananya', 'CSE', 92),
  ('Ravi', 'CSE', 84),
  ('Meera', 'ECE', 89);

SELECT id, name, dept, score
FROM students
ORDER BY score DESC;
`;

interface SqlWorkspacePanelProps {
  themeMode: "light" | "dark";
  workspaceKey?: string;
}

export function SqlWorkspacePanel({ themeMode, workspaceKey = "default" }: SqlWorkspacePanelProps) {
  const [sql, setSql] = useState<string>(() => {
    try {
      return localStorage.getItem(`${SQL_DRAFT_KEY}:${workspaceKey}`) || STARTER_SQL;
    } catch {
      return STARTER_SQL;
    }
  });
  const [selectedText, setSelectedText] = useState<string>("");
  const [bottomTab, setBottomTab] = useState<"results" | "history">("results");
  const [result, setResult] = useState<any | null>(null);
  const [activeSetIdx, setActiveSetIdx] = useState(0);
  const [resultPage, setResultPage] = useState(1);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(`${SQL_DRAFT_KEY}:${workspaceKey}`, sql);
    } catch {}
  }, [sql, workspaceKey]);

  const schemaQuery = useQuery({
    queryKey: ["sql-schema", workspaceKey],
    queryFn: async () => (await api.get(`/compiler/sql/schema?workspaceKey=${encodeURIComponent(workspaceKey)}`)).data?.data,
  });

  const historyQuery = useQuery({
    queryKey: ["sql-history", workspaceKey],
    queryFn: async () => (await api.get(`/compiler/sql/history?workspaceKey=${encodeURIComponent(workspaceKey)}`)).data?.data || [],
    enabled: bottomTab === "history",
  });

  const execMut = useMutation({
    mutationFn: async (queryText: string) =>
      (await api.post("/compiler/sql/execute", { sql: queryText, workspaceKey })).data?.data,
    onSuccess: (data: any) => {
      setResult(data);
      const firstTableIdx = (data?.resultSets || []).findIndex((r: any) => r.columns?.length > 0);
      setActiveSetIdx(firstTableIdx >= 0 ? firstTableIdx : 0);
      setResultPage(1);
      setBottomTab("results");
      void schemaQuery.refetch();
      void historyQuery.refetch();
      if (data?.status === "SUCCESS") {
        toast.success(`Executed in ${data.durationMs}ms`);
      } else {
        toast.error(data?.error?.message || "SQL execution error");
      }
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to execute SQL");
    },
  });

  const resetMut = useMutation({
    mutationFn: async () => (await api.post("/compiler/sql/reset", { workspaceKey })).data?.data,
    onSuccess: () => {
      setResult(null);
      setConfirmReset(false);
      void schemaQuery.refetch();
      toast.success("Practice database reset cleanly");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to reset database"),
  });

  const activeSet = result?.resultSets?.[activeSetIdx] || null;
  const pageSize = 25;
  const totalRows = activeSet?.rows?.length || 0;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const pagedRows = activeSet?.rows?.slice((resultPage - 1) * pageSize, resultPage * pageSize) || [];

  function exportCsv() {
    if (!activeSet || !activeSet.columns?.length) return;
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = activeSet.columns.map((c: any) => esc(c.name)).join(",");
    const lines = activeSet.rows.map((r: any) =>
      activeSet.columns.map((c: any) => esc(r[c.name] === null ? "NULL" : r[c.name])).join(",")
    );
    const blob = new Blob([[header, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rgmcse_sql_result_${activeSet.index}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-full min-h-[600px] flex-1 overflow-hidden bg-[#FAF7F2] dark:bg-zinc-950 text-[#2D493B] dark:text-[#F3EADB]">
      {/* Left Database Explorer */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-[#2D493B]/15 bg-white dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-[#2D493B]/15 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <Database className="h-3.5 w-3.5 text-[#FF7F50]" />
            Database Explorer
          </div>
          <button
            type="button"
            onClick={() => void schemaQuery.refetch()}
            className="p-1 rounded hover:bg-[#F3EADB] dark:hover:bg-zinc-800"
            title="Refresh schema"
          >
            <RefreshCw className={`h-3 w-3 ${schemaQuery.isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="rounded-md bg-[#F3EADB]/60 dark:bg-zinc-800 px-2.5 py-1.5 text-[10px] font-medium">
            Isolated PostgreSQL Sandbox
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">
              Tables ({schemaQuery.data?.tables?.length || 0})
            </div>
            {(schemaQuery.data?.tables || []).length === 0 ? (
              <p className="text-[11px] opacity-60">No tables yet. Run CREATE TABLE to begin.</p>
            ) : (
              (schemaQuery.data?.tables || []).map((t: any) => (
                <div key={t.name} className="mb-2.5 rounded-md border border-[#2D493B]/10 p-2">
                  <div className="font-mono font-bold flex items-center gap-1 text-[11px]">
                    <Table2 className="h-3 w-3 text-[#2D493B] dark:text-[#FF7F50]" />
                    {t.name}
                  </div>
                  <div className="mt-1 space-y-0.5 pl-1">
                    {t.columns.map((c: any) => (
                      <div key={c.name} className="flex items-center justify-between text-[10px] font-mono opacity-80">
                        <span className="flex items-center gap-1 truncate">
                          {c.isPrimaryKey && <KeyRound className="h-2.5 w-2.5 text-amber-600" />}
                          {c.name}
                        </span>
                        <span className="opacity-60 ml-1">{c.dataType}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
          {(schemaQuery.data?.views || []).length > 0 && (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1">
                Views ({schemaQuery.data.views.length})
              </div>
              {schemaQuery.data.views.map((v: any) => (
                <div key={v.name} className="font-mono text-[11px] py-0.5">{v.name}</div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-[#2D493B]/15 p-2.5">
          {confirmReset ? (
            <div className="space-y-1.5 text-[11px]">
              <p className="font-semibold text-red-700">Reset isolated practice DB?</p>
              <div className="flex gap-1.5">
                <Button size="sm" variant="destructive" className="h-7 text-[11px] flex-1" disabled={resetMut.isPending} onClick={() => resetMut.mutate()}>
                  Confirm
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setConfirmReset(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="w-full h-8 text-xs" onClick={() => setConfirmReset(true)}>
              <RotateCcw className="h-3 w-3 mr-1.5" /> Reset Practice DB
            </Button>
          )}
        </div>
      </aside>

      {/* Main Editor + Results */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2D493B]/15 bg-white dark:bg-zinc-900 px-3 py-2">
          <div className="flex items-center gap-2">
            <Badge className="bg-[#2D493B] text-[#F3EADB] text-[10px]">SQL — PostgreSQL</Badge>
            <Button
              size="sm"
              disabled={execMut.isPending}
              onClick={() => execMut.mutate(sql)}
              className="h-8 bg-[#2D493B] text-[#F3EADB] hover:bg-[#2D493B]/90 text-xs"
            >
              <Play className="h-3.5 w-3.5 mr-1" /> Run Query
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={execMut.isPending || !selectedText.trim()}
              onClick={() => execMut.mutate(selectedText)}
              className="h-8 text-xs"
            >
              Run Selected
            </Button>
          </div>
          {result && (
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <Badge variant={result.status === "SUCCESS" ? "default" : "destructive"} className="text-[10px]">
                {result.status}
              </Badge>
              <span>{result.durationMs}ms</span>
              <span>• {result.totalRowsReturned} rows returned</span>
              {result.totalRowsAffected > 0 && <span>• {result.totalRowsAffected} affected</span>}
            </div>
          )}
        </div>

        {/* Monaco SQL Editor */}
        <div className="h-[52%] min-h-[240px] border-b border-[#2D493B]/15">
          <Editor
            height="100%"
            language="sql"
            theme={themeMode === "dark" ? "vs-dark" : "vs"}
            value={sql}
            onChange={(val) => setSql(val || "")}
            onMount={(editor) => {
              editor.onDidChangeCursorSelection(() => {
                const sel = editor.getSelection();
                const model = editor.getModel();
                if (sel && model && !sel.isEmpty()) {
                  setSelectedText(model.getValueInRange(sel));
                } else {
                  setSelectedText("");
                }
              });
            }}
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              wordWrap: "on",
              automaticLayout: true,
              scrollBeyondLastLine: false,
            }}
          />
        </div>

        {/* Results & History Pane */}
        <div className="flex-1 flex flex-col min-h-[200px] bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#2D493B]/15 px-3 py-1.5 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBottomTab("results")}
                className={`px-2.5 py-1 rounded font-semibold ${bottomTab === "results" ? "bg-[#2D493B] text-[#F3EADB]" : "opacity-75"}`}
              >
                Query Results
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("history")}
                className={`px-2.5 py-1 rounded font-semibold inline-flex items-center gap-1 ${bottomTab === "history" ? "bg-[#2D493B] text-[#F3EADB]" : "opacity-75"}`}
              >
                <History className="h-3 w-3" /> Query History
              </button>
            </div>
            {bottomTab === "results" && activeSet?.columns?.length > 0 && (
              <Button size="sm" variant="outline" onClick={exportCsv} className="h-7 text-[11px]">
                <Download className="h-3 w-3 mr-1" /> Export CSV
              </Button>
            )}
          </div>

          <div className="flex-1 overflow-auto p-3 text-xs">
            {bottomTab === "results" ? (
              !result ? (
                <div className="py-10 text-center opacity-65">Click <strong>Run Query</strong> to execute SQL in your isolated PostgreSQL sandbox.</div>
              ) : result.error ? (
                <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 p-3 space-y-1 text-red-800 dark:text-red-300">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4" />
                    PostgreSQL Error {result.error.code ? `(${result.error.code})` : ""}
                  </div>
                  <p className="font-mono text-[11px]">{result.error.message}</p>
                  {result.error.hint && <p className="text-[11px] opacity-80">Hint: {result.error.hint}</p>}
                </div>
              ) : (
                <div className="space-y-2">
                  {(result.resultSets || []).length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {result.resultSets.map((rs: any, idx: number) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setActiveSetIdx(idx);
                            setResultPage(1);
                          }}
                          className={`rounded px-2 py-0.5 text-[11px] font-mono border ${
                            activeSetIdx === idx ? "bg-[#FF7F50] text-white border-[#FF7F50]" : "border-[#2D493B]/20"
                          }`}
                        >
                          Set {rs.index}: {rs.columns?.length ? `${rs.rowCount} rows` : `${rs.affectedRows} affected`}
                        </button>
                      ))}
                    </div>
                  )}
                  {activeSet && activeSet.columns?.length > 0 ? (
                    <>
                      <div className="overflow-x-auto rounded border border-[#2D493B]/15">
                        <table className="w-full text-[11px] font-mono">
                          <thead className="bg-[#2D493B] text-[#F3EADB]">
                            <tr>
                              <th className="px-2 py-1.5 text-left w-10">#</th>
                              {activeSet.columns.map((c: any) => (
                                <th key={c.name} className="px-2.5 py-1.5 text-left whitespace-nowrap">{c.name}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {pagedRows.map((row: any, ri: number) => (
                              <tr key={ri} className="border-b border-[#2D493B]/10 hover:bg-[#F3EADB]/30 dark:hover:bg-zinc-800/50">
                                <td className="px-2 py-1 opacity-55">{(resultPage - 1) * pageSize + ri + 1}</td>
                                {activeSet.columns.map((c: any) => (
                                  <td key={c.name} className="px-2.5 py-1 whitespace-nowrap">
                                    {row[c.name] === null ? <span className="italic opacity-45">NULL</span> : String(row[c.name])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {totalPages > 1 && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span>Page {resultPage} / {totalPages} ({totalRows} rows)</span>
                          <div className="flex gap-1">
                            <Button size="sm" variant="outline" disabled={resultPage <= 1} onClick={() => setResultPage((p) => p - 1)} className="h-6 text-[10px]">Prev</Button>
                            <Button size="sm" variant="outline" disabled={resultPage >= totalPages} onClick={() => setResultPage((p) => p + 1)} className="h-6 text-[10px]">Next</Button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-emerald-900 dark:text-emerald-200 font-mono">
                      Statement completed successfully. Affected rows: {activeSet?.affectedRows ?? result.totalRowsAffected}.
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-1.5">
                {(historyQuery.data || []).length === 0 ? (
                  <p className="py-8 text-center opacity-60">No SQL queries executed yet.</p>
                ) : (
                  (historyQuery.data || []).map((h: any) => (
                    <div key={h.id} className="rounded border border-[#2D493B]/10 p-2 flex items-start justify-between gap-2">
                      <button type="button" onClick={() => { setSql(h.sqlText); setBottomTab("results"); }} className="text-left font-mono text-[11px] truncate flex-1 hover:text-[#FF7F50]">
                        {h.sqlText.slice(0, 140)}
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0 text-[10px]">
                        <Badge variant="outline">{h.status}</Badge>
                        <span>{h.durationMs}ms</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
