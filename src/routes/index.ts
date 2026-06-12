import { Router } from "express";
import * as prController from "../controllers/prController";
import { handleGitHubWebhook } from "../controllers/webhookController";

const router = Router();

router.get("/pull-requests", prController.list);
router.get("/pull-requests/:id", prController.getById);
router.post("/pull-requests", prController.create);
router.patch("/pull-requests/:id/status", prController.updateStatus);

router.post("/webhooks/github", handleGitHubWebhook);

export default router;
