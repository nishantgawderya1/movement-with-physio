import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkRelease } from '../scripts/check-mobile-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (directory, file) => JSON.parse(readFileSync(resolve(directory, file), 'utf8'));
const projectId = 'e21c6cb4-3c43-44e1-8fef-68bfcaa9fafc';
const publicKey = kind => 'pk_' + kind + '_' + Buffer.from('clerk.invalid$').toString('base64');
const keyName = 'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY';
const originName = 'EXPO_PUBLIC_API_BASE_URL';
const release = {
  role: 'patient',
  profile: 'production',
  expo: { android: { package: 'com.mwp.patient' }, extra: { eas: { projectId } } },
  env: { [originName]: 'https://api.mwp-studio.org', [keyName]: publicKey('live') },
};

for (const [role, folder] of [
  ['patient', 'movement-with-physios-patient'],
  ['therapist', 'movement-with-physios/apps/therapist'],
]) {
  const app = resolve(root, folder);
  const { expo } = read(app, 'app.json');
  const eas = read(app, 'eas.json');
  const { scripts } = read(app, 'package.json');
  test(role + ' has Android 16 settings and separate preview and release artifacts', () => {
    assert.equal(expo.android.package, 'com.mwp.' + role);
    assert.ok(Number.isInteger(expo.android.versionCode) && expo.android.versionCode > 0);
    const { android } = expo.plugins.find(p => p[0] === 'expo-build-properties')[1];
    assert.equal(android.minSdkVersion, 24);
    assert.ok(android.targetSdkVersion >= 36);
    assert.ok(android.compileSdkVersion >= android.targetSdkVersion);
    assert.equal(eas.cli.appVersionSource, 'remote');
    assert.equal(eas.build.preview.android.buildType, 'apk');
    assert.equal(eas.build.preview.distribution, 'internal');
    assert.equal(eas.build.production.android.buildType, 'app-bundle');
    assert.equal(eas.build.production.distribution, 'store');
    assert.equal(eas.build.production.android.autoIncrement, true);
    for (const profile of ['preview', 'production']) {
      assert.equal(eas.build[profile].environment, profile);
      assert.equal(eas.build[profile].credentialsSource, 'remote');
      assert.equal(scripts['check:' + profile], scripts['eas-build-pre-install'] + ' ' + profile);
    }
    assert.equal(eas.submit, undefined);
    assert.doesNotMatch(JSON.stringify(scripts), /--auto-submit/);
  });

  test(role + ' EAS hook runs from its nested directory and rejects missing configuration privately', () => {
    const [command, path] = scripts['eas-build-pre-install'].split(' ');
    assert.equal(command, 'node');
    const sentinel = 'sensitive-value-must-stay-out-of-logs';
    const result = spawnSync(process.execPath, [path], {
      cwd: app,
      encoding: 'utf8',
      env: { ...process.env, EAS_BUILD_PROFILE: 'production', [originName]: '', [keyName]: sentinel },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(originName));
    assert.match(result.stderr, new RegExp(keyName));
    assert.equal((result.stderr + result.stdout).includes(sentinel), false);
  });
}

test('preflight permits syntactically valid live settings and isolated preview settings offline', () => {
  assert.deepEqual(checkRelease(release), []);
  assert.deepEqual(checkRelease({
    ...release, profile: 'preview',
    env: { [originName]: 'https://staging.mwp-studio.org:8443/', [keyName]: publicKey('test') },
  }), []);
});

test('production blocks test keys, malformed values, private variables and project collisions', () => {
  for (const value of ['', publicKey('test'), 'pk_live_incomplete', 'fake-secret']) {
    assert.ok(checkRelease({ ...release, env: { ...release.env, [keyName]: value } }).length);
  }
  assert.ok(checkRelease({ ...release, env: { ...release.env, EXPO_PUBLIC_CLERK_SECRET_KEY: 'x' } }).length);
  assert.ok(checkRelease({ ...release, otherProjectId: projectId }).length);
  assert.ok(checkRelease({ ...release, expo: { android: release.expo.android } }).length);
  assert.ok(checkRelease({ ...release, role: 'therapist' }).length);
});

test('rejects local, insecure, placeholder, credentialed and suffixed API locations', () => {
  for (const origin of [
    '', 'http://api.mwp-studio.org', 'https://127.0.0.1:4173', 'https://localhost',
    'https://staging.local', 'https://10.0.0.15', 'https://api.example.com',
    'https://user@api.mwp-studio.org', 'https://api.mwp-studio.org/api/v1',
    'https://api.mwp-studio.org?flag=1', 'https://api.mwp-studio.org#fragment',
  ]) {
    assert.ok(checkRelease({ ...release, env: { ...release.env, [originName]: origin } }).length, origin);
  }
});
