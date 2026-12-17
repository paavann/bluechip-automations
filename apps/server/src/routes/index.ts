import { API_ROUTES } from '@bluechip-automations/shared';
import { Router } from 'express';
import { getHealth } from '../controllers/health.controller.js';
import type { NotificationController } from '../controllers/notification.controller.js';
import type { ResumeController } from '../controllers/resume.controller.js';

export function createApiRouter(params: {
  resumeController: ResumeController;
  notificationController: NotificationController;
}): Router {
  const router = Router();

  router.get(API_ROUTES.HEALTH, getHealth);
  router.post(API_ROUTES.PROCESS_RESUME, params.resumeController.process);
  router.get(API_ROUTES.NOTIFICATIONS_PENDING, params.notificationController.listPending);
  router.post(API_ROUTES.NOTIFICATIONS_ACK, params.notificationController.acknowledge);

  return router;
}
