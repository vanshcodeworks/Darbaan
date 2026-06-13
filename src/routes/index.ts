import { Router } from "express";
import * as prController from "../controllers/prController";
import * as repoController from "../controllers/repoController";
import * as appController from "../controllers/appController";
import { handleGitHubWebhook } from "../controllers/webhookController";

const router = Router();

router.get("/pull-requests", prController.list);
router.get("/pull-requests/:id", prController.getById);
router.post("/pull-requests", prController.create);
router.patch("/pull-requests/:id/status", prController.updateStatus);

router.post("/webhooks/github", handleGitHubWebhook);

router.get("/stats", prController.getStats);
router.get("/feedback", prController.getFeedback);
router.post("/feedback", prController.submitFeedback);

router.get("/repos", repoController.list);
router.post("/repos", repoController.create);
router.get("/repos/:id", repoController.getById);
router.put("/repos/:id/config", repoController.updateConfig);
router.post("/repos/:id/fetch-config", repoController.fetchConfigFromGitHub);
router.delete("/repos/:id", repoController.remove);

router.get("/github/app/manifest", appController.manifest);
router.get("/github/app/manifest.json", appController.manifestJson);
router.post("/github/app/callback", appController.callback);
router.post("/github/app/credentials", appController.saveCredentials);

router.get("/tuning", prController.getTuningStats);
router.get("/tuning/false-positives", prController.getFalsePositives);

export default router;
