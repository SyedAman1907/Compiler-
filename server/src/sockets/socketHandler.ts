import { Server as IOServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { setE2bCompilerIo } from "../services/compiler/e2b.provider";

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

    socket.on("compiler:join", (sessionId: string) => {
      if (typeof sessionId === "string" && sessionId.trim()) {
        socket.join(`compiler:session:${sessionId.trim()}`);
      }
    });

    socket.on("compiler:leave", (sessionId: string) => {
      if (typeof sessionId === "string" && sessionId.trim()) {
        socket.leave(`compiler:session:${sessionId.trim()}`);
      }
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
