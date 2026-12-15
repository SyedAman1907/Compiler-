"use client";

import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ReactFlow,
  Controls,
  Background,
  useReactFlow,
  addEdge,
  MarkerType,
} from "reactflow";
import "reactflow/dist/style.css";
import { Layers, Code, Database, Layout, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

type DesignNode = {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: { label: string };
};

const INITIAL_NODES: DesignNode[] = [
  { id: "1", type: "client", position: { x: 250, y: 50 }, data: { label: "Client / Browser" } },
  { id: "2", type: "api", position: { x: 250, y: 200 }, data: { label: "API Gateway" } },
  { id: "3", type: "database", position: { x: 450, y: 350 }, data: { label: "Primary Database" } },
  { id: "4", type: "service", position: { x: 50, y: 350 }, data: { label: "Auth Service" } },
];

const INITIAL_EDGES: any[] = [
  { source: "1", target: "2" },
  { source: "2", target: "3" },
  { source: "2", target: "4" },
];

export function SystemDesignArena() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [nodes, setNodes] = useState<any[]>(INITIAL_NODES);
  const [edges, setEdges] = useState<any[]>(INITIAL_EDGES);
  const [title, setTitle] = useState("Untitled Architecture");
  const [difficulty, setDifficulty] = useState("LLD" as "LLD" | "HLD");
  const { getNodes, getEdges } = useReactFlow();

  const onConnect = useCallback((params: any) => {
    setEdges((eds) => [...eds, { ...params, id: `e-${Date.now()}`, type: "smoothStep", markerEnd: { type: MarkerType.Arrow } }]);
  }, []);

  const onNodesChange = useCallback((changes: any[]) => {
    setNodes((nds) => {
      const next = [...nds];
      for (const c of changes) {
        if (c.type === "position") {
          const idx = next.findIndex((n) => n.id === c.id);
          if (idx >= 0) next[idx] = { ...next[idx], position: c.position };
        }
      }
      return next;
    });
  }, []);

  const onEdgesChange = useCallback((changes: any[]) => {
    setEdges((eds) => {
      const next = [...eds];
      for (const c of changes) {
        if (c.type === "remove") {
          const idx = next.findIndex((e) => e.id === c.id || (c.source && c.target && e.source === c.source && e.target === c.target));
          if (idx >= 0) next.splice(idx, 1);
        }
      }
      return next;
    });
  }, []);

  const { data: challenges, isLoading } = useQuery({
    queryKey: ["system-design-challenges"],
    queryFn: async () => {
      const res = await api.get("/system-design/challenges");
      return res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const submitDesign = useMutation({
    mutationFn: async () => {
      const elements = { nodes: getNodes(), edges: getEdges() };
      const res = await api.post("/system-design/submit", {
        title,
        difficulty,
        diagramData: JSON.stringify({ nodes, edges }),
        elements: JSON.stringify(elements),
      });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["system-design-challenges"] });
      toast.success("Design submitted for review");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Submission failed"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading challenges...</div>;

  return (
    <div className="p-6 h-full flex flex-col gap-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">System Design Arena</h1>
          <p className="text-muted-foreground">Design architectures and submit for rubric-based evaluation</p>
        </div>
        <div className="flex items-center gap-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Design title" className="w-48" />
          <Button variant={difficulty === "HLD" ? "default" : "outline"} size="sm" onClick={() => setDifficulty("HLD")}>HLD</Button>
          <Button variant={difficulty === "LLD" ? "default" : "outline"} size="sm" onClick={() => setDifficulty("LLD")}>LLD</Button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-[600px]">
        <div className="flex-1 relative border border-border rounded-lg shadow-sm bg-background">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onConnect={onConnect}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            panOnScroll={true}
          >
            <Controls />
            <Background />
          </ReactFlow>
          <div className="absolute bottom-2 left-2 flex gap-2">
            <Button size="sm" onClick={() => { void getNodes(); void getEdges(); }}>Fit View</Button>
          </div>
        </div>

        <div className="w-full lg:w-80 flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Node Library</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {[
                { label: "API Gateway", type: "api", icon: Code },
                { label: "Database", type: "database", icon: Database },
                { label: "Service", type: "service", icon: Layers },
                { label: "Client", type: "client", icon: Layout },
              ].map((n) => (
                <Button key={n.type} variant="outline" size="sm" onClick={() => {
                  const id = `${n.type}-${Date.now()}`;
                  setNodes((nds) => [...nds, { id, type: n.type, position: { x: 250, y: 250 }, data: { label: n.label } }]);
                }}>
                  {n.label}
                </Button>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Submit Design</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Submissions are evaluated on scalability, reliability, maintainability, reusability and security.
              </p>
            </CardContent>
            <CardFooter className="pt-2">
              <Button onClick={() => submitDesign.mutate()} disabled={submitDesign.isPending}>
                {submitDesign.isPending ? "Submitting..." : "Submit for Review"}
                <Play className="ml-2 h-3 w-3" />
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>

      {challenges?.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Recommended Challenges</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {challenges.slice(0, 5).map((c: any) => (
                <Card key={c.id} className="p-3 border-none bg-background cursor-pointer" onClick={() => {}}>
                  <div className="text-sm font-medium">{c.title}</div>
                  <p className="text-xs text-muted-foreground">{c.description || ""}</p>
                  <Badge variant="secondary" className="text-xs">{c.difficulty}</Badge>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
