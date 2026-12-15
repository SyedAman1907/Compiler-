import { Router } from "express";
import { clubController } from "../controllers/club.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.get("/", clubController.listClubs);
router.get("/:clubId", clubController.getClub);

router.use(authenticate, requireAuth);
router.post("/", authorize("SUPER_ADMIN", "CLUB_MEMBER"), clubController.createClub);
router.post("/:clubId/join", clubController.joinClub);

export default router;
