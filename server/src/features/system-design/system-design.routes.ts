import { Router } from "express";
import { systemDesignController } from "./system-design.controller";
import { authenticate, requireAuth } from "@/middleware/auth";

const router = Router();

router.get("/", systemDesignController.listChallenges);
router.get("/:challengeId", systemDesignController.getChallenge);
router.use(authenticate, requireAuth);
router.post("/:challengeId/submit", systemDesignController.submitDesign);
router.get("/:challengeId/submissions", systemDesignController.getDesignSubmissions);

export default router;
