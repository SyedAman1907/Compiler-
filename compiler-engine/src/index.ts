import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import { dockerProvider } from "./providers/docker.provider";
import engineRoutes from "./routes/engine.routes";

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: "256kb" }));

app.use("/", engineRoutes);

async function bootstrap() {
  const cleaned = await dockerProvider.cleanupOrphanContainers();
  if (cleaned > 0) {
    console.log(`[CompilerEngine] Cleaned up ${cleaned} orphan execution container(s).`);
  }

  const bindHost = process.env.COMPILER_BIND_HOST || "127.0.0.1";
  const server = app.listen(env.PORT, bindHost, () => {
    console.log(`[CompilerEngine] Docker execution manager listening on ${bindHost}:${env.PORT}`);
  });

  const shutdown = async () => {
    await dockerProvider.cleanupOrphanContainers();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap();
