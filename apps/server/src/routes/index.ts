import { API_ROUTES } from '@bluechip-automations/shared';
import { Router, type RequestHandler } from 'express';
import type { BackfillController } from '../controllers/backfill.controller.js';
import type { NotificationController } from '../controllers/notification.controller.js';
import type { ResumeController } from '../controllers/resume.controller.js';

export function createApiRouter(params: {
  healthHandler: RequestHandler;
  resumeController: ResumeController;
  notificationController: NotificationController;
  backfillController: BackfillController;
}): Router {
  const router = Router();

  router.get(API_ROUTES.HEALTH, params.healthHandler);
  router.post(API_ROUTES.PROCESS_RESUME, params.resumeController.process);
  router.get(API_ROUTES.NOTIFICATIONS_PENDING, params.notificationController.listPending);
  router.post(API_ROUTES.NOTIFICATIONS_ACK, params.notificationController.acknowledge);
  router.get(API_ROUTES.DEV_BACKFILL, params.backfillController.list);
  router.post(API_ROUTES.DEV_BACKFILL, params.backfillController.create);
  router.get(API_ROUTES.DEV_BACKFILL_PENDING, params.backfillController.getPending);
  router.post(API_ROUTES.DEV_BACKFILL_ACK, params.backfillController.acknowledge);

  return router;
}
