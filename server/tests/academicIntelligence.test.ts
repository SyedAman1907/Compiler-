import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import type { Application } from "express";
import { isLegitimateLabExperiment } from "../src/services/labProgramLibrary.service";
import { buildLabRecordFilenames } from "../src/services/labRecord.service";
import { createApp } from "../src/app";

describe("Academic Intelligence & Default Question Guards", () => {
  let app: Application;

  beforeAll(() => {
    ({ app } = createApp());
  });

  it("rejects unauthorized default questions like Two Sum, practice-*, and demo-*", () => {
    expect(isLegitimateLabExperiment({ title: "Two Sum", slug: "two-sum" })).toBe(false);
    expect(isLegitimateLabExperiment({ title: "Practice Question", slug: "practice-array-1" })).toBe(false);
    expect(isLegitimateLabExperiment({ title: "Demo Problem", slug: "demo-ml-1" })).toBe(false);
    expect(isLegitimateLabExperiment({ title: "Linear Regression Lab", slug: "ml-linear-reg" })).toBe(true);
  });

  it("formats dynamic lab record and certificate filenames from StudentMaster", () => {
    const names = buildLabRecordFilenames("24091a0514", "Syed Aman Mirzanullah");
    expect(names.recordFilename).toBe("24091A0514_SYED_AMAN_MIRZANULLAH_LAB_RECORD.pdf");
    expect(names.certificateFilename).toBe("24091A0514_SYED_AMAN_MIRZANULLAH_CERTIFICATE.pdf");
  });

  it("registers all academic intelligence routes with authentication guards (no 404)", async () => {
    const endpoints: Array<[string, string]> = [
      ["get", "/api/portal/faculty/analytics"],
      ["get", "/api/portal/faculty/experiments/00000000-0000-0000-0000-000000000001/students"],
      ["get", "/api/portal/students/24091A0514/360"],
      ["get", "/api/portal/hod/academic-intelligence"],
      ["get", "/api/portal/hod/data-integrity"],
      ["get", "/api/portal/student/platform-feedback"],
      ["get", "/api/portal/hod/platform-feedback"],
    ];

    for (const [method, path] of endpoints) {
      const res = await (request(app) as any)[method](path);
      expect(res.status).toBe(401);
    }
  });
});
