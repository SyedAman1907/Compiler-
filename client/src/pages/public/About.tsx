"use client";

import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Users, ShieldCheck, Code2, Trophy, Mail } from "lucide-react";

export function About() {
  return (
    <div className="min-h-screen bg-background">
      <nav className="border-b border-border bg-background/80 backdrop-blur sticky top-0 z-50">
        <div className="flex items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-dark-espresso flex items-center justify-center text-white text-sm font-bold">R</div>
            <span className="font-bold text-xl tracking-tight">RGMCSE Compiler</span>
          </Link>
          <Link to="/" className="px-4 py-2 rounded-md border border-input hover:bg-dark-espresso hover:text-white transition">Back Home</Link>
        </div>
      </nav>

      <section className="px-6 py-20 max-w-4xl mx-auto">
        <h1 className="text-3xl font-bold mb-6">About RGMCSE Compiler</h1>
        <p className="text-lg text-muted-foreground mb-6 leading-relaxed">
          RGMCSE — Rajeev Gandhi Memorial College of Engineering & Technology — is a student-led competitive
          programming platform designed to foster coding excellence, healthy competition, and
          leadership among college students.
        </p>
        <div className="grid md:grid-cols-2 gap-8 mt-12">
          <div className="space-y-6">
            <div className="flex gap-3">
              <Users className="h-5 w-5 text-dark-espresso shrink-0" />
              <div>
                <h3 className="font-semibold">Student-Centric</h3>
                <p className="text-sm text-muted-foreground">Built for college students to practise, compete, and grow.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <ShieldCheck className="h-5 w-5 text-dark-espresso shrink-0" />
              <div>
                <h3 className="font-semibold">Secure & Fair</h3>
                <p className="text-sm text-muted-foreground">Server-authoritative judging with anti-cheating monitoring.</p>
              </div>
            </div>
          </div>
          <div className="space-y-6">
            <div className="flex gap-3">
              <Code2 className="h-5 w-5 text-dark-espresso shrink-0" />
              <div>
                <h3 className="font-semibold">Real Code Execution</h3>
                <p className="text-sm text-muted-foreground">Powered by Judge0 with isolated, sandboxed environments.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <Trophy className="h-5 w-5 text-dark-espresso shrink-0" />
              <div>
                <h3 className="font-semibold">Leadership Path</h3>
                <p className="text-sm text-muted-foreground">Students can apply to organize contests and lead.</p>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-12 text-center">
          <Mail className="h-5 w-5 inline mb-2 text-muted-foreground" />
          <p className="text-muted-foreground">Contact: hello@cynex.org</p>
        </div>
      </section>
    </div>
  );
}
