import assert from "node:assert/strict";
import { dockerProvider, RUNTIME_IMAGES } from "../src/providers/docker.provider";
import { metricsService } from "../src/services/metrics.service";

async function runDockerIntegrationTests() {
  console.log("1. Checking Docker Engine & runtime images...");
  const ping = await dockerProvider.ping();
  assert.equal(ping.connected, true, `Docker Engine unreachable: ${ping.error}`);

  const images = await dockerProvider.listAvailableRuntimeImages();
  console.log("   Available images:", images);
  for (const expected of Object.values(RUNTIME_IMAGES)) {
    assert.ok(images.includes(expected), `Missing Docker runtime image: ${expected}`);
  }

  // Enable execution only for this controlled security & execution test suite
  metricsService.resume();

  console.log("2. Testing C execution & stdin...");
  const cRes = await dockerProvider.execute({
    language: "C",
    code: `#include <stdio.h>\nint main(){ int a,b; scanf("%d %d", &a, &b); printf("C_SUM=%d\\n", a+b); return 0; }`,
    stdin: "17 25",
  });
  console.log("   C:", cRes.status, cRes.stdout.trim());
  assert.equal(cRes.status, "ACCEPTED");
  assert.equal(cRes.stdout.trim(), "C_SUM=42");

  console.log("3. Testing C++20 STL execution...");
  const cppRes = await dockerProvider.execute({
    language: "CPP",
    code: `#include <iostream>\n#include <vector>\n#include <numeric>\nusing namespace std;\nint main(){ vector<int> v{10,20,30}; cout << "CPP_SUM=" << accumulate(v.begin(), v.end(), 0) << endl; }`,
  });
  console.log("   C++:", cppRes.status, cppRes.stdout.trim());
  assert.equal(cppRes.status, "ACCEPTED");
  assert.equal(cppRes.stdout.trim(), "CPP_SUM=60");

  console.log("4. Testing Java 21 execution...");
  const javaRes = await dockerProvider.execute({
    language: "JAVA",
    code: `import java.util.*;\npublic class Main { public static void main(String[] args){ Scanner sc = new Scanner(System.in); System.out.println("JAVA=" + System.getProperty("java.version") + ":" + sc.next()); } }`,
    stdin: "jdk21",
    timeoutMs: 10000,
  });
  console.log("   Java:", javaRes.status, javaRes.stdout.trim());
  assert.equal(javaRes.status, "ACCEPTED");
  assert.ok(javaRes.stdout.includes("JAVA=21."));

  console.log("5. Testing Python 3.12 execution...");
  const pyRes = await dockerProvider.execute({
    language: "PYTHON",
    code: `import sys\nprint("PY=" + sys.stdin.read().strip().upper())`,
    stdin: "cynex",
  });
  console.log("   Python:", pyRes.status, pyRes.stdout.trim());
  assert.equal(pyRes.status, "ACCEPTED");
  assert.equal(pyRes.stdout.trim(), "PY=CYNEX");

  console.log("6. Testing JavaScript (Node 22) execution...");
  const jsRes = await dockerProvider.execute({
    language: "JAVASCRIPT",
    code: `const fs = require('fs'); console.log('JS=' + process.version + ':' + fs.readFileSync(0,'utf8').trim());`,
    stdin: "ok",
  });
  console.log("   JS:", jsRes.status, jsRes.stdout.trim());
  assert.equal(jsRes.status, "ACCEPTED");
  assert.ok(jsRes.stdout.includes("JS=v22."));

  console.log("7. Testing ML image (NumPy, Pandas, Scikit-learn, Matplotlib PNG graph, Seaborn, SciPy, Joblib, OpenPyXL)...");
  const mlRes = await dockerProvider.execute({
    language: "PYTHON",
    code: [
      "import numpy as np, pandas as pd, sklearn, matplotlib.pyplot as plt, seaborn, scipy, joblib, openpyxl",
      "arr = np.array([1, 2, 3, 4])",
      "df = pd.DataFrame({'x': arr, 'y': arr * 2})",
      "plt.figure(figsize=(3,2))",
      "plt.plot(df['x'], df['y'])",
      "plt.savefig('/workspace/plot.png')",
      "print(f'ML_OK:{int(arr.sum())}:{sklearn.__version__}')",
    ].join("\n"),
    timeoutMs: 12000,
    memoryLimitMb: 512,
  });
  console.log("   ML:", mlRes.status, mlRes.stdout.trim(), "artifacts:", mlRes.artifacts?.length ?? 0);
  assert.equal(mlRes.status, "ACCEPTED");
  assert.ok(mlRes.stdout.includes("ML_OK:10:"));
  assert.ok((mlRes.artifacts?.length ?? 0) >= 1, "Expected Matplotlib PNG artifact");

  console.log("8. Testing compilation error, runtime error, timeout, and output limit...");
  const ce = await dockerProvider.execute({ language: "C", code: `int main(){ bad_token }` });
  assert.equal(ce.status, "COMPILATION_ERROR");

  const re = await dockerProvider.execute({ language: "PYTHON", code: `raise ValueError("fail")` });
  assert.equal(re.status, "RUNTIME_ERROR");

  const tle = await dockerProvider.execute({ language: "PYTHON", code: `while True: pass`, timeoutMs: 1500 });
  assert.equal(tle.status, "TIME_LIMIT_EXCEEDED");

  const ole = await dockerProvider.execute({ language: "PYTHON", code: `print("A" * 200000)`, timeoutMs: 3000 });
  assert.equal(ole.status, "OUTPUT_LIMIT_EXCEEDED");

  console.log("9. Testing security isolation (non-root, read-only rootfs, no network, no leaked secrets)...");
  const sec = await dockerProvider.execute({
    language: "PYTHON",
    code: [
      "import os, urllib.request",
      "uid = os.getuid()",
      "ro_root = False",
      "try:",
      "    open('/etc/cynex_test', 'w').write('x')",
      "except Exception:",
      "    ro_root = True",
      "net_blocked = False",
      "try:",
      "    urllib.request.urlopen('https://1.1.1.1', timeout=2)",
      "except Exception:",
      "    net_blocked = True",
      "leaked = [k for k in os.environ if any(s in k for s in ('DATABASE_URL','REDIS_URL','COMPILER_ENGINE_API_KEY','JWT_','GEMINI_'))]",
      "print(f'UID={uid} RO={ro_root} NET_BLOCKED={net_blocked} LEAKED={len(leaked)}')",
    ].join("\n"),
    timeoutMs: 6000,
  });
  console.log("   Security:", sec.status, sec.stdout.trim());
  assert.equal(sec.status, "ACCEPTED");
  assert.ok(sec.stdout.includes("UID=10001 RO=True NET_BLOCKED=True LEAKED=0"), sec.stdout);

  console.log("10. Verifying zero orphan containers remain...");
  const active = await dockerProvider.listActiveExecContainers();
  assert.equal(active, 0, `Expected 0 active/orphan containers, found ${active}`);

  console.log("ALL DOCKER COMPILER INTEGRATION & SECURITY TESTS PASSED.");
}

runDockerIntegrationTests().catch((err) => {
  console.error("DOCKER INTEGRATION TEST FAILED:", err);
  process.exit(1);
});
