'use strict';

// Configuration only. Never import server.js, connect, seed or call a provider.
const { readFileSync } = require('node:fs');
const { parse } = require('dotenv');
const schema = require('../src/config/envSchema');
const { getBullMQConnection } = require('../src/core/jobs/jobQueue');

const profiles = ['staging', 'production'];
const adapters = {
  AUTH_PROVIDER: 'clerk', STORAGE_PROVIDER: 's3', SMS_PROVIDER: 'msg91',
  VIDEO_PROVIDER: 'webrtc', MESSAGING_PROVIDER: 'socketio',
  EMAIL_PROVIDER: 'resend',
};

function httpsOrigin(value) {
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === value && url.hostname.includes('.') &&
    !/(^|\.)(localhost|local|internal|lan|test|invalid|example|example\.(com|net|org))$/i.test(url.hostname) &&
    !/^[\d.]+$/.test(url.hostname);
}

function check(profile, input, options = {}) {
  const { value: env, error } = schema.validate(input, { abortEarly: false });
  const issues = new Set(error?.details.map(detail => detail.path[0]) || []);
  const need = (name, valid) => { if (!valid) issues.add(name); };
  need('NODE_ENV', profiles.includes(profile) && env.NODE_ENV === profile);
  need('PORT', Number.isInteger(env.PORT) && env.PORT >= 1 && env.PORT <= 65535);
  need('API_BASE_URL', httpsOrigin(env.API_BASE_URL));
  need('ALLOWED_ORIGINS', env.ALLOWED_ORIGINS?.split(',').every(item => httpsOrigin(item.trim())));
  for (const [name, expected] of Object.entries(adapters)) need(name, env[name] === expected);

  // Compare only declared keys. Never echo their contents or arbitrary process variables.
  for (const name of Object.keys(schema.describe().keys)) {
    const value = input[name];
    if (!value) continue;
    need(name, value.trim() && !/(?:x{8,}|^your[-_]|:your[-_]|^change[-_]?me$|EXAMPLEKEY$|^AKIAIOSFODNN7EXAMPLE$)/i.test(value));
  }
  need('MONGODB_URI', /^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/[^/?#\s]+(?:\?[^#\s]*)?$/.test(env.MONGODB_URI));
  try {
    const redis = getBullMQConnection(env.REDIS_URL);
    need('REDIS_URL', Number.isSafeInteger(redis.db) && redis.port > 0);
  } catch {
    issues.add('REDIS_URL');
  }
  need('CLERK_SECRET_KEY', (profile === 'production' ? /^sk_live_.+/ : /^sk_(test|live)_.+/).test(env.CLERK_SECRET_KEY));
  need('CLERK_WEBHOOK_SECRET', /^whsec_.+/.test(env.CLERK_WEBHOOK_SECRET));
  need('RESEND_API_KEY', /^re_.+/.test(env.RESEND_API_KEY));
  need('EMAIL_FROM_NAME', env.EMAIL_FROM_NAME?.trim() && !/[\r\n<>,"]/.test(env.EMAIL_FROM_NAME));
  need('AWS_REGION', input.AWS_REGION?.trim());
  need('TURN_SERVER_URL', /^turns?:[^\s/]+$/.test(env.TURN_SERVER_URL));
  need('METERED_DOMAIN', /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(env.METERED_DOMAIN || ''));
  if (options.seedAdmin) need('ADMIN_CLERK_ID', /^user_[\w-]+$/.test(env.ADMIN_CLERK_ID));
  if (env.STORAGE_DRIVER === 'local') {
    need('STORAGE_PUBLIC_BASE_URL', httpsOrigin(env.STORAGE_PUBLIC_BASE_URL));
    need('STORAGE_LOCAL_DIR', input.STORAGE_LOCAL_DIR?.trim());
  } else if (env.S3_ENDPOINT) {
    need('S3_ENDPOINT', env.S3_ENDPOINT.startsWith('https://'));
  }
  try {
    const service = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    const disabled = service && !Array.isArray(service) && typeof service === 'object' &&
      Object.keys(service).length === 0;
    need('FIREBASE_SERVICE_ACCOUNT', ((!options.push || env.NOTIFICATION_PROVIDER === 'expo') && disabled) ||
      (service?.project_id && service.client_email && service.private_key));
  } catch {
    issues.add('FIREBASE_SERVICE_ACCOUNT');
  }
  return [...issues].sort();
}

function main([profile, ...flags]) {
  if (!profiles.includes(profile) || flags.some(flag => !['--seed-admin', '--push'].includes(flag))) {
    console.error('NODE_ENV');
    return 2;
  }
  let file = {};
  try {
    file = parse(readFileSync('.env.' + profile));
  } catch (error) {
    if (error.code !== 'ENOENT') return 2;
  }
  const issues = check(profile, { ...file, ...process.env }, {
    seedAdmin: flags.includes('--seed-admin'), push: flags.includes('--push'),
  });
  for (const name of issues) console.error(name);
  return issues.length ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { check };
