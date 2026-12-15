import { Router } from "express";
import {
  createProposal,
  listProposals,
  getProposal,
} from "../controllers/proposal.controller";
import { authenticate, requireAuth } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/", createProposal);
router.get("/", listProposals);
router.get("/:proposalId", getProposal);

export default router;
