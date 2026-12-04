export const MAIL_QUEUE = 'mail';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** e.g. the sender of a contact-form message, so support can reply directly. */
  replyTo?: string;
}
