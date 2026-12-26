import { Language, SubmissionStatus } from "@prisma/client";
import { ApiError } from "../../middleware/error";
import type {
  CodeExecutionProvider,
  ExecutionArtifact,
  ExecutionOutcome,
  ExecutionRequest,
  ProviderHealth,
} from "./provider";

const SUPPORTED_LANGUAGES = ["c", "c++", "java", "python", "javascript"];
const ML_IMPORT_REGEX = /\b(numpy|pandas|sklearn|matplotlib|seaborn|scipy|joblib|openpyxl)\b/;
const PNG_MARKER_PREFIX = "__RGMCSE_PNG_B64__:";

const CE_LANGUAGE_IDS: Partial<Record<Language, number>> = {
  C: 103,         // C (GCC 14.1.0)
  CPP: 105,       // C++ (GCC 14.1.0)
  JAVA: 91,       // Java (JDK 17.0.6)
  PYTHON: 100,    // Python (3.12.5)
  JAVASCRIPT: 102 // JavaScript (Node.js 22.08.0)
};

const EXTRA_CE_ML_LANGUAGE_ID = 32; // Python for ML (3.13.2)

function getCeUrl(): string {
  return (process.env.JUDGE0_CE_URL || "https://ce.judge0.com").replace(/\/$/, "");
}

function getExtraCeUrl(): string {
  return (process.env.JUDGE0_EXTRA_CE_URL || "https://extra-ce.judge0.com").replace(/\/$/, "");
}

function toBase64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function fromBase64(b64: string | null | undefined): string {
  if (!b64) return "";
  try {
    return Buffer.from(b64, "base64").toString("utf8");
  } catch {
    return String(b64);
  }
}

function mapJudge0Status(statusId?: number, description?: string | null): SubmissionStatus {
  if (description && /memory/i.test(description)) {
    return SubmissionStatus.MEMORY_LIMIT_EXCEEDED;
  }
  switch (statusId) {
    case 3: // Accepted
      return SubmissionStatus.ACCEPTED;
    case 4: // Wrong Answer
      return SubmissionStatus.WRONG_ANSWER;
    case 5: // Time Limit Exceeded
      return SubmissionStatus.TIME_LIMIT_EXCEEDED;
    case 6: // Compilation Error
      return SubmissionStatus.COMPILATION_ERROR;
    case 7:
    case 8:
    case 9:
    case 10:
    case 11:
    case 12:
      return SubmissionStatus.RUNTIME_ERROR;
    default:
      return SubmissionStatus.SYSTEM_ERROR;
  }
}

function wrapMlCodeForArtifacts(code: string): string {
  const hook = [
    "",
    "import atexit as _rgm_atexit, base64 as _rgm_b64, glob as _rgm_glob, os as _rgm_os",
    "def _rgm_emit_plots():",
    "    for _p in sorted(_rgm_glob.glob('*.png'))[:3]:",
    "        try:",
    "            with open(_p, 'rb') as _f:",
    "                _data = _f.read()",
    "            if len(_data) <= 2_000_000:",
    `                print('${PNG_MARKER_PREFIX}' + _rgm_os.path.basename(_p) + ':' + _rgm_b64.b64encode(_data).decode('ascii'))`,
    "        except Exception:",
    "            pass",
    "_rgm_atexit.register(_rgm_emit_plots)",
    "",
  ].join("\n");
  return `${code}\n${hook}`;
}

function extractMlArtifacts(stdout: string): { cleanStdout: string; artifacts: ExecutionArtifact[] } {
  if (!stdout.includes(PNG_MARKER_PREFIX)) {
    return { cleanStdout: stdout, artifacts: [] };
  }
  const artifacts: ExecutionArtifact[] = [];
  const keptLines: string[] = [];
  for (const line of stdout.split("\n")) {
    if (line.startsWith(PNG_MARKER_PREFIX)) {
      const rest = line.slice(PNG_MARKER_PREFIX.length);
      const sepIdx = rest.indexOf(":");
      if (sepIdx > 0) {
        const filename = rest.slice(0, sepIdx).trim();
        const base64 = rest.slice(sepIdx + 1).trim();
        if (base64) {
          artifacts.push({ filename, mimeType: "image/png", base64 });
        }
      }
    } else {
      keptLines.push(line);
    }
  }
  return { cleanStdout: keptLines.join("\n"), artifacts };
}

class Judge0HealthCache {
  static inFlight: Promise<ProviderHealth> | null = null;
  static cachedAt = 0;
  static cachedValue: ProviderHealth | null = null;
}

export class Judge0CompilerProvider implements CodeExecutionProvider {
  readonly name = "judge0" as const;

  isConfigured(): boolean {
    return Boolean(getCeUrl());
  }

