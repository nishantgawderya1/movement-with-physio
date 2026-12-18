import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { invitation } from '../server/auth.mjs'

const repository = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const roles = ['Patient', 'Therapist']
const usage =
  'Usage  node scripts/issue-invitations.mjs <https-origin> <absolute-private-directory>'

function outside(path) {
  const part = relative(repository, path)
  return isAbsolute(part) || part === '..' || part.startsWith('..' + sep)
}

export function privateDirectory(path) {
  if (
    !isAbsolute(path) ||
    /^[\\/]{2}/.test(path) ||
    (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path))
  )
    throw new Error()
  const target = resolve(path)
  if (!outside(target)) throw new Error()
  let parent = target
  while (!existsSync(parent)) {
    if (dirname(parent) === parent) throw new Error()
    parent = dirname(parent)
  }
  // Resolve existing symlinks/junctions before creating any missing directories.
  if (!outside(resolve(realpathSync(parent), relative(parent, target)))) throw new Error()
  mkdirSync(target, { recursive: true, mode: 0o700 })
  const root = realpathSync(target)
  if (!outside(root)) throw new Error()
  return root
}

function letter(role, origin, code, until) {
  const loopback = new URL(origin).hostname === '127.0.0.1'
  const local = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(new URL(origin).hostname)
  const access = local
    ? 'Install Movement LAN on an Android phone. Join the same Wi-Fi as the host laptop. The organizer must start the LAN server first. No system certificate installation is needed.'
    : origin + '/'
  const first = local
    ? 'Open Movement LAN.'
    : loopback
      ? 'Open the link on this computer.'
      : 'Open the link in your browser.'
  const exercise =
    role === 'Patient'
      ? 'Open Exercises after the therapist assigns a movement. Choose Try sample replay, then Save as replay. You can test this without doing the exercise.'
      : 'Open Patients, select the test patient and choose Assign exercise. Set a fictional repetition target. Ask the other tester to save a sample replay and check the result is labeled as a replay.'
  return `Movement With Physios | ${role} invitation

Private two-phone test only. Keep this code to yourself. Use pseudonyms and fictional details. Do not enter medical records or real home addresses.

${access}

Your one-time ${role.toLowerCase()} code
${code.match(/.{4}/g).join('-')}

Activate before ${until} UTC.

1. ${first} If you see Sign in, choose Use an invitation.
2. Paste the code. Choose a screen name of 2 to 40 characters and a unique username of 3 to 32 characters. Use English letters, numbers, dots, underscores or hyphens for the username.
3. Choose a unique password of 12 to 128 characters. Tap Activate invitation. Keep your login details private. Next time, sign in with your username and password.

After both testers activate, open Appointments and choose Join call for the confirmed test visit. With both testers' consent, tap Use camera and microphone. The camera, microphone and speaker start on. Use headphones if the phones are nearby.

${exercise}

Sign out after testing. This pilot is not for clinical care.
`
}

// Reserve both files before writing either code. On failure, clean up only
// files opened by this invocation, never an existing or replacement file.
function publish(files) {
  if (files.some((file) => existsSync(file.path))) throw new Error()
  const opened = []
  let complete = false
  try {
    for (const file of files) {
      const fd = openSync(file.path, 'wx', 0o600)
      opened.push({ ...file, fd, identity: fstatSync(fd) })
    }
    for (const file of opened) writeFileSync(file.fd, file.body, 'utf8')
    complete = true
  } finally {
    for (const file of opened) {
      closeSync(file.fd)
      if (complete) continue
      const actual = lstatSync(file.path, { throwIfNoEntry: false })
      if (actual?.dev === file.identity.dev && actual.ino === file.identity.ino)
        unlinkSync(file.path)
    }
  }
}

export function issueInvitations(address, folder, env) {
  if (
    !address ||
    !folder ||
    !(
      /^https:\/\/[^/\\?#@\s]+\/?$/i.test(address) ||
      /^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(address)
    )
  )
    throw new Error()
  const { origin } = new URL(address)
  const { CONNECT_MASTER: master, CONNECT_INVITE_UNTIL: expiry } = env
  const expires = Number(expiry)
  if (
    !/^[a-f0-9]{64}$/i.test(master || '') ||
    !/^\d+$/.test(expiry || '') ||
    !Number.isSafeInteger(expires) ||
    expires <= Date.now()
  )
    throw new Error()
  const until = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(expires)
  const key = Buffer.from(master, 'hex')
  const root = privateDirectory(folder)
  publish(
    roles.map((role) => ({
      path: join(root, role + '-Invitation.txt'),
      body: letter(role, origin, invitation(key, role.toLowerCase()), until),
    })),
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error()
    issueInvitations(process.argv[2], process.argv[3], process.env)
    console.log(
      'Created Patient-Invitation.txt and Therapist-Invitation.txt. Share each file privately.',
    )
  } catch {
    // Never print raw exceptions, input paths, URLs, codes or environment values.
    console.error(usage)
    console.error(
      'Check CONNECT_MASTER, CONNECT_INVITE_UNTIL, the HTTPS origin and a writable directory outside the repository. Existing invitations cannot be overwritten.',
    )
    process.exitCode = 1
  }
}
