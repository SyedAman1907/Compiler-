"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, Filter, Code, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";

export function PracticeArena() {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["practice-problems", search, difficulty],
    queryFn: async () => {
      const res = await api.get("/problems", {
        params: { search, difficulty, publishedOnly: "true" },
      });
      return res.data.data.problems || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  const difficulties = ["EASY", "MEDIUM", "HARD"];

  return (
    <div className="p-6">
      <div className="flex flex-col md:flex-row gap-4 items-end mb-6">
        <div className="flex-1 md:w-96 relative">
          <Search className="absolute left-3 top-3 h-4 w-4 muted" />
          <Input
            placeholder="Search problems..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <Select value={difficulty} onValueChange={setDifficulty}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Difficulty" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">{""}</SelectItem>
            {difficulties.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button asChild>
          <a href="/problems/new">Create Problem <Code className="ml-2 h-4 w-4" /></a>
        </Button>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Problem</TableHead>
              <TableHead>Difficulty</TableHead>
              <TableHead>Topics</TableHead>
              <TableHead>Acceptance</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((p: any) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.title}</TableCell>
                <TableCell>
                  <Badge variant={p.difficulty === "EASY" ? "default" : p.difficulty === "MEDIUM" ? "secondary" : "outline"}>
                    {p.difficulty}
                  </Badge>
                </TableCell>
                <TableCell>
                  {(p.problemTagRelations || []).map((t: any) => t.tag.name).join(", ") || "—"}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{p._count?.submissions ? "100%" : "—"}</Badge>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">Not Started</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" asChild>
                    <Link to={`/problems/${p.id}`}>Open</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {data.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                  No problems found.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
