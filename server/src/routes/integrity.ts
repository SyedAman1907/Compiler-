import { Router } from "express";
import { integrityController } from "../controllers/integrity.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/events", integrityController.logIntegrityEvent);
router.get("/events", authorize("SUPER_ADMIN", "CLUB_MEMBER"), integrityController.listIntegrityEvents);

export default router;
