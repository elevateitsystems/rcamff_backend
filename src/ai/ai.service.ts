import { Injectable, Logger } from '@nestjs/common';
import type { AiRunKind, AiRunStatus, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AiError, AiProvider, type AiRequest } from './ai.provider';

export interface AiRunInput<T> {
  kind: AiRunKind;
  promptVersion: string;
  caseId: string;
  attemptId?: string;
  request: AiRequest;
  output: z.ZodType<T>;
  /** Problems that make the reply unusable. Empty array = accept. */
  check?: (output: T) => string[];
}

export type AiRunResult<T> =
  | { ok: true; output: T; runId: string | null }
  | {
      ok: false;
      status: Exclude<AiRunStatus, 'ok'>;
      problems: string[];
      retryable: boolean;
      runId: string | null;
    };

/** Makes one AI call, checks the reply and records it in `ai_runs`. Never throws. */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly provider: AiProvider,
    private readonly prisma: PrismaService,
  ) {}

  async run<T>(input: AiRunInput<T>): Promise<AiRunResult<T>> {
    const started = Date.now();
    const base = {
      kind: input.kind,
      userId: input.request.userId,
      caseId: input.caseId,
      attemptId: input.attemptId,
      promptVersion: input.promptVersion,
    };
    try {
      const reply = await this.provider.ask(input.request);
      const latencyMs = Date.now() - started;
      const parsed = input.output.safeParse(reply.json);
      const problems = parsed.success
        ? (input.check?.(parsed.data) ?? [])
        : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      const ok = parsed.success && problems.length === 0;
      const runId = await this.record({
        ...base,
        ...reply.usage,
        model: reply.model,
        latencyMs,
        status: ok ? 'ok' : 'invalid',
        output: reply.json as Prisma.InputJsonValue,
        error: ok ? null : problems.join('; ').slice(0, 500),
      });
      if (ok) return { ok, output: parsed.data, runId };
      this.logger.warn(
        `${input.kind} reply rejected (${input.caseId}): ${problems.length} problem(s)`,
      );
      return {
        ok: false,
        status: 'invalid',
        problems,
        retryable: true,
        runId,
      };
    } catch (e) {
      const err =
        e instanceof AiError ? e : new AiError('error', (e as Error).message);
      this.logger.warn(
        `${input.kind} call failed (${input.caseId}): ${err.status} ${err.message}`,
      );
      const runId = await this.record({
        ...base,
        ...err.usage,
        model: input.request.model,
        latencyMs: Date.now() - started,
        status: err.status,
        error: err.message.slice(0, 500),
      });
      return {
        ok: false,
        status: err.status,
        problems: [],
        retryable: err.retryable,
        runId,
      };
    }
  }

  /** Logging must never break marking or coaching. */
  private async record(
    data: Prisma.AiRunUncheckedCreateInput,
  ): Promise<string | null> {
    try {
      return (await this.prisma.aiRun.create({ data, select: { id: true } }))
        .id;
    } catch (e) {
      this.logger.error(`could not record AI run: ${(e as Error).message}`);
      return null;
    }
  }
}
