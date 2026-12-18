'use strict';

const { spawnSync } = require('node:child_process');
const { parse } = require('dotenv');
const { readFileSync } = require('node:fs');
const { check } = require('../scripts/preflight');
const { getBullMQConnection } = require('../src/core/jobs/jobQueue');

// Deliberately synthetic labels. These checks never initialize any provider.
const sample = {
  NODE_ENV: 'staging', API_BASE_URL: 'https://api.pilot-fixture.dev',
  ALLOWED_ORIGINS: 'https://pilot-fixture.dev,https://api.pilot-fixture.dev',
  MONGODB_URI: 'mongodb+srv://synthetic@db.invalid/pilot',
  REDIS_URL: 'rediss://test%40tenant:fake%3Asecret@cache.invalid:6380/3',
  CLERK_SECRET_KEY: 'sk_test_fixture', CLERK_WEBHOOK_SECRET: 'whsec_fixture',
  AWS_ACCESS_KEY_ID: 'fixture', AWS_SECRET_ACCESS_KEY: 'fixture', AWS_REGION: 'ap-south-1',
  S3_BUCKET: 'private-fixture', STORAGE_DRIVER: 's3',
  S3_ACCESS_KEY_ID: 'fixture', S3_SECRET_ACCESS_KEY: 'fixture',
  MSG91_AUTH_KEY: 'fixture', MSG91_TEMPLATE_ID: 'fixture',
  RESEND_API_KEY: 're_fixture', EMAIL_FROM: 'fixture@example.org', EMAIL_FROM_NAME: 'Fixture',
  FIELD_ENCRYPTION_KEY: '01'.repeat(32),
  ADMIN_EMAIL: 'admin@example.org', ADMIN_NAME: 'Synthetic Admin',
  TURN_SERVER_URL: 'turns:relay.invalid:443', TURN_SECRET: 'fixture',
  METERED_DOMAIN: 'relay.invalid', METERED_SECRET_KEY: 'fixture',
};

test('staging and production differ and seed and push checks are opt-in', () => {
  expect(check('staging', sample)).toEqual([]);
  expect(check('staging', { ...sample, NOTIFICATION_PROVIDER: 'expo' }, { push: true })).toEqual([]);
  expect(check('staging', sample, { seedAdmin: true, push: true }))
    .toEqual(['ADMIN_CLERK_ID', 'FIREBASE_SERVICE_ACCOUNT']);
  expect(check('production', sample)).toEqual(['CLERK_SECRET_KEY', 'NODE_ENV']);
  expect(check('production', { ...sample, NODE_ENV: 'production', CLERK_SECRET_KEY: 'sk_live_fixture' }))
    .toEqual([]);
});

test('the reference template, unsupported providers and malformed configuration cannot pass', () => {
  const template = parse(readFileSync(require.resolve('../.env.example')));
  expect(check('staging', { ...template, NODE_ENV: 'staging' })).toEqual(expect.arrayContaining([
    'CLERK_SECRET_KEY', 'TURN_SECRET', 'AWS_SECRET_ACCESS_KEY', 'FIELD_ENCRYPTION_KEY', 'MSG91_AUTH_KEY',
  ]));
  expect(check('staging', {
    ...sample, EMAIL_PROVIDER: 'ses', ALLOWED_ORIGINS: '*', API_BASE_URL: 'https://pilot-fixture.dev/api/v1',
    S3_SECRET_ACCESS_KEY: '', FIREBASE_SERVICE_ACCOUNT: 'broken JSON', REDIS_URL: 'https://cache.invalid',
  })).toEqual([
    'ALLOWED_ORIGINS', 'API_BASE_URL', 'EMAIL_PROVIDER', 'FIREBASE_SERVICE_ACCOUNT',
    'REDIS_URL', 'S3_SECRET_ACCESS_KEY',
  ]);
});

test('the CLI prints only failing setting names without leaking values', () => {
  const result = spawnSync(process.execPath, [require.resolve('../scripts/preflight'), 'staging'], {
    cwd: __dirname, encoding: 'utf8',
    env: { ...sample, CLERK_SECRET_KEY: 'do-not-print', MONGODB_URI: 'sensitive', EMAIL_FROM_NAME: '' },
  });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim().split(/\r?\n/)).toEqual(['CLERK_SECRET_KEY', 'EMAIL_FROM_NAME', 'MONGODB_URI']);
});

test('BullMQ preserves TLS, escaped credentials and database selection for both worker and queue', () => {
  expect(getBullMQConnection(sample.REDIS_URL)).toMatchObject({
    host: 'cache.invalid', port: 6380, username: 'test@tenant', password: 'fake:secret',
    db: 3, tls: {}, maxRetriesPerRequest: null,
  });
  expect(getBullMQConnection('redis://redis:6379')).not.toHaveProperty('tls');
  expect(() => getBullMQConnection('redis://cache.invalid/malformed')).toThrow('Invalid REDIS_URL');
});
