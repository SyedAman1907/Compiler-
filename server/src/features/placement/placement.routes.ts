import { Router } from "express";
import { placementController } from "./placement.controller";
import { authenticate, requireAuth } from "@/middleware/auth";

const router = Router();

router.get("/roadmaps", placementController.listRoadmaps);
router.get("/roadmaps/:roadmapId", placementController.getRoadmap);
router.get("/questions", placementController.listQuestions);
router.get("/questions/:questionId", placementController.getQuestion);
router.get("/companies", placementController.getCompanies);
router.get("/roles", placementController.getRoles);

export default router;
