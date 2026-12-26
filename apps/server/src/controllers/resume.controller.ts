import type { Request, Response } from 'express';
import { z } from 'zod';
import type { ResumePipelineService } from '../services/resume-pipeline.service.js';

const processResumeBodySchema = z.object({
  candidateName: z.string().min(1),
  threadId: z.string().min(1),
  dedupKey: z.string().min(1),
  alternateDedupKeys: z.array(z.string().min(1)).optional(),
  profileUrl: z.string().min(1).optional(),
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  fileSizeBytes: z.number().nonnegative(),
  fileBase64: z.string().min(1),
  source: z.literal('linkedin-extension'),
  capturedAt: z.string().min(1),
  skipNotify: z.boolean().optional(),
  async: z.boolean().optional()
});

export class ResumeController {
  private readonly pipeline: ResumePipelineService;

  constructor(pipeline: ResumePipelineService) {
    this.pipeline = pipeline;
  }

  process = async (req: Request, res: Response): Promise<void> => {
    const parsed = processResumeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        status: 'error',
        message: 'Invalid resume payload',
        error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      });
      return;
    }

    const result = await this.pipeline.processResume(parsed.data);
    const httpStatus =
      result.status === 'error' ? 500 : result.status === 'queued' ? 202 : 200;
    res.status(httpStatus).json(result);
  };

  getStats = async (_req: Request, res: Response): Promise<void> => {
    const stats = await this.pipeline.getResumeStats();
    res.json(stats);
  };
}
