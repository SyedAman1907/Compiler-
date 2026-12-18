import { Router } from "express";
import {
  getProfile,
  updateProfile,
  listUsers,
  suspendUser,
  unsuspendUser,
} from "../controllers/user.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.get("/me", getProfile);
router.put("/me", updateProfile);
router.get("/", authorize("ADMIN", "SUPER_ADMIN", "CLUB_MEMBER"), listUsers);
router.put("/:userId/suspend", authorize("SUPER_ADMIN"), suspendUser);
router.put("/:userId/unsuspend", authorize("SUPER_ADMIN"), unsuspendUser);

export default router;
