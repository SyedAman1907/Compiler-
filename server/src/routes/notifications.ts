import { Router } from "express";
import {
  listNotifications,
  markRead,
  markAllRead,
} from "../controllers/notification.controller";
import { authenticate, requireAuth } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.get("/", listNotifications);
router.put("/:notificationId/read", markRead);
router.patch("/:notificationId/read", markRead);
router.put("/read-all", markAllRead);
router.post("/read-all", markAllRead);

export default router;
