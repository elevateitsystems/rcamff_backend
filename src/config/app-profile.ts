import { Logger } from '@nestjs/common';

const env = (...keys: string[]) =>
  keys.map((k) => process.env[k]).find((v) => v && v.trim()) || null;

/** Application / developer profile shown at startup and in the API docs. */
export function getAppProfile() {
  return {
    appName: env('APP_NAME') ?? 'WriteXrayReports',
    appEnv: env('APP_ENV', 'NODE_ENV') ?? 'development',
    appUrl: env('APP_URL'),
    clientUrl: env('CLIENT_APP_URL'),
    appVersion: env('APP_VERSION', 'npm_package_version'),
    developerName:
      env(
        'APP_DEVELOPER_NAME',
        'App_Developer_Name',
        'DEVELOPER_NAME',
        'AUTHOR_NAME',
      ) ?? 'Sazedul Islam',
    developerEmail:
      env(
        'APP_DEVELOPER_EMAIL',
        'App_Developer_Email',
        'DEVELOPER_EMAIL',
        'AUTHOR_EMAIL',
      ) ?? 'sazedulislam9126@gmail.com',
    developerPhone:
      env('APP_DEVELOPER_PHONE', 'DEVELOPER_PHONE', 'AUTHOR_PHONE') ??
      '01786549126',
    developerWebsite:
      env('APP_DEVELOPER_WEBSITE', 'DEVELOPER_WEBSITE', 'AUTHOR_WEBSITE') ??
      'https://sazedulislam.me',
    companyName: env('APP_COMPANY', 'COMPANY_NAME') ?? "Sazed Creation's",
  };
}

export function logAppProfile(port: number) {
  const logger = new Logger('Bootstrap');
  const p = getAppProfile();
  const lines = [
    `Application : ${p.appName}`,
    `Environment : ${p.appEnv}`,
    `API URL     : ${p.appUrl || `http://localhost:${port}`}`,
    `Client URL  : ${p.clientUrl || 'not set'}`,
    `Version     : ${p.appVersion || 'not set'}`,
    `Company     : ${p.companyName}`,
    `Developer   : ${p.developerName}`,
    `Contact     : ${p.developerEmail}`,
    `Phone       : ${p.developerPhone}`,
    `Website     : ${p.developerWebsite}`,
  ];
  logger.log('----------------------------------------');
  lines.forEach((line) => logger.log(line));
  logger.log('----------------------------------------');
}
