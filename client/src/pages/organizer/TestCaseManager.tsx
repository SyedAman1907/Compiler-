"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Plus, FileText } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  input: z.string().min(1),
  expectedOutput: z.string().min(1),
  isHidden: z.boolean().default(false),
  isSample: z.boolean().default(false),
});

export function TestCaseManager() {
  const { problemId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["test-cases", problemId],
    queryFn: async () => {
      const res = await api.get(`/problems/${problemId}/full`);
      return res.data.data.testCases || [];
    },
    enabled: !!problemId,
  });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { input: "", expectedOutput: "", isHidden: false, isSample: false },
  });

  async function addTestCase(v: z.infer<typeof schema>) {
    try {
      await api.post(`/problems/${problemId}/test-cases`, v);
      toast.success("Test case added");
      form.reset();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed");
    }
  }

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Test Case Manager</h2>
          <p className="text-sm text-muted-foreground">Manage public and hidden test cases.</p>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Add Test Case</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(addTestCase)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="input">Input</Label>
                <Input id="input" {...form.register("input")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="expectedOutput">Expected Output</Label>
                <Input id="expectedOutput" {...form.register("expectedOutput")} />
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" {...form.register("isHidden")} />
                <Label htmlFor="isHidden" className="text-sm">Hidden test case</Label>
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" {...form.register("isSample")} />
                <Label htmlFor="isSample" className="text-sm">Sample test case</Label>
              </div>
              <Button type="submit" className="w-full"><Plus className="mr-2 h-4 w-4" /> Add</Button>
            </form>
          </CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader>
            <CardTitle>Test Cases</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Input</TableHead>
                    <TableHead>Expected Output</TableHead>
                    <TableHead>Type</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((tc: any) => (
                    <TableRow key={tc.id}>
                      <TableCell className="text-xs font-mono">{tc.input}</TableCell>
                      <TableCell className="text-xs font-mono">{tc.expectedOutput}</TableCell>
                      <TableCell className="text-xs">
                        {tc.isHidden ? "Hidden" : tc.isSample ? "Sample" : "Standard"}
                      </TableCell>
                    </TableRow>
                  ))}
                  {data.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">No test cases.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
