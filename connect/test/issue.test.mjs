import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initialState, invitation, signIn } from '../server/auth.mjs'

const script = fileURLToPath(new URL('../scripts/issue-invitations.mjs', import.meta.url))
const repo = fileURLToPath(new URL('../../', import.meta.url))
const origin = 'https://pilot.invalid'
const master = Buffer.alloc(32, 42)
const expiry = Date.UTC(new Date().getUTCFullYear() + 1, 2, 8, 14, 30)
const env = { CONNECT_MASTER: master.toString('hex'), CONNECT_INVITE_UNTIL: String(expiry) }
const files = ['Patient-Invitation.txt', 'Therapist-Invitation.txt']

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mwp-issue-fixture-'))
  t.after(async () => {
    for (const name of files) {
      try {
        await unlink(join(dir, name))
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    await rmdir(dir)
  })
  return dir
}

function invoke(folder, address = origin, overrides = {}) {
  const result = spawnSync(process.execPath, [script, address, folder], {
    encoding: 'utf8',
    env: { ...env, ...overrides },
    timeout: 15_000,
  })
  if (result.error) throw result.error
  const output = result.stdout + result.stderr
  assert(!output.includes(env.CONNECT_MASTER))
  for (const role of ['patient', 'therapist']) {
    assert(!output.replaceAll('-', '').includes(invitation(master, role)))
  }
  assert(!output.includes('sensitive-fixture'))
  return result.status
}

test('each private file contains only the intended role code and activates the matching server account', async (t) => {
  const dir = await temporary(t)
  assert.equal(invoke(dir, origin + '/'), 0)
  assert.deepEqual((await readdir(dir)).sort(), files)
  const db = initialState()
  for (const file of files) {
    const path = join(dir, file)
    const role = file.split('-')[0].toLowerCase()
    const body = await readFile(path, 'utf8')
    const codes = body.match(/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/gm)
    assert.equal(codes?.length, 1)
    const code = codes[0]
    assert(code.replaceAll('-', '') === invitation(master, role))
    assert(!body.includes(env.CONNECT_MASTER))
    assert(body.includes(origin + '/?activate=1\n'))
    assert(body.includes('8 March ') && body.includes('14:30:00 UTC'))
    assert(body.includes('3 to 32') && body.includes('12 to 128'))
    assert(body.includes('request a visit') && body.includes('Join call'))
    assert.doesNotMatch(body, /replay|fictional|sample|pilot is not/i)
    if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o077, 0)
    const result = await signIn(
      db,
      'activate',
      {
        code,
        name: 'Tester',
        username: 'fixture-' + role,
        password: 'Fixture-only-password',
      },
      master,
      expiry,
    )
    assert.equal(result.role, role)
  }
  assert.equal(db.bookings.length, 0)
})

test('existing files are never replaced and a missing companion is not created on collision', async (t) => {
  for (const existing of files) {
    const dir = await temporary(t)
    await writeFile(join(dir, existing), 'unchanged', { flag: 'wx' })
    assert.equal(invoke(dir), 1)
    assert.deepEqual(await readdir(dir), [existing])
    assert.equal(await readFile(join(dir, existing), 'utf8'), 'unchanged')
  }
})

test('malformed or expired settings fail before any files are created', async (t) => {
  const dir = await temporary(t)
  for (const bad of [
    { CONNECT_MASTER: 'sensitive-fixture' },
    { CONNECT_MASTER: 'z'.repeat(64) },
    { CONNECT_MASTER: env.CONNECT_MASTER + '00' },
    { CONNECT_INVITE_UNTIL: '1' },
    { CONNECT_INVITE_UNTIL: '1e13' },
    { CONNECT_INVITE_UNTIL: '9999999999999999' },
  ])
    assert.equal(invoke(dir, origin, bad), 1)
  assert.deepEqual(await readdir(dir), [])
})

test('rejects non-HTTPS, embedded credentials, deep links, query strings and unsafe destinations', async (t) => {
  const dir = await temporary(t)
  for (const address of [
    'http://pilot.invalid',
    'https://sensitive-fixture@pilot.invalid',
    origin + '/path',
    origin + '?sensitive-fixture',
    origin + '#sensitive-fixture',
  ])
    assert.equal(invoke(dir, address), 1)
  assert.equal(invoke('relative-path'), 1)
  assert.equal(invoke(repo), 1)
  assert.equal(invoke(join(repo, 'connect', 'scripts')), 1)
  assert.deepEqual(await readdir(dir), [])
})
