import { Router } from "express";
import {
  generateCertificate,
  getCertificate,
  listMyCertificates,
  listCertificates,
} from "../controllers/certificate.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

// Public verification
router.get("/verify/:certificateId", getCertificate);

// Authenticated
router.use(authenticate, requireAuth);

router.post("/", generateCertificate);
router.get("/my", listMyCertificates);
router.get("/", authorize("ADMIN", "SUPER_ADMIN", "CLUB_MEMBER"), listCertificates);

export default router;
