"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { io, Socket } from "socket.io-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import {
  Clock,
  Users,
  Trophy,
  ShieldAlert,
  RefreshCw,
  Send,
  Timer,
  Zap,
  Eye,
  EyeOff,
} from "lucide-react";
import { CodeEditorPane } from "@/features/student/compiler/CodeEditorPane";

export function BattleWorkspace() {
  const { battleId } = useParams();
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [battle, setBattle] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [mySubmission, setMySubmission] = useState<any>(null);
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("PYTHON");
  const [running, setRunning] = useState(false);
  const [consoleOutput, setConsoleOutput] = useState("");
  const [showOpponentCode, setShowOpponentCode] = useState(false);
  const [timer, setTimer] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const LANGUAGES = [
    { id: "PYTHON", label: "Python 3", ext: "py" },
    { id: "CPP", label: "C++ 17", ext: "cpp" },
    { id: "C", label: "C (GCC)", ext: "c" },
    { id: "JAVA", label: "Java 21", ext: "java" },
    { id: "JAVASCRIPT", label: "JavaScript", ext: "js" },
  ] as const;

  const fetchBattle = async () => {
    if (!battleId) return;
    try {
      const res = await api.get(`/battles/${battleId}`);
      const data = res.data.data;
      setBattle(data);
      setParticipants(data.participants || []);
      if (data.status === "STARTED" || data.status === "LIVE") {
        const endTime = data.startedAt
          ? new Date(data.startedAt).getTime() + (data.timeLimitMinutes || 30) * 60000
          : 0;
        startTimer(endTime);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load battle");
    }
  };

  const startTimer = (endTime: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const remaining = Math.max(0, endTime - Date.now());
      setTimer(Math.floor(remaining / 1000));
      if (remaining <= 0) {
        clearInterval(timerRef.current!);
        timerRef.current = null;
        toast.error("Battle time expired");
      }
    }, 1000);
  };

  useEffect(() => {
    if (!user || !battleId || socket) return;
    const s = io(import.meta.env.VITE_SOCKET_URL || "/", {
      auth: { token },
      transports: ["websocket", "polling"],
    });
    s.on("connect", () => {
      setSocket(s);
      s.emit("join:battle", battleId);
    });
    s.on("disconnect", () => setSocket(null));
    s.on("battle:progress", (data: any) => {
      setParticipants((prev) =>
        prev.map((p) =>
          p.userId === data.userId
            ? { ...p, score: data.score, problemsSolved: data.problemsSolved }
            : p
        )
      );
    });
    s.on("battle:completed", (data: any) => {
      toast.success("Battle completed");
      navigate(`/battles/${battleId}/results`);
    });
    return () => {
      s.emit("leave:battle", battleId);
      s.disconnect();
    };
  }, [user, token, battleId]);

  const handleCodeChange = (next: string) => {
    setCode(next);
  };

  const handleSubmitBattle = async () => {
    if (!battleId) return;
    setRunning(true);
    try {
      const res = await api.post("/battles/submit", {
        battleId,
        problemId: battle?.problemId || "",
        language,
        code,
      });
      setMySubmission(res.data.data);
      toast.success("Battle submission queued");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Submission failed");
    } finally {
      setRunning(false);
    }
  };

  const handleSendStdin = async (input: string) => {
    if (!socket || !mySubmission?.submissionId) return;
    try {
      await api.post(`/compiler/interactive/${mySubmission.submissionId}/stdin`, {
        input,
      });
    } catch {}
  };

  if (!user) return <div className="p-4">Authentication required</div>;
  if (!battle) return <div className="p-4 flex items-center justify-center">Loading battle...</div>;

  const isParticipant = participants.some((p) => p.userId === user.id);
  const isOpponent = participants.find((p) => p.userId !== user.id);
  const myParticipant = participants.find((p) => p.userId === user.id);
  const remainingMinutes = Math.floor(timer / 60);
  const remainingSeconds = timer % 60;

  const battleStatus = battle.status;
  const canCode = battleStatus === "STARTED" || battleStatus === "LIVE";
  const isFinished = battleStatus === "COMPLETED" || battleStatus === "DRAW" || battleStatus === "FORFEITED";

  return (
    <div className="p-4 h-full flex flex-col gap-4">
      {/* Battle Header */}
      <Card className="h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex flex-col">
            <CardTitle className="text-sm font-semibold">{battle.title}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {battle.description || "No description"} • {battle.type}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Timer className="h-4 w-4" />
            <span className="font-mono text-sm">
              {String(remainingMinutes).padStart(2, "0")}:{String(remainingSeconds).padStart(2, "0")}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Badge variant={canCode ? "default" : "secondary"}>
            {battleStatus}
          </Badge>
          {canCode && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowOpponentCode(!showOpponentCode)}
              disabled={isFinished}
            >
              {showOpponentCode ? <EyeOff className="h-3 w-3 mr-1" /> : <Eye className="h-3 w-3 mr-1" />}
              Opponent Code
            </Button>
          )}
        </div>
      </Card>

      {/* Main Battle Area: Split Screen */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 h-[calc(100vh-10rem)] overflow-hidden">
        {/* Left: My Editor */}
        <div className="flex-1 flex flex-col gap-2">
          <Card className="flex-1 flex flex-col border-l-4 border-[#FF6D24]">
            <CardHeader className="flex items-center justify-between pb-2">
              <div className="flex items-center gap-2">
                <Users className="h-3 w-3" />
                <span className="text-sm font-medium">You ({user.fullName || user.email})</span>
                <Badge variant={myParticipant?.isWinner ? "success" : "default"} size="sm">
                  {myParticipant?.isWinner ? "Winning" : "Active"}
                </Badge>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <span className="font-mono">Score: {myParticipant?.score || 0}</span>
                <Separator orientation="vertical" className="h-4" />
                <span className="font-mono">Solved: {myParticipant?.problemsSolved || 0}</span>
              </div>
            </CardHeader>
            <CardContent className="flex-1 p-0 overflow-hidden flex flex-col">
              <div className="flex-1 min-h-0 flex flex-col">
                <CodeEditorPane
                  modelPath={`file:///battle/${battleId}/${user.id}/${language}.${LANGUAGES.find((l) => l.id === language)?.ext || "py"}`}
                  language={language}
                  value={code}
                  onChange={handleCodeChange}
                  themeMode="dark"
                  fontSize={14}
                  wordWrap={true}
                  readOnly={!canCode || isFinished}
                  onRunShortcut={() => {}}
                  onSaveShortcut={() => {}}
                />
                <div className="border-t p-2 bg-muted/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-muted-foreground">Language</label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as any)}
                      className="text-xs input input-bordered w-24"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    onClick={handleSubmitBattle}
                    disabled={!canCode || running || !code.trim() || isFinished}
                    className="bg-dark-espresso text-white px-3 py-1 text-xs"
                  >
                    {running ? (
                      <RefreshCw className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <Send className="h-3 w-3 mr-1" />
                    )}
                    Submit
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Opponent & Console */}
        <div className="w-96 flex flex-col gap-2">
          {/* Opponent Info */}
          <Card className="h-32 flex flex-col">
            <CardHeader>
              <CardTitle className="text-sm">Opponent</CardTitle>
            </CardHeader>
            <CardContent className="flex-1 flex items-center justify-between p-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-medium">
                    {isOpponent?.user?.fullName || isOpponent?.user?.registrationNumber || "Unknown"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Rating: {isOpponent?.user?.registrationNumber || "N/A"}
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs">
                  <span className="font-mono">Score: {isOpponent?.score || 0}</span>
                  <Separator orientation="vertical" className="h-4" />
                  <span className="font-mono">Solved: {isOpponent?.problemsSolved || 0}</span>
                </div>
              </div>
              {isFinished && myParticipant && isOpponent && (
                <div className="mt-2 p-2 rounded bg-muted/50 text-center">
                  <span className={`text-xs font-bold ${myParticipant.score > isOpponent.score ? "text-green-600" : myParticipant.score < isOpponent.score ? "text-red-600" : "text-yellow-600"}`}>
                    {myParticipant.score > isOpponent.score ? "You Win!" : myParticipant.score < isOpponent.score ? "You Lose!" : "Draw!"}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Console */}
          <Card className="flex-1 flex flex-col border-l-4 border-blue-500">
            <CardHeader className="flex items-center justify-between pb-2">
              <CardTitle className="text-sm">Battle Console</CardTitle>
              <Badge variant="secondary" size="sm">Live</Badge>
            </CardHeader>
            <CardContent className="flex-1 p-0 overflow-hidden flex flex-col">
              <div className="flex-1 min-h-0 bg-[#0f172a] p-3 overflow-y-auto font-mono text-xs text-[#e2e8f0] space-y-1">
                {consoleOutput.split("\n").filter(Boolean).map((line, i) => (
                  <div key={i} className="whitespace-pre break-all">
                    {line}
                  </div>
                ))}
                {running && <div className="text-[#FF6D24]">Executing...</div>}
              </div>
              <div className="border-t p-2 bg-[#0f172a] flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Stdin..."
                  className="bg-[#0f172a] text-xs text-[#e2e8f0] border border-[#334155] rounded px-2 py-1 w-full focus:outline-none focus:border-[#FF6D24]"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleSendStdin(e.currentTarget.value + "\n");
                      e.currentTarget.value = "";
                    }
                  }}
                />
                <Button
                  size="sm"
                  onClick={() => handleSendStdin("\n")}
                  disabled={!mySubmission?.submissionId || running}
                >
                  Send
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Results (if finished) */}
      {isFinished && (
        <Card className="border-green-500 bg-green-50/10">
          <CardHeader>
            <CardTitle className="text-sm font-green-600">
              <Trophy className="h-4 w-4 mr-2" /> Battle Results
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded bg-green-500/10 border border-green-200/50">
              <div className="text-xs text-green-600/70 font-semibold uppercase tracking-wider">You</div>
              <div className="text-2xl font-bold">{myParticipant?.score || 0}</div>
              <div className="text-xs">{myParticipant?.problemsSolved || 0} problems solved</div>
            </div>
            <div className="p-4 rounded bg-green-500/10 border border-green-200/50">
              <div className="text-xs text-green-600/70 font-semibold uppercase tracking-wider">Opponent</div>
              <div className="text-2xl font-bold">{isOpponent?.score || 0}</div>
              <div className="text-xs">{isOpponent?.problemsSolved || 0} problems solved</div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
