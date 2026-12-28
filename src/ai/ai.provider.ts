import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import type { AppConfig } from '../config/app-config';

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

export interface AiRequest {
  model: string;
  /** Same for every request of this kind. */
  system: string;
  /** Same for every student on this case, so the provider can cache it. */
  caseBlock: string;
  userBlock: string;
  schemaName: string;
  /** JSON Schema (OpenAI strict subset). */
  schema: object;
  effort: 'low' | 'medium';
  maxOutputTokens: number;
  timeoutMs: number;
  userId: string;
}

export interface AiReply {
  json: unknown;
  model: string;
  usage: AiUsage;
}

export type AiFailure = 'invalid' | 'refused' | 'timeout' | 'error';

export class AiError extends Error {
  constructor(
    readonly status: AiFailure,
    message: string,
    /** False when trying again cannot help (bad key, unknown model, bad request). */
    readonly retryable = true,
    readonly usage?: AiUsage,
  ) {
    super(message);
  }
}

interface ChatCompletion {
  model?: string;
  choices?: {
    finish_reason?: string;
    message?: { content?: string | null; refusal?: string | null };
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

/**
 * The only file that talks to the AI vendor (OpenAI Chat Completions, structured JSON output).
 * Requests are not stored by OpenAI (`store: false`) and carry only a hashed user id for abuse
 * monitoring. It never retries: the caller decides.
 */
@Injectable()
export class AiProvider {
  private readonly apiKey: string | undefined;
  readonly coachModel: string;
  readonly markingModel: string;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.apiKey = config.get('OPENAI_API_KEY', { infer: true });
    this.coachModel = config.get('OPENAI_MODEL', { infer: true });
    this.markingModel =
      config.get('OPENAI_MARKING_MODEL', { infer: true }) ?? this.coachModel;
  }

  get configured() {
    return Boolean(this.apiKey);
  }

  async ask(req: AiRequest): Promise<AiReply> {
    if (!this.apiKey)
      throw new AiError('error', 'OPENAI_API_KEY is not set', false);

    let res: Response;
    let data: ChatCompletion;
    try {
      res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(req.timeoutMs),
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: req.model,
          reasoning_effort: req.effort,
          max_completion_tokens: req.maxOutputTokens,
          store: false,
          safety_identifier: createHash('sha256')
            .update(`wxr:${req.userId}`)
            .digest('hex')
            .slice(0, 32),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: req.schemaName,
              strict: true,
              schema: req.schema,
            },
          },
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.caseBlock },
            { role: 'user', content: req.userBlock },
          ],
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { code?: string; message?: string };
        };
        throw new AiError(
          'error',
          `OpenAI ${res.status}: ${body.error?.code ?? ''} ${body.error?.message?.slice(0, 200) ?? ''}`.trim(),
          res.status === 408 || res.status === 429 || res.status >= 500,
        );
      }
      data = (await res.json()) as ChatCompletion;
    } catch (e) {
      if (e instanceof AiError) throw e;
      const err = e as Error;
      if (err.name === 'TimeoutError' || err.name === 'AbortError')
        throw new AiError('timeout', `No reply within ${req.timeoutMs} ms`);
      throw new AiError('error', `Request failed: ${err.message}`);
    }

    const usage: AiUsage = {
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      cachedTokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    };
    const choice = data.choices?.[0];
    if (choice?.message?.refusal || choice?.finish_reason === 'content_filter')
      throw new AiError('refused', 'The model refused', true, usage);
    if (choice?.finish_reason !== 'stop' || !choice.message?.content)
      throw new AiError(
        'invalid',
        `No usable output (${choice?.finish_reason ?? 'no choice'})`,
        true,
        usage,
      );
    try {
      return {
        json: JSON.parse(choice.message.content) as unknown,
        model: data.model ?? req.model,
        usage,
      };
    } catch {
      throw new AiError('invalid', 'Reply is not valid JSON', true, usage);
    }
  }
}
