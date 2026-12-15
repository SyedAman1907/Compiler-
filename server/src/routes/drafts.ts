import { Router } from "express";
import { getDraft, saveDraft, deleteDraft } from "../controllers/draft.controller";
import { authenticate, requireAuth } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.get("/:problemId", getDraft);
router.post("/:problemId", saveDraft);
router.delete("/:problemId", deleteDraft);

export default router;
