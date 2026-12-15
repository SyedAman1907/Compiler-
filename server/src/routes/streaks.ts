import { Router } from "express";
import { getStreak, updateStreak } from "../controllers/streak.controller";
import { authenticate, requireAuth } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.get("/", getStreak);
router.post("/update", updateStreak);

export default router;
