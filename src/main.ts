import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { writeFileSync } from 'fs';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import type { AppConfig } from './config/app-config';
import { getAppProfile, logAppProfile } from './config/app-profile';

function setupSwagger(app: NestExpressApplication, config: AppConfig) {
  const profile = getAppProfile();
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(`${profile.appName} API`)
      .setDescription(
        [
          `${profile.appName} API documentation`,
          `Company: ${profile.companyName}`,
          `Maintainer: ${profile.developerName}`,
          `Contact: ${profile.developerEmail}`,
        ].join(' | '),
      )
      .setVersion(profile.appVersion ?? '1.0')
      .addBearerAuth({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Paste the accessToken from POST /auth/login (without the "Bearer " prefix).',
      })
      .addTag(
        'Auth',
        'Sign up, log in (access + refresh tokens), refresh, log out, password reset and change',
      )
      .addTag('Me', 'Profile and settings of the signed-in user')
      .addTag('Pricing', 'Public plans and Examiner top-up products (AUD)')
      .addTag('Billing', 'Entitlements, billing history and Stripe Checkout')
      .addTag(
        'Cases',
        'Case library (student-safe), Gold Standard and faculty attribution',
      )
      .addTag('Coach drafts', 'Coach Mode drafts (autosave)')
      .addTag('Reports', 'Submitted reports, marking feedback and progress')
      .addTag(
        'Examiner attempts',
        'Timed Examiner Mode: start, autosave, submit; expired attempts are auto-submitted',
      )
      .addTag('Learning', 'Saved items and recently viewed learning content')
      .addTag(
        'Learning resources',
        'Knowledge Base, glossary, toolkit, testimonials and support (public)',
      )
      .addTag('Study Buddy', 'Referral code, invitations and rewards')
      .addTag(
        'AI Coach',
        'Radiographic Coach in Coach Mode (OpenAI; never reveals the diagnosis)',
      )
      .addTag('Admin · Dashboard', 'Admin only')
      .addTag(
        'Admin · Cases',
        'Admin only — full case content including hidden marking fields',
      )
      .addTag('Admin · Knowledge Base', 'Admin only — articles and CSV import')
      .addTag('Admin · Glossary', 'Admin only')
      .addTag('Admin · Toolkit', 'Admin only')
      .addTag('Admin · Testimonials', 'Admin only')
      .addTag('Admin · Uploads', 'Admin only — images, PDFs and videos (MinIO)')
      .addTag('Admin · Pricing', 'Admin only')
      .addTag(
        'Admin · Members',
        'Admin only — student and admin accounts, Examiner attempt adjustments',
      )
      .addTag(
        'Admin · Faculty',
        'Admin only — faculty credited on cases (not user accounts)',
      )
      .addTag('Admin · Payments', 'Admin only — payments and refunds')
      .addTag('Health', 'Liveness / readiness')
      .build(),
  );
  if (!config.get('isProd', { infer: true }))
    writeFileSync('./openapi.json', JSON.stringify(document, null, 2));
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // Stripe webhook signatures are computed over the exact bytes
  });
  const config = app.get<AppConfig>(ConfigService);

  configureApp(app);
  if (config.get('swaggerEnabled', { infer: true })) setupSwagger(app, config);

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  logAppProfile(port);
}

process.on('unhandledRejection', (reason) => {
  new Logger('Process').error(
    `Unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}`,
  );
});

void bootstrap();
