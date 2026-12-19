import type { HealthResponse } from '@bluechip-automations/shared';
import type { Request, Response } from 'express';

export function createHealthHandler(extensionVersion: string | null) {
  return (_req: Request, res: Response): void => {
    const payload: HealthResponse = {
      status: 'OK',
      service: 'bluechip-automations-server',
      timestamp: new Date().toISOString(),
      ...(extensionVersion ? { extensionVersion } : {})
    };
    res.json(payload);
  };
}