  async healthCheck(): Promise<ProviderHealth> {
    const now = Date.now();
    if (Judge0HealthCache.cachedValue && now - Judge0HealthCache.cachedAt < 10_000) {
      return Judge0HealthCache.cachedValue;
    }
    if (Judge0HealthCache.inFlight) {
      return Judge0HealthCache.inFlight;
    }
    Judge0HealthCache.inFlight = this.performHealthCheck().finally(() => {
      Judge0HealthCache.inFlight = null;
    });
    const res = await Judge0HealthCache.inFlight;
    Judge0HealthCache.cachedValue = res;
    Judge0HealthCache.cachedAt = Date.now();
    return res;
  }

  private async performHealthCheck(): Promise<ProviderHealth> {
    const enabled = process.env.COMPILER_EXECUTION_ENABLED === "true";
    try {
      const res = await fetch(`${getCeUrl()}/languages`, {
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) {
        return {
          healthy: false,
          provider: this.name,
          configured: true,
          languages: [],
          executionEnabled: false,
          interactiveSupported: false,
          statusLabel: "Compiler Offline",
          message: `Judge0 CE returned HTTP ${res.status}`,
        };
      }
      return {
        healthy: true,
        provider: this.name,
        configured: true,
        languages: SUPPORTED_LANGUAGES,
        executionEnabled: enabled,
        paused: false,
        activeContainers: 0,
        maxConcurrentContainers: 25,
        interactiveSupported: false,
        statusLabel: enabled ? "Cloud Compiler Online (Judge0)" : "Compiler Disabled",
        message: enabled
          ? "Hosted Judge0 CE & ML Extra CE cloud execution ready"
          : "Compiler execution is disabled by configuration.",
      };
    } catch (err: any) {
      return {
        healthy: false,
        provider: this.name,
        configured: true,
        languages: [],
        executionEnabled: false,
        interactiveSupported: false,
        statusLabel: "Compiler Offline",
        message: err?.message || "Judge0 CE unreachable",
      };
    }
  }

  async execute(req: ExecutionRequest): Promise<ExecutionOutcome> {
    if (process.env.COMPILER_EXECUTION_ENABLED !== "true") {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }

    const isMl = req.language === "PYTHON" && ML_IMPORT_REGEX.test(req.code);
    const baseUrl = isMl ? getExtraCeUrl() : getCeUrl();
    const languageId = isMl ? EXTRA_CE_ML_LANGUAGE_ID : CE_LANGUAGE_IDS[req.language];
    const sourceCode = isMl ? wrapMlCodeForArtifacts(req.code) : req.code;
    const cpuLimitSec = Math.min(15, Math.max(2, Math.ceil((req.timeoutMs || 5000) / 1000)));
    const memLimitKb = Math.min(512000, Math.max(64000, (req.memoryLimitMb || 256) * 1024));

    const body = JSON.stringify({
      language_id: languageId,
      source_code: toBase64(sourceCode),
      stdin: toBase64(req.stdin || ""),
      cpu_time_limit: cpuLimitSec,
      wall_time_limit: Math.min(20, cpuLimitSec + 5),
      memory_limit: memLimitKb,
    });

    const startMs = Date.now();
    let resp: globalThis.Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        resp = await fetch(`${baseUrl}/submissions?base64_encoded=true&wait=true`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(25_000),
        });
        if (resp.status !== 429 && resp.status < 500) break;
      } catch {
        if (attempt === 1) {
          throw new ApiError("Cloud compiler service temporarily unreachable. Please try again.", 503);
        }
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }

    if (!resp || resp.status === 429 || resp.status >= 500) {
      throw new ApiError("Cloud compiler quota busy or temporarily unavailable. Please retry shortly.", 503);
    }

    const data = (await resp.json()) as any;
    const statusId = Number(data?.status?.id || 0);
    const mappedStatus = mapJudge0Status(statusId, data?.status?.description);
    const rawStdout = fromBase64(data?.stdout);
    const stderr = fromBase64(data?.stderr);
    const compileOutput = fromBase64(data?.compile_output) || null;
    const { cleanStdout, artifacts } = isMl
      ? extractMlArtifacts(rawStdout)
      : { cleanStdout: rawStdout, artifacts: [] };

    return {
      provider: this.name,
      image: isMl ? "judge0-extra-ce-python-ml" : `judge0-ce-lang-${languageId}`,
      status: mappedStatus,
      stdout: cleanStdout,
      stderr,
      compileOutput,
      exitCode: typeof data?.exit_code === "number" ? data.exit_code : null,
      timedOut: mappedStatus === SubmissionStatus.TIME_LIMIT_EXCEEDED,
      executionTimeMs: data?.time ? Math.round(Number(data.time) * 1000) : Date.now() - startMs,
      memoryUsedKb: Number(data?.memory || 0),
      artifacts,
    };
  }
}

export const judge0Compiler = new Judge0CompilerProvider();
