/**
 * Offline, dependency-free release checks. The EAS pre-install hook runs
 * before node_modules exists. Do not log values from the environment.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const folders = {
  patient: 'movement-with-physios-patient',
  therapist: 'movement-with-physios/apps/therapist',
};

function hostname(value) {
  return value.length <= 253 && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(value) &&
    value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// The REST and both Socket.IO clients append their own paths to this origin.
// Reject common local and documentation addresses. DNS and TLS are not probed.
function apiOrigin(value) {
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return hostname(url.hostname) &&
    !/(^|\.)(localhost|local|lan|internal|test|invalid|example|example\.(com|net|org))$/i.test(url.hostname);
}

function clerkKey(value, production) {
  const match = /^pk_(test|live)_([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || (production && match[1] !== 'live')) return false;
  const decoded = Buffer.from(match[2], 'base64').toString('utf8');
  return decoded.endsWith('$') && hostname(decoded.slice(0, -1));
}

export function checkRelease({ profile, role, expo, env, otherProjectId }) {
  const problems = [];
  if (!['preview', 'production'].includes(profile)) problems.push('Choose preview or production.');
  if (!Object.hasOwn(folders, role) || expo.android?.package !== 'com.mwp.' + role) {
    problems.push('Check the app directory and Android package name for this role.');
  }
  const project = expo.extra?.eas?.projectId;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(project) ||
      /^0{8}-(?:0{4}-){3}0{12}$/.test(project)) {
    problems.push('Link this app to its own Expo project and verify extra.eas.projectId.');
  } else if (project === otherProjectId) {
    problems.push('Patient and therapist must have distinct Expo project IDs.');
  }
  if (!apiOrigin(env.EXPO_PUBLIC_API_BASE_URL || '')) {
    problems.push('Set EXPO_PUBLIC_API_BASE_URL to the HTTPS server origin without an API path.');
  }
  if (!clerkKey(env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY || '', profile === 'production')) {
    problems.push(profile === 'production'
      ? 'Set a live EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY for production.'
      : 'Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY for the preview environment.');
  }
  if (Object.keys(env).some(name => /^EXPO_PUBLIC_.*(SECRET|PASSWORD|PRIVATE_KEY|ACCESS_TOKEN|SIGNING_KEY)/i.test(name))) {
    problems.push('Remove credentials from public client variables.');
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const role = Object.keys(folders).find(key => process.cwd() === resolve(root, folders[key]));
  if (!role) {
    console.error('Run the release check from the patient or therapist app directory.');
    process.exitCode = 1;
  } else {
    const config = key => JSON.parse(readFileSync(resolve(root, folders[key], 'app.json'), 'utf8')).expo;
    const other = role === 'patient' ? 'therapist' : 'patient';
    const profile = process.argv[2] || process.env.EAS_BUILD_PROFILE;
    const problems = checkRelease({
      role, profile, expo: config(role), env: process.env, otherProjectId: config(other).extra?.eas?.projectId,
    });
    if (problems.length) {
      console.error('Release configuration incomplete for ' + role + ':');
      for (const problem of problems) console.error('- ' + problem);
      process.exitCode = 1;
    } else {
      console.log(role + ' ' + profile + ' configuration passed offline checks. No service or signing key was verified.');
    }
  }
}
