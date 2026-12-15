import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "http";
import { createApp } from "../src/app";

// Minimal smoke test: ensures the Express app mounts and /health responds.
describe("Health smoke test", () => {
  let appRef: any;
  let server: any;
  let url: string;

  beforeAll(async () => {
    const { app: exprApp, server: httpServer } = createApp();
    appRef = exprApp;
    server = httpServer;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as any;
    url = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(resolve));
  });

  it("GET /health returns ok", async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
  });
});
