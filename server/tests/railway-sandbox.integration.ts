import "dotenv/config";
import assert from "node:assert/strict";
import { Language, SubmissionStatus } from "@prisma/client";
import { railwaySandbox } from "../src/services/compiler/railway-sandbox.provider";

async function runIntegrationSuite() {
  console.log("1. Checking Railway Sandbox configuration & health...");
  assert.equal(railwaySandbox.isConfigured(), true, "RAILWAY_TOKEN must be configured");
  const health = await railwaySandbox.healthCheck();
  console.log("   Health:", health);
  assert.equal(health.healthy, true, `Railway Sandbox unhealthy: ${health.message}`);

  console.log("2. Testing Python + stdin + ML libraries (numpy, pandas, sklearn, matplotlib)...");
  const pyRes = await railwaySandbox.execute({
    language: Language.PYTHON,
    code: [
      "import sys, numpy as np, pandas as pd, sklearn, matplotlib",
      "line = sys.stdin.readline().strip()",
      "arr = np.array([1, 2, 3])",
      "df = pd.DataFrame({'a': [1, 2]})",
      "print(f'PY_OK:{line}:{int(arr.sum())}:{len(df)}:{sklearn.__version__}:{matplotlib.__version__}')",
    ].join("\n"),
    stdin: "ml-ready",
    timeoutMs: 10000,
    memoryLimitMb: 256,
  });
  console.log("   Python:", pyRes.status, pyRes.stdout.trim(), pyRes.stderr.trim());
  assert.equal(pyRes.status, SubmissionStatus.ACCEPTED);
  assert.ok(pyRes.stdout.includes("PY_OK:ml-ready:6:2:"));

  console.log("3. Testing C...");
  const cRes = await railwaySandbox.execute({
    language: Language.C,
    code: `#include <stdio.h>\nint main(){ int x; scanf("%d", &x); printf("C_OK:%d\\n", x*2); return 0; }`,
    stdin: "21",
    timeoutMs: 8000,
    memoryLimitMb: 256,
  });
  console.log("   C:", cRes.status, cRes.stdout.trim(), cRes.stderr.trim());
  assert.equal(cRes.status, SubmissionStatus.ACCEPTED);
  assert.equal(cRes.stdout.trim(), "C_OK:42");

  console.log("4. Testing C++...");
  const cppRes = await railwaySandbox.execute({
    language: Language.CPP,
    code: `#include <iostream>\nusing namespace std;\nint main(){ string s; cin >> s; cout << "CPP_OK:" << s << endl; return 0; }`,
    stdin: "codearena",
    timeoutMs: 8000,
    memoryLimitMb: 256,
  });
  console.log("   C++:", cppRes.status, cppRes.stdout.trim(), cppRes.stderr.trim());
  assert.equal(cppRes.status, SubmissionStatus.ACCEPTED);
  assert.equal(cppRes.stdout.trim(), "CPP_OK:codearena");

  console.log("5. Testing Java (version & stdin)...");
  const javaRes = await railwaySandbox.execute({
    language: Language.JAVA,
    code: `import java.util.*;\npublic class Main { public static void main(String[] args){ Scanner sc = new Scanner(System.in); String s = sc.next(); System.out.println("JAVA_OK:" + System.getProperty("java.version") + ":" + s); } }`,
    stdin: "jdk",
    timeoutMs: 10000,
    memoryLimitMb: 256,
  });
  console.log("   Java:", javaRes.status, javaRes.stdout.trim(), javaRes.stderr.trim());
  assert.equal(javaRes.status, SubmissionStatus.ACCEPTED);
  assert.ok(javaRes.stdout.includes("JAVA_OK:"));

  console.log("6. Testing JavaScript...");
  const jsRes = await railwaySandbox.execute({
    language: Language.JAVASCRIPT,
    code: `const fs = require('fs'); const s = fs.readFileSync(0, 'utf8').trim(); console.log('JS_OK:' + process.version + ':' + s);`,
    stdin: "node22",
    timeoutMs: 8000,
    memoryLimitMb: 256,
  });
  console.log("   JS:", jsRes.status, jsRes.stdout.trim(), jsRes.stderr.trim());
  assert.equal(jsRes.status, SubmissionStatus.ACCEPTED);
  assert.ok(jsRes.stdout.includes("JS_OK:"));

  console.log("7. Testing compilation error, runtime error, and timeout...");
  const ceRes = await railwaySandbox.execute({
    language: Language.C,
    code: `int main() { broken_syntax }`,
    timeoutMs: 5000,
    memoryLimitMb: 256,
  });
  console.log("   Compile Error:", ceRes.status);
  assert.equal(ceRes.status, SubmissionStatus.COMPILATION_ERROR);

  const reRes = await railwaySandbox.execute({
    language: Language.PYTHON,
    code: `raise RuntimeError("boom")`,
    timeoutMs: 5000,
    memoryLimitMb: 256,
  });
  console.log("   Runtime Error:", reRes.status);
  assert.equal(reRes.status, SubmissionStatus.RUNTIME_ERROR);

  const tleRes = await railwaySandbox.execute({
    language: Language.PYTHON,
    code: `while True: pass`,
    timeoutMs: 2000,
    memoryLimitMb: 256,
  });
  console.log("   Timeout:", tleRes.status, "timedOut:", tleRes.timedOut);
  assert.equal(tleRes.status, SubmissionStatus.TIME_LIMIT_EXCEEDED);

  console.log("8. Testing sandbox security isolation (env secrets & outbound network)...");
  const secRes = await railwaySandbox.execute({
    language: Language.PYTHON,
    code: [
      "import os, urllib.request",
      "leaked = [k for k in os.environ if any(s in k for s in ('RAILWAY_TOKEN','DATABASE_URL','REDIS_URL','JWT_','GEMINI_','GROQ_','DOB_PEPPER'))]",
      "net = 'BLOCKED'",
      "try:",
      "    urllib.request.urlopen('https://1.1.1.1', timeout=2)",
      "    net = 'REACHABLE'",
      "except Exception as e:",
      "    net = f'BLOCKED:{type(e).__name__}'",
      "print(f'LEAKED={len(leaked)} NET={net}')",
    ].join("\n"),
    timeoutMs: 6000,
    memoryLimitMb: 256,
  });
  console.log("   Security:", secRes.status, secRes.stdout.trim(), secRes.stderr.trim());
  assert.equal(secRes.status, SubmissionStatus.ACCEPTED);
  assert.ok(secRes.stdout.includes("LEAKED=0"), `Secrets leaked into sandbox: ${secRes.stdout}`);

  console.log("ALL RAILWAY SANDBOX INTEGRATION TESTS PASSED.");
}

runIntegrationSuite().catch((err) => {
  console.error("INTEGRATION TEST FAILED:", err);
  process.exit(1);
});
