"use client";

import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Code2, Trophy, Users, ShieldCheck, Award, Mail, Rocket } from "lucide-react";

export function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <nav className="border-b border-border bg-background/80 backdrop-blur sticky top-0 z-50">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-dark-espresso flex items-center justify-center text-white text-sm font-bold">R</div>
            <span className="font-bold text-xl tracking-tight text-dark-espresso">RGMCSE Compiler</span>
          </div>
          <div className="hidden md:flex gap-6 text-sm text-muted-foreground">
            <Link to="/about" className="hover:text-dark-espresso">About</Link>
            <Link to="/public/contests" className="hover:text-dark-espresso">Contests</Link>
            <Link to="/public/leaderboard" className="hover:text-dark-espresso">Leaderboard</Link>
            <Link to="/login" className="px-4 py-2 rounded-md border border-input hover:bg-dark-espresso hover:text-white transition">Sign In</Link>
            <Link to="/register" className="px-4 py-2 rounded-md bg-dark-espresso text-white hover:bg-dark-espresso/90 transition">Register</Link>
          </div>
        </div>
      </nav>

      <section className="px-6 py-24 text-center">
        <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-dark-espresso">
          Code. Compete. Lead. Excel.
        </h1>
        <p className="mt-6 text-xl text-muted-foreground max-w-2xl mx-auto">
          RGMCSE — Rajeev Gandhi Memorial College of Engineering & Technology. A competitive programming
          and student-led coding contest platform for college students.
        </p>
        <div className="mt-10 flex flex-col sm:flex-row gap-4 justify-center">
          <Link to="/register" className="px-8 py-4 bg-dark-espresso text-white rounded-xl text-lg font-semibold hover:bg-dark-espresso/90 transition">
            Get Started
          </Link>
          <Link to="/public/contests" className="px-8 py-4 rounded-xl border border-input text-lg font-semibold hover:bg-accent transition">
            Explore Contests
          </Link>
        </div>
      </section>

      <section className="px-6 py-24 border-y border-border bg-secondary/50">
        <h2 className="text-2xl font-semibold mb-12 text-center text-dark-espresso">Features</h2>
        <div className="grid md:grid-cols-3 gap-8 max-w-6xl mx-auto">
          {[
            { icon: Code2, title: "Practice Arena", desc: "Solve problems by topic and difficulty with a professional Monaco editor." },
            { icon: Trophy, title: "Live Contests", desc: "Register and compete in real-time contests with live leaderboards." },
            { icon: Users, title: "Student Leadership", desc: "Apply to organize contests and become a contest lead after admin approval." },
          ].map((f) => (
            <div key={f.title} className="p-6 rounded-md border border-border bg-card">
              <div className="h-10 w-10 rounded-lg bg-secondary/50 flex items-center justify-center text-dark-espresso mb-4">
                <f.icon />
              </div>
              <h3 className="font-semibold text-dark-espresso">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="px-6 py-24 text-center">
        <h2 className="text-2xl font-semibold mb-8 text-dark-espresso">Trusted by students and clubs</h2>
        <div className="flex items-center justify-center gap-8 opacity-50 grayscale">
          <ShieldCheck className="h-10 w-10" />
          <Award className="h-10 w-10" />
          <Mail className="h-10 w-10" />
          <Rocket className="h-10 w-10" />
          <Users className="h-10 w-10" />
        </div>
      </section>
    </div>
  );
}
