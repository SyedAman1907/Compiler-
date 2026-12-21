import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MarkdownContent } from "@/components/MarkdownContent";
import { CheckCircle2, Eye, FlaskConical, Plus, Save, Send, Trash2 } from "lucide-react";

interface TestCaseDraft {
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  marks: number;
}

const LANGUAGES = ["PYTHON", "C", "CPP", "JAVA", "JAVASCRIPT"];
const ELIGIBILITIES = ["PRACTICE", "BATTLE", "CONTEST"];

export function ContributeQuestionPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const editId = searchParams.get("edit");

  const [questionId, setQuestionId] = useState<string | null>(editId);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [category, setCategory] = useState("Algorithms");
  const [difficulty, setDifficulty] = useState("MEDIUM");
  const [description, setDescription] = useState("");
  const [inputFormat, setInputFormat] = useState("");
  const [outputFormat, setOutputFormat] = useState("");
  const [constraints, setConstraints] = useState("");
  const [sampleInput, setSampleInput] = useState("");
  const [sampleOutput, setSampleOutput] = useState("");
  const [supportedLanguages, setSupportedLanguages] = useState<string[]>(["PYTHON", "C", "CPP", "JAVA", "JAVASCRIPT"]);
  const [suggestedTimeMinutes, setSuggestedTimeMinutes] = useState(30);
  const [maxMarks, setMaxMarks] = useState(10);
  const [usageEligibility, setUsageEligibility] = useState<string[]>(["PRACTICE", "BATTLE", "CONTEST"]);
  const [refLang, setRefLang] = useState("python");
  const [refCode, setRefCode] = useState("");
  const [originalityDeclared, setOriginalityDeclared] = useState(false);
  const [testCases, setTestCases] = useState<TestCaseDraft[]>([
    { input: "", expectedOutput: "", isHidden: false, marks: 5 },
    { input: "", expectedOutput: "", isHidden: true, marks: 5 },
  ]);
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [validationResult, setValidationResult] = useState<any>(null);
  const [duplicates, setDuplicates] = useState<any[]>([]);

  useEffect(() => {
    if (!editId) return;
    api
      .get("/community-questions/mine")
      .then((res) => {
        const list = res.data?.data?.questions || [];
        const q = list.find((x: any) => x.id === editId);
        if (!q) return;
        setQuestionId(q.id);
        setTitle(q.title || "");
        setTopic(q.topic || "");
        setCategory(q.category || "Algorithms");
        setDifficulty(q.difficulty || "MEDIUM");
        setDescription(q.description || "");
        setInputFormat(q.inputFormat || "");
        setOutputFormat(q.outputFormat || "");
        setConstraints(q.constraints || "");
        setSampleInput(q.sampleInput || "");
        setSampleOutput(q.sampleOutput || "");
        setSupportedLanguages(q.supportedLanguages || ["PYTHON"]);
        setSuggestedTimeMinutes(q.suggestedTimeMinutes || 30);
        setMaxMarks(Number(q.maxMarks ?? 10));
        setUsageEligibility(q.usageEligibility || ["PRACTICE", "BATTLE", "CONTEST"]);
        setOriginalityDeclared(Boolean(q.originalityDeclared));
        if (q.referenceSolution) {
          setRefLang(q.referenceSolution.language || "python");
          setRefCode(q.referenceSolution.code || "");
        }
        if (Array.isArray(q.testCases) && q.testCases.length > 0) {
          setTestCases(
            q.testCases.map((tc: any) => ({
              input: tc.input || "",
              expectedOutput: tc.expectedOutput || "",
              isHidden: Boolean(tc.isHidden),
              marks: Number(tc.marks || 5),
            }))
          );
        }
      })
      .catch(() => {});
  }, [editId]);

  function toggleArray(list: string[], item: string, setter: (next: string[]) => void) {
    if (list.includes(item)) setter(list.filter((x) => x !== item));
    else setter([...list, item]);
  }

  async function saveDraft(): Promise<string | null> {
    setBusy(true);
    try {
      const payload = {
        title,
        topic,
        category,
        difficulty,
        description,
        inputFormat,
        outputFormat,
        constraints,
        sampleInput,
        sampleOutput,
        supportedLanguages,
        suggestedTimeMinutes,
        maxMarks,
        usageEligibility,
        originalityDeclared,
        referenceSolution: { language: refLang, code: refCode },
        testCases,
      };
      if (questionId) {
        await api.put(`/community-questions/${questionId}`, payload);
        toast.success("Draft updated");
        return questionId;
      }
      const res = await api.post("/community-questions", payload);
      const q = res.data?.data?.question;
      setQuestionId(q.id);
      setDuplicates(res.data?.data?.duplicates || []);
      toast.success("Draft saved");
      return q.id;
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to save question");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleValidate() {
    const id = (await saveDraft()) || questionId;
    if (!id) return;
    setBusy(true);
    try {
      const res = await api.post(`/community-questions/${id}/validate`);
      setValidationResult(res.data?.data);
      if (res.data?.data?.valid) toast.success("Reference solution passed all test cases!");
      else toast.error("Reference solution failed some test cases.");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Validation failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit() {
    const id = (await saveDraft()) || questionId;
    if (!id) return;
    setBusy(true);
    try {
      const res = await api.post(`/community-questions/${id}/submit`);
      const st = res.data?.data?.question?.workflowStatus;
      toast.success(
        st === "PUBLISHED"
          ? "Question validated and published to Central Question Bank!"
          : "Question submitted for HOD review!"
      );
      if (user?.role === "STUDENT") navigate("/student/contributions");
      else if (user?.role === "FACULTY") navigate("/faculty/questions");
      else navigate("/admin/question-bank");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="rounded-xl border border-border bg-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/assets/branding/rgmcet-logo.jpg"
            alt="RGMCET Logo"
            className="h-10 w-10 rounded-md object-contain bg-white p-0.5 border border-border"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Contribute Question</h1>
            <p className="text-xs text-muted-foreground">
              {user?.role === "STUDENT"
                ? "Submitted questions are validated via E2B and reviewed by the HOD before publication (+20 pts on approval)."
                : "Validated faculty/HOD questions publish directly to the Central Community Question Bank."}
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setShowPreview((p) => !p)}>
          <Eye className="h-3.5 w-3.5 mr-1.5" />
          {showPreview ? "Edit Mode" : "Markdown Preview"}
        </Button>
      </div>

      {duplicates.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-semibold">Potential Duplicate Question Alert:</p>
          <ul className="list-disc pl-4 mt-1">
            {duplicates.map((d) => (
              <li key={d.id}>
                {d.title} ({Math.round(d.similarity * 100)}% match • {d.workflowStatus})
              </li>
            ))}
          </ul>
        </div>
      )}

      {showPreview ? (
        <div className="rounded-xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">{title || "Untitled Question"}</h2>
            <div className="flex items-center gap-2">
              <Badge variant="outline">{difficulty}</Badge>
              <Badge variant="secondary">{maxMarks} pts</Badge>
            </div>
          </div>
          <MarkdownContent text={description} />
          {inputFormat && (
            <div>
              <h3 className="text-xs font-bold uppercase text-muted-foreground">Input Format</h3>
              <MarkdownContent text={inputFormat} />
            </div>
          )}
          {outputFormat && (
            <div>
              <h3 className="text-xs font-bold uppercase text-muted-foreground">Output Format</h3>
              <MarkdownContent text={outputFormat} />
            </div>
          )}
          {constraints && (
            <div>
              <h3 className="text-xs font-bold uppercase text-muted-foreground">Constraints</h3>
              <MarkdownContent text={constraints} />
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold">Question Title *</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Subarray Sum Divisible by K"
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Difficulty *</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-semibold">Topic</label>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Arrays / Graphs / DP"
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Category</label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Algorithms"
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Suggested Time (min)</label>
              <input
                type="number"
                value={suggestedTimeMinutes}
                onChange={(e) => setSuggestedTimeMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Points / Marks</label>
              <input
                type="number"
                value={maxMarks}
                onChange={(e) => setMaxMarks(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold">Problem Statement (Markdown supported) *</label>
            <textarea
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write the problem statement using Markdown..."
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold">Input Format</label>
              <textarea
                rows={2}
                value={inputFormat}
                onChange={(e) => setInputFormat(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Output Format</label>
              <textarea
                rows={2}
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Constraints</label>
              <textarea
                rows={2}
                value={constraints}
                onChange={(e) => setConstraints(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold">Sample Input</label>
              <textarea
                rows={2}
                value={sampleInput}
                onChange={(e) => setSampleInput(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-semibold">Sample Expected Output</label>
              <textarea
                rows={2}
                value={sampleOutput}
                onChange={(e) => setSampleOutput(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          {/* Supported Languages & Eligibility */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold block mb-1.5">Supported Languages</label>
              <div className="flex flex-wrap gap-2">
                {LANGUAGES.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => toggleArray(supportedLanguages, l, setSupportedLanguages)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      supportedLanguages.includes(l)
                        ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1.5">Usage Eligibility</label>
              <div className="flex flex-wrap gap-2">
                {ELIGIBILITIES.map((el) => (
                  <button
                    key={el}
                    type="button"
                    onClick={() => toggleArray(usageEligibility, el, setUsageEligibility)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                      usageEligibility.includes(el)
                        ? "border-orange-600 bg-orange-50 text-orange-900"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {el}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Test Cases */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">Public & Hidden Test Cases</label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setTestCases((prev) => [...prev, { input: "", expectedOutput: "", isHidden: true, marks: 5 }])
                }
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Add Test Case
              </Button>
            </div>
            <div className="space-y-2">
              {testCases.map((tc, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-lg border border-border p-2.5">
                  <textarea
                    rows={2}
                    placeholder="Input"
                    value={tc.input}
                    onChange={(e) => {
                      const next = [...testCases];
                      next[idx].input = e.target.value;
                      setTestCases(next);
                    }}
                    className="md:col-span-4 rounded border border-input bg-background p-2 text-xs font-mono"
                  />
                  <textarea
                    rows={2}
                    placeholder="Expected Output"
                    value={tc.expectedOutput}
                    onChange={(e) => {
                      const next = [...testCases];
                      next[idx].expectedOutput = e.target.value;
                      setTestCases(next);
                    }}
                    className="md:col-span-4 rounded border border-input bg-background p-2 text-xs font-mono"
                  />
                  <div className="md:col-span-4 flex items-center justify-between gap-2 text-xs">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={tc.isHidden}
                        onChange={(e) => {
                          const next = [...testCases];
                          next[idx].isHidden = e.target.checked;
                          setTestCases(next);
                        }}
                      />
                      Hidden
                    </label>
                    <input
                      type="number"
                      value={tc.marks}
                      onChange={(e) => {
                        const next = [...testCases];
                        next[idx].marks = Number(e.target.value);
                        setTestCases(next);
                      }}
                      className="w-16 rounded border border-input bg-background px-2 py-1 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={testCases.length <= 1}
                      onClick={() => setTestCases((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Private Reference Solution */}
          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">
                Private Reference Solution (Verified via E2B, never exposed to students) *
              </label>
              <select
                value={refLang}
                onChange={(e) => setRefLang(e.target.value)}
                className="rounded border border-input bg-background px-2 py-1 text-xs"
              >
                <option value="python">Python 3</option>
                <option value="c">C (GCC)</option>
                <option value="c++">C++ 17</option>
                <option value="java">Java 21</option>
                <option value="javascript">JavaScript</option>
              </select>
            </div>
            <textarea
              rows={6}
              value={refCode}
              onChange={(e) => setRefCode(e.target.value)}
              placeholder="Paste your verified working solution here..."
              className="w-full rounded-md border border-input bg-background p-2.5 text-xs font-mono"
            />
            {validationResult && (
              <div className="text-xs flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${validationResult.valid ? "text-emerald-600" : "text-destructive"}`} />
                <span>
                  E2B Validation: {validationResult.passedCount}/{validationResult.totalCount} test cases passed.
                </span>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={originalityDeclared}
              onChange={(e) => setOriginalityDeclared(e.target.checked)}
            />
            <span>
              I declare that this problem and reference solution are my original work or properly authored for RGMCSE academic use.
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void saveDraft()}>
              <Save className="h-3.5 w-3.5 mr-1.5" /> Save Draft
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void handleValidate()}>
              <FlaskConical className="h-3.5 w-3.5 mr-1.5" /> Validate with E2B
            </Button>
            <Button type="button" variant="orange" disabled={busy} onClick={() => void handleSubmit()}>
              <Send className="h-3.5 w-3.5 mr-1.5" />
              {user?.role === "STUDENT" ? "Submit for HOD Review" : "Validate & Publish"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
