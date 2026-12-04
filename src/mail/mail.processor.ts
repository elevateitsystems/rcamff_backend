import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { createTransport, Transporter } from 'nodemailer';
import type { AppConfig } from '../config/app-config';
import { MAIL_QUEUE, MailMessage } from './mail.constants';

@Processor(MAIL_QUEUE, { concurrency: 5 })
export class MailProcessor extends WorkerHost {
  private readonly logger = new Logger('Mail');
  private readonly transport: Transporter | null;
  private readonly from: string;

  constructor(@Inject(ConfigService) c: AppConfig) {
    super();
    const port = c.get('MAIL_PORT', { infer: true });
    this.from = `"${c.get('MAIL_FROM_NAME', { infer: true }) ?? c.get('APP_NAME', { infer: true })}" <${c.get('MAIL_FROM_ADDRESS', { infer: true })}>`;
    this.transport = c.get('mailConfigured', { infer: true })
      ? createTransport({
          host: c.get('MAIL_HOST', { infer: true }),
          port,
          secure: port === 465, // implicit TLS on 465, STARTTLS otherwise
          requireTLS: port !== 465,
          auth: {
            user: c.get('MAIL_USERNAME', { infer: true }),
            pass: c.get('MAIL_PASSWORD', { infer: true }),
          },
        })
      : null;
    if (!this.transport)
      this.logger.warn(
        'Mail is not configured: emails will be logged instead of sent (development only).',
      );
  }

  async process(job: Job<MailMessage>): Promise<void> {
    const { to, subject, html, text, replyTo } = job.data;
    if (!this.transport) {
      this.logger.log(`[dev] Email to ${to} — "${subject}"\n${text}`);
      return;
    }
    await this.transport.sendMail({
      from: this.from,
      to,
      subject,
      html,
      text,
      replyTo,
    });
    this.logger.log(`Sent "${subject}" (job ${job.id})`);
  }
}
