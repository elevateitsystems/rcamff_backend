import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import type { AppConfig } from '../../config/app-config';

export interface CoachReplyJson {
  title: string;
  text: string;
  bullets: string[];
}

const REPLY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'text', 'bullets'],
  properties: {
    title: { type: 'string', description: 'Short heading, max 60 characters' },
    text: { type: 'string', description: '1–4 sentences of coaching' },
    bullets: {
      type: 'array',
      description: '0–5 short checklist items or prompts',
      items: { type: 'string' },
    },
  },
} as const;

/**
 * Minimal OpenAI Chat Completions client (structured JSON output). Requests are not stored by
 * OpenAI (`store: false`) and carry only a hashed user id for abuse monitoring.
 */
@Injectable()
export class OpenAiService {
  private readonly logger = new Logger(OpenAiService.name);
  private readonly apiKey: string | undefined;
  readonly model: string;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.apiKey = config.get('OPENAI_API_KEY', { infer: true });
    this.model = config.get('OPENAI_MODEL', { infer: true });
  }

  get configured() {
    return Boolean(this.apiKey);
  }

  /** Returns the parsed reply, or null on any failure (the caller falls back to the built-in guide). */
  async coachReply(
    system: string,
    user: string,
    userId: string,
  ): Promise<CoachReplyJson | null> {
    if (!this.apiKey) return null;
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(25_000),
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          reasoning_effort: 'low',
          max_completion_tokens: 1500,
          store: false,
          safety_identifier: createHash('sha256')
            .update(`wxr:${userId}`)
            .digest('hex')
            .slice(0, 32),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'coach_reply',
              strict: true,
              schema: REPLY_SCHEMA,
            },
          },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: { code?: string; message?: string };
        };
        this.logger.warn(
          `OpenAI ${res.status}: ${body.error?.code ?? ''} ${body.error?.message?.slice(0, 200) ?? ''}`,
        );
        return null;
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string; refusal?: string } }[];
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return null;
      const parsed = JSON.parse(content) as CoachReplyJson;
      if (typeof parsed.text !== 'string' || !parsed.text.trim()) return null;
      return {
        title: String(parsed.title ?? '').slice(0, 80),
        text: parsed.text.slice(0, 1200),
        bullets: (Array.isArray(parsed.bullets) ? parsed.bullets : [])
          .filter((b) => typeof b === 'string' && b.trim())
          .slice(0, 6)
          .map((b) => b.slice(0, 300)),
      };
    } catch (e) {
      this.logger.warn(`OpenAI request failed: ${(e as Error).message}`);
      return null;
    }
  }
}
