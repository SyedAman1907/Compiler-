import { Server as IOServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { e2bCompiler, setE2bCompilerIo } from "../services/compiler/e2b.provider";

export interface AuthenticatedSocket extends Socket {
  user?: {
    id: string;
    email: string;
    role: string;
  };
}

export function socketHandler(io: IOServer): void {
  setE2bCompilerIo(io);
  io.use(async (socket: AuthenticatedSocket, next) => {
    const token = socket.handshake.auth.token || socket.handshake.query.token;
    if (!token) {
      return next(new Error("Authentication required"));
    }
    try {
      const decoded = jwt.verify(token as string, env.JWT_ACCESS_SECRET) as any;
      socket.user = {
        id: decoded.userId,
        email: decoded.email,
        role: decoded.role,
      };
      next();
    } catch {
      return next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket: AuthenticatedSocket) => {
    const user = socket.user;
    logger.info("[Socket] Connected", { userId: user?.id, socketId: socket.id });

    // Join user-specific room for targeted emissions (e.g. fullscreen state)
    if (user?.id) {
      socket.join(`user:${user.id}`);
    }

    socket.on("join:contest", (contestId: string) => {
      socket.join(`contest:${contestId}`);
    });

    socket.on("leave:contest", (contestId: string) => {
      socket.leave(`contest:${contestId}`);
    });

    socket.on("join:submission", (submissionId: string) => {
      socket.join(`submission:${submissionId}`);
    });

    socket.on("join:leaderboard", (contestId: string) => {
      socket.join(`leaderboard:${contestId}`);
    });

    // Battle rooms
    socket.on("join:battle", (battleId: string) => {
      socket.join(`battle:${battleId}`);
    });

    socket.on("leave:battle", (battleId: string) => {
      socket.leave(`battle:${battleId}`);
    });

    // Battle invitation events
    socket.on("battle:invitation", async (payload: { battleId: string; toUserId: string; roomCode?: string }) => {
      if (!payload?.battleId || !payload?.toUserId || !user?.id) return;
      try {
        // Emit to the invited user's matchmaking room
        io.to(`matchmaking:user:${payload.toUserId}`).emit("battle:invitation", {
          battleId: payload.battleId,
          fromUserId: user.id,
          fromUserName: (user as any)?.fullName || "Unknown",
          roomCode: payload.roomCode || null,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    socket.on("battle:invitation:respond", async (payload: { battleId: string; fromUserId: string; accepted: boolean; roomCode?: string }) => {
      if (!payload?.battleId || !payload?.fromUserId || !user?.id) return;
      try {
        
        io.to(`matchmaking:user:${payload.fromUserId}`).emit("battle:invitation:response", {
          battleId: payload.battleId,
          toUserId: user.id,
          toUserName: (user as any)?.fullName || "Unknown",
          accepted: payload.accepted,
          roomCode: payload.roomCode || null,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    // Battle ready check
    socket.on("battle:ready", (payload: { battleId: string; userId: string; ready: boolean }) => {
      if (!payload?.battleId || !user?.id) return;
      try {
        
        io.to(`battle:${payload.battleId}`).emit("battle:ready", {
          battleId: payload.battleId,
          userId: payload.userId,
          ready: payload.ready,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    // Battle progress (submission updates during battle)
    socket.on("battle:progress", (payload: { battleId: string; userId: string; score: number; problemsSolved: number }) => {
      if (!payload?.battleId || !user?.id) return;
      try {
        
        io.to(`battle:${payload.battleId}`).emit("battle:progress", {
          battleId: payload.battleId,
          userId: payload.userId,
          score: payload.score,
          problemsSolved: payload.problemsSolved,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    // Battle reconnection
    socket.on("battle:reconnect", (payload: { battleId: string }) => {
      if (!payload?.battleId || !user?.id) return;
      try {
        socket.join(`battle:${payload.battleId}`);
        
        io.to(`battle:${payload.battleId}`).emit("battle:reconnect", {
          battleId: payload.battleId,
          userId: user.id,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    socket.on("join:matchmaking", () => {
      socket.join(`matchmaking:user:${user?.id}`);
    });

    socket.on("leave:matchmaking", () => {
      socket.leave(`matchmaking:user:${user?.id}`);
    });

    // Collaborative editing rooms (Yjs-backed)
    socket.on("join:room", (roomId: string) => {
      socket.join(`room:${roomId}`);
    });

    socket.on("leave:room", (roomId: string) => {
      socket.leave(`room:${roomId}`);
    });

    socket.on("compiler:join", (payload: string | { sessionId: string; cursor?: number }) => {
      const sessionId = typeof payload === "string" ? payload : payload?.sessionId;
      const cursor = typeof payload === "object" ? Number(payload?.cursor || 0) : 0;
      if (!sessionId || !user?.id) return;
      if (!e2bCompiler.verifySessionOwner(sessionId, user.id)) {
        socket.emit("compiler:error", { sessionId, message: "Unauthorized session access" });
        return;
      }
      socket.join(`compiler:session:${sessionId}`);
      if (cursor >= 0) {
        try {
          const replay = e2bCompiler.getSessionOutput(sessionId, user.id, cursor);
          for (const chunk of replay.chunks) {
            socket.emit("compiler:output", { sessionId, chunk, nextCursor: replay.nextCursor });
          }
          if (replay.status !== "RUNNING") {
            socket.emit("compiler:exit", {
              sessionId,
              status: replay.status,
              exitCode: replay.exitCode,
              executionTimeMs: replay.executionTimeMs,
            });
          }
        } catch {}
      }
    });

    socket.on("compiler:stdin", async (payload: { sessionId: string; input: string; eof?: boolean }) => {
      if (!payload?.sessionId || !user?.id) return;
      if (!e2bCompiler.verifySessionOwner(payload.sessionId, user.id)) return;
      try {
        await e2bCompiler.sendSessionStdin(
          payload.sessionId,
          user.id,
          String(payload.input ?? ""),
          Boolean(payload.eof)
        );
      } catch (err) {
        socket.emit("compiler:error", {
          sessionId: payload.sessionId,
          message: err instanceof Error ? err.message : "Failed to forward input",
        });
      }
    });

    socket.on("compiler:stop", async (sessionId: string) => {
      if (!sessionId || !user?.id) return;
      if (!e2bCompiler.verifySessionOwner(sessionId, user.id)) return;
      await e2bCompiler.terminateSession(sessionId, "STOPPED");
      io.to(`compiler:session:${sessionId}`).emit("compiler:exit", {
        sessionId,
        status: "CANCELLED",
        exitCode: null,
      });
    });

    socket.on("compiler:resize", async (payload: { sessionId: string; cols: number; rows: number }) => {
      if (!payload?.sessionId || !user?.id) return;
      await e2bCompiler.resizeSession(payload.sessionId, user.id, payload.cols, payload.rows);
    });

    socket.on("compiler:leave", (sessionId: string) => {
      if (typeof sessionId === "string" && sessionId.trim()) {
        socket.leave(`compiler:session:${sessionId.trim()}`);
      }
    });

    // Fullscreen state change events from client
    socket.on("fullscreen:enter", (payload: { mode?: string; sessionId?: string | null }) => {
      if (!user?.id) return;
      try {
        io.to(`user:${user.id}`).emit("fullscreen:enter", {
          userId: user.id,
          mode: payload?.mode || null,
          sessionId: payload?.sessionId || null,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    socket.on("fullscreen:exit", (payload: { mode?: string; sessionId?: string | null }) => {
      if (!user?.id) return;
      try {
        io.to(`user:${user.id}`).emit("fullscreen:exit", {
          userId: user.id,
          mode: payload?.mode || null,
          sessionId: payload?.sessionId || null,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    });

    socket.on("disconnect", () => {
      logger.info("[Socket] Disconnected", { userId: user?.id, socketId: socket.id });
    });

    socket.on("error", (err) => {
      logger.error(`[Socket] ${user?.id} error:`, err instanceof Error ? err.message : String(err));
    });
  });

  /**
   * Helper to emit to a battle room.
   */
  (io as any).toBattle = (battleId: string, event: string, data: any) => {
    io.to(`battle:${battleId}`).emit(event, data);
  };

  /**
   * Helper to emit to a contest room.
   */
  (io as any).toContest = (contestId: string, event: string, data: any) => {
    io.to(`contest:${contestId}`).emit(event, data);
  };

  /**
   * Helper to emit to a collaborative room.
   */
  (io as any).toRoom = (roomId: string, event: string, data: any) => {
    io.to(`room:${roomId}`).emit(event, data);
  };
}
