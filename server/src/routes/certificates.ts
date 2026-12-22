import { Router } from "express";
import {
  generateCertificate,
  getCertificate,
  listMyCertificates,
  listCertificates,
} from "../controllers/certificate.controller";
import {
  getPublicCertificateVerification,
  getPublicCertificatePdf,
} from "../services/labRecord.service";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

// Public verification
router.get("/verify/:certificateId", getCertificate);

// Public Lab Record QR Certificate verification (safe metadata + canonical 1-page PDF)
router.get("/lab-verify/:verificationId", async (req, res, next) => {
  try {
    const data = await getPublicCertificateVerification(req.params.verificationId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/lab-verify/:verificationId/pdf", async (req, res, next) => {
  try {
    const { buffer, downloadName } = await getPublicCertificatePdf(req.params.verificationId);
    const inline = req.query.inline !== "0";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename="${downloadName}"`
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

// Authenticated
router.use(authenticate, requireAuth);

router.post("/", generateCertificate);
router.get("/my", listMyCertificates);
router.get("/", authorize("ADMIN", "SUPER_ADMIN", "CLUB_MEMBER"), listCertificates);

export default router;
