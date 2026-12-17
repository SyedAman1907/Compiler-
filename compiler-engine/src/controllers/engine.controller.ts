import { Request, Response } from "express";
import { z } from "zod";
import { dockerProvider, RUNTIME_IMAGES } from "../providers/docker.provider";
import { metricsService } from "../services/metrics.service";

const executeSchema = z.object({
  language: z.enum(["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"]),
  code: z.string().min(1).max(65536),
  stdin: z.string().max(65536).optional(),
  timeoutMs: z.number().int().positive().max(20000).optional(),
  memoryLimitMb: z.number().int().positive().max(1024).optional(),
});

export async function healthHandler(_req: Request, res: Response) {
  const docker = await dockerProvider.ping();
  const images = docker.connected ? await dockerProvider.listAvailableRuntimeImages() : [];
  const snap = metricsService.getSnapshot();
  res.json({
    success: true,
    data: {
      healthy: docker.connected && images.length > 0,
      dockerConnected: docker.connected,
      availableImagesCount: images.length,
      executionEnabled: snap.executionEnabled,
      paused: snap.paused,
      activeContainers: snap.activeContainers,
      maxConcurrentContainers: snap.maxConcurrentContainers,
    },
  });
}

export async function metricsHandler(_req: Request, res: Response) {
  const [docker, images, activeDockerContainers] = await Promise.all([
    dockerProvider.ping(),
    dockerProvider.listAvailableRuntimeImages(),
    dockerProvider.listActiveExecContainers(),
  ]);
  res.json({
    success: true,
    data: {
      dockerConnected: docker.connected,
      dockerVersion: docker.version || null,
      availableImages: images,
      activeDockerContainers,
      ...metricsService.getSnapshot(),
    },
  });
}

export async function executeHandler(req: Request, res: Response) {
  const parsed = executeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: "Invalid execution payload" });
    return;
  }

  try {
    const result = await dockerProvider.execute(parsed.data);
    res.json({ success: true, data: result });
  } catch (err: any) {
    const status = err?.message?.includes("disabled") ? 503 : 429;
    res.status(status).json({ success: false, error: err?.message || "Execution failed" });
  }
}

export async function pauseHandler(_req: Request, res: Response) {
  metricsService.pause();
  res.json({ success: true, data: metricsService.getSnapshot() });
}

export async function resumeHandler(_req: Request, res: Response) {
  metricsService.resume();
  res.json({ success: true, data: metricsService.getSnapshot() });
}

export async function cleanupHandler(_req: Request, res: Response) {
  const removed = await dockerProvider.cleanupOrphanContainers();
  res.json({ success: true, data: { removed } });
}
