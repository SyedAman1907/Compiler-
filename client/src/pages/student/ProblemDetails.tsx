"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Code, Terminal, Play, FileText, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";

export function ProblemDetails() {
  const { problemId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["problem", problemId],
    queryFn: async () => {
      const res = await api.get(`/problems/${problemId}`);
      return res.data.data;
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (!data) return <div className="p-6 text-center text-muted-foreground">Problem not found.</div>;

  return (
    <div className="p-6">
      <div className="flex flex-col lg:flex-row gap-8">
        <div className="lg:w-1/2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle>{data.title}</CardTitle>
                <CardDescription className="text-sm">{data.slug}</CardDescription>
              </div>
              <Badge variant={data.difficulty === "EASY" ? "default" : data.difficulty === "MEDIUM" ? "secondary" : "outline"}>
                {data.difficulty}
              </Badge>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="prose prose-sm max-w-none">
                <p>{data.description}</p>
              </div>
              {data.inputFormat && (
                <div className="mt-4">
                  <h4 className="font-semibold mb-1">Input Format</h4>
                  <pre className="bg-muted p-3 rounded text-sm overflow-x-auto">{data.inputFormat}</pre>
                </div>
              )}
              {data.outputFormat && (
                <div className="mt-4">
                  <h4 className="font-semibold mb-1">Output Format</h4>
                  <pre className="bg-muted p-3 rounded text-sm overflow-x-auto">{data.outputFormat}</pre>
                </div>
              )}
              {data.constraints && (
                <div className="mt-4">
                  <h4 className="font-semibold mb-1">Constraints</h4>
                  <pre className="bg-muted p-3 rounded text-sm overflow-x-auto">{data.constraints}</pre>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:w-1/2">
          <Card>
            <CardHeader>
              <CardTitle>Try it out</CardTitle>
              <CardDescription>Write and submit your solution</CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Play className="h-4 w-4" />
                  <span className="font-medium">Language support:</span>
                </div>
                <div className="flex gap-2">
                  <Badge variant="outline" size="sm">C</Badge>
                  <Badge variant="outline" size="sm">C++</Badge>
                  <Badge variant="outline" size="sm">Java</Badge>
                  <Badge variant="outline" size="sm">Python</Badge>
                  <Badge variant="outline" size="sm">JavaScript</Badge>
                </div>
                <div className="pt-4">
                  <p className="text-sm text-muted-foreground mb-2">Sample test cases are visible. Hidden cases are evaluated on submit.</p>
                  <div className="flex gap-2">
                    <Button className="flex-1" asChild>
                      <Link
                        to={`/problems/${problemId}/compiler`}
                        onClick={(e) => {
                          const el = document.documentElement;
                          const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                          if (req) {
                            void req.call(el).catch(() => {});
                          }
                        }}
                      >
                        <Terminal className="mr-2 h-4 w-4" /> Open in Compiler
                      </Link>
                    </Button>
                    <Button className="flex-1" asChild>
                      <Link
                        to={`/problems/${problemId}/compiler`}
                        onClick={(e) => {
                          const el = document.documentElement;
                          const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                          if (req) {
                            void req.call(el).catch(() => {});
                          }
                        }}
                      >
                        <Code className="mr-2 h-4 w-4" /> Write Solution
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
