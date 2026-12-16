'use strict';

// Every Jest worker uses synthetic config. Never load a developer's live keys.
const { randomBytes } = require('node:crypto');

Object.assign(process.env, {
  NODE_ENV: 'test',
  ALLOWED_ORIGINS: 'http://localhost:3000',
  MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
  REDIS_URL: 'redis://127.0.0.1:1',
  CLERK_SECRET_KEY: 'clerk-test',
  CLERK_WEBHOOK_SECRET: 'whsec_' + randomBytes(32).toString('base64'),
  AWS_ACCESS_KEY_ID: 'test',
  AWS_SECRET_ACCESS_KEY: 'test',
  S3_BUCKET: 'test',
  FIREBASE_SERVICE_ACCOUNT: '{}',
  MSG91_AUTH_KEY: 'test',
  MSG91_TEMPLATE_ID: 'test',
  RESEND_API_KEY: 'test',
  EMAIL_FROM: 'tests@example.com',
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_NAME: 'Test Admin',
  TURN_SERVER_URL: 'turn:localhost',
  TURN_SECRET: 'test',
  METERED_DOMAIN: 'localhost',
  METERED_SECRET_KEY: 'test',
  STORAGE_DRIVER: 'local',
});
