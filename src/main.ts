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
import { sessionCookieName } from './modules/auth/session-cookie';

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
      .addCookieAuth(
        sessionCookieName(config.get('cookieSecure', { infer: true })),
      )
      .build(),
  );
  if (!config.get('isProd', { infer: true }))
    writeFileSync('./openapi.json', JSON.stringify(document, null, 2));
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: { withCredentials: true },
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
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
