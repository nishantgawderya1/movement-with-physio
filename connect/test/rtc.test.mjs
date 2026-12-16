import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { handleCare } from '../server/care.mjs'
import { connect } from '../client/rtc.js'

// These doubles exercise signalling and lifecycle without opening hardware.
class Stream {
  tracks = []
  addTrack(track) {
    this.tracks.push(track)
  }
  getTracks() {
    return this.tracks
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio')
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video')
  }
}

function handset() {
  const source = new Stream()
  for (const kind of ['audio', 'video'])
    source.addTrack({
      kind,
      enabled: true,
      stop() {
        this.ended = true
      },
    })
  return source
}

function environment(t, capture = async () => handset()) {
  const peers = []
  const db = {
    users: [
      { id: 1, role: 'patient' },
      { id: 2, role: 'therapist' },
    ],
    bookings: [{ id: 5, patient: 1, therapist: 2, kind: 'video', status: 'confirmed' }],
    rooms: {},
  }
  const servers = [{ urls: 'stun:stun.invalid' }]
  class Peer {
    signalingState = 'stable'
    connectionState = 'new'
    offers = []
    candidates = []
    constructor({ iceServers }) {
      assert.deepEqual(iceServers, servers)
      peers.push(this)
    }
    addTrack() {}
    async createOffer(options) {
      this.offers.push(options)
      return { type: 'offer', sdp: 'offer' + this.offers.length }
    }
    async createAnswer() {
      return { type: 'answer', sdp: 'answer' + this.remoteDescription.sdp }
    }
    async setLocalDescription(description) {
      this.localDescription = description
      this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable'
      this.onicecandidate({ candidate: { toJSON: () => ({ candidate: 'test' }) } })
    }
    async setRemoteDescription(description) {
      this.remoteDescription = description
      this.signalingState = description.type === 'answer' ? 'stable' : 'have-remote-offer'
      this.ontrack({ track: { kind: 'video', muted: false } })
    }
    async addIceCandidate(candidate) {
      assert.ok(this.remoteDescription)
      this.candidates.push(candidate)
    }
    change(state) {
      this.connectionState = state
      this.onconnectionstatechange()
    }
    close() {
      this.closed = true
    }
  }
  const doc = new EventTarget()
  const win = Object.assign(new EventTarget(), { isSecureContext: true, RTCPeerConnection: Peer })
  const mocks = {
    document: doc,
    window: win,
    navigator: { mediaDevices: { getUserMedia: capture } },
    MediaStream: Stream,
    RTCPeerConnection: Peer,
  }
  for (const [key, value] of Object.entries(mocks)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  function join(role = 'patient', intercept) {
    const local = { play: async () => {} }
    const remote = { play: async () => {} }
    const state = {}
    const calls = []
    const session = connect({
      role,
      local,
      remote,
      id: 5,
      ticket: role,
      api: async (action, payload, ticket) => {
        calls.push({ action, payload })
        assert.equal(ticket, role)
        if (action === 'ice') return { iceServers: servers }
        assert.equal(action, 'room')
        if (intercept) intercept(payload)
        const user = db.users.find((person) => person.role === role)
        const sessionKey = (role === 'patient' ? 'a' : 'b').repeat(64)
        return handleCare(db, user, action, payload, sessionKey)
      },
      report: (update) => Object.assign(state, update),
      failed: (message) => {
        state.error = message
      },
    })
    return { state, session, local, remote, calls }
  }
  const tick = async (ms) => {
    t.mock.timers.tick(ms)
    await flush()
  }
  return { join, peers, tick, doc }
}

test('both roles exchange descriptions and ICE, recover after a network change and release media', async (t) => {
  const { join, peers, tick } = environment(t)
  const patient = join()
  await flush()
  const feed = patient.local.srcObject
  assert.ok(feed.getTracks().every((track) => track.enabled))
  const therapist = join('therapist')
  await flush()
  for (let i = 0; i < 4; i++) await tick(500)
  assert.equal(peers[0].remoteDescription.type, 'answer')
  assert.equal(peers[1].remoteDescription.type, 'offer')
  assert.ok(peers.every((pc) => pc.candidates.length === 1))
  peers.forEach((pc) => pc.change('connected'))
  assert.equal(patient.state.status, 'Connected')
  assert.equal(therapist.state.playing, true)
  patient.session.toggle('audio')
  assert.equal(feed.getAudioTracks()[0].enabled, false)
  patient.session.toggle('video')
  assert.equal(feed.getVideoTracks()[0].enabled, false)
  peers.forEach((pc) => pc.change('disconnected'))
  await tick(3500)
  await tick(500)
  assert.deepEqual(peers[0].offers, [{ iceRestart: false }, { iceRestart: true }])
  assert.equal(peers[1].offers.length, 0)
  patient.session.stop()
  patient.session.stop()
  await tick(2000)
  assert.ok(feed.getTracks().every((track) => track.ended))
  assert.ok(peers.every((pc) => pc.closed))
  assert.match(therapist.state.error, /call ended/)
})

test('autoplay fallback stays muted until the listener explicitly requests audio', async (t) => {
  const { join, peers } = environment(t)
  const patient = join()
  await flush()
  patient.remote.play = async function () {
    if (!this.muted) throw new Error('needs gesture')
  }
  peers[0].ontrack({ track: { kind: 'audio' } })
  await flush()
  assert.equal(patient.state.playbackBlocked, true)
  assert.equal(patient.remote.muted, true)
  patient.remote.play = async () => {}
  patient.session.speaker(true)
  assert.equal(patient.remote.muted, false)
  assert.equal(patient.state.playbackBlocked, false)
  patient.session.stop()
})

test('a backgrounded phone releases both tracks and leaves its room', async (t) => {
  const { join, doc } = environment(t)
  const patient = join()
  await flush()
  const feed = patient.local.srcObject
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.ok(feed.getTracks().every((track) => track.ended))
  assert.match(patient.state.error, /left the app/)
  assert.equal(patient.calls.at(-1).payload.op, 'leave')
})

test('leaving during a permission prompt releases a late stream and never signals', async (t) => {
  let grant
  const { join } = environment(
    t,
    () =>
      new Promise((resolve) => {
        grant = resolve
      }),
  )
  const patient = join()
  patient.session.stop()
  const feed = handset()
  grant(feed)
  await flush()
  assert.ok(feed.getTracks().every((track) => track.ended))
  assert.equal(patient.calls.length, 0)
})

test('a denied permission provides actionable mobile copy and never joins', async (t) => {
  const { join } = environment(t, async () => {
    throw new DOMException('denied', 'NotAllowedError')
  })
  const therapist = join('therapist')
  await flush()
  assert.match(therapist.state.error, /camera and microphone access/)
  assert.equal(therapist.calls.length, 0)
})

test('a failed poll retries without discarding the room', async (t) => {
  let failures = 0
  const { join, tick } = environment(t)
  const patient = join('patient', (message) => {
    if (message.op === 'poll' && !failures++) throw new Error('offline')
  })
  await flush()
  await tick(750)
  assert.equal(patient.calls.filter((c) => c.payload.op === 'poll').length, 2)
  assert.equal(patient.state.error, undefined)
  patient.session.stop()
})

function selectedStats(local, remote) {
  return new Map([
    ['transport', { type: 'transport', selectedCandidatePairId: 'active' }],
    ['other', { type: 'candidate-pair', nominated: true, localCandidateId: 'unused' }],
    ['unused', { candidateType: 'relay' }],
    [
      'active',
      {
        type: 'candidate-pair',
        state: 'succeeded',
        localCandidateId: 'left',
        remoteCandidateId: 'right',
      },
    ],
    ['left', { candidateType: local }],
    ['right', { candidateType: remote }],
  ])
}

test('the active pair reports either relay side, hides unknown paths and stops polling on hangup', async (t) => {
  const { join, peers, tick } = environment(t)
  const patient = join()
  await flush()
  const peer = peers[0]
  const samples = [
    selectedStats('host', 'srflx'),
    selectedStats('host', 'relay'),
    selectedStats('relay', 'host'),
    selectedStats('host', undefined),
    new Map([['unselected', { type: 'candidate-pair', nominated: true }]]),
  ]
  let reads = 0
  peer.getStats = async () => samples[reads++]
  peer.change('connected')
  await flush()
  assert.equal(patient.state.status, 'Connected')
  assert.equal(patient.state.path, 'Direct')
  for (const expected of ['Via relay', 'Via relay', '', '']) {
    await tick(5000)
    assert.equal(patient.state.path, expected)
  }
  patient.session.stop()
  await tick(10000)
  assert.equal(reads, 5)
})

test('old stats cannot override a reconnect or report after the call closes', async (t) => {
  const { join, peers, tick } = environment(t)
  const patient = join()
  await flush()
  const peer = peers[0]
  let finish
  peer.getStats = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  peer.change('connected')
  const stale = finish
  peer.change('disconnected')
  peer.change('connected')
  stale(selectedStats('host', 'relay'))
  await flush()
  assert.equal(patient.state.path, '')
  finish(selectedStats('host', 'host'))
  await flush()
  assert.equal(patient.state.path, 'Direct')
  await tick(5000)
  patient.session.stop()
  finish(selectedStats('relay', 'host'))
  await flush()
  assert.equal(patient.state.path, 'Direct')
})
