import type { HealthResponse } from '@bluechip-automations/shared';
import type { Request, Response } from 'express';
import type { StateRepository } from '../repositories/state.repository.js';

export function createHealthHandler(
  extensionVersion: string | null,
  stateRepository: StateRepository
) {
  return async (_req: Request, res: Response): Promise<void> => {
    const resumeResetAt = await stateRepository.getResumeResetAt();
    const payload: HealthResponse = {
      status: 'OK',
      service: 'bluechip-automations-server',
      timestamp: new Date().toISOString(),
      ...(extensionVersion ? { extensionVersion } : {}),
      resumeResetAt
    };
    res.json(payload);
  };
}
