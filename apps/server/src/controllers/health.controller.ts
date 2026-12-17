import type { HealthResponse } from '@bluechip-automations/shared';
import type { Request, Response } from 'express';

export function getHealth(_req: Request, res: Response): void {
  const payload: HealthResponse = {
    status: 'OK',
    service: 'bluechip-automations-server',
    timestamp: new Date().toISOString()
  };
  res.json(payload);
}
