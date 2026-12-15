import { env } from "@/config/env";

export interface LogLevel {
  level: "info" | "warn" | "error" | "debug";
}

export const logger = {
  info: (message: string, meta?: any) => {
    const entry = { level: "info", message, timestamp: new Date().toISOString(), ...meta };
    if (env.NODE_ENV === "development") {
      console.log(JSON.stringify(entry));
    } else {
      console.info(JSON.stringify(entry));
    }
  },
  warn: (message: string, meta?: any) => {
    const entry = { level: "warn", message, timestamp: new Date().toISOString(), ...meta };
    console.warn(JSON.stringify(entry));
  },
  error: (message: string, meta?: any) => {
    const entry = { level: "error", message, timestamp: new Date().toISOString(), ...meta };
    console.error(JSON.stringify(entry));
  },
  debug: (message: string, meta?: any) => {
    if (env.NODE_ENV === "development") {
      const entry = { level: "debug", message, timestamp: new Date().toISOString(), ...meta };
      console.debug(JSON.stringify(entry));
    }
  },
};

export function requestLogger(req: any, res: any, next: any) {
  const start = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - start;
    logger.info("HTTP request", {
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: duration,
      ip: req.ip,
      userId: (req as any).user?.id,
    });
  });
  next();
}
