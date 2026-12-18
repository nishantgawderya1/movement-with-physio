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

function environment(t, capture = async () => handset(), servers = [{ urls: 'stun:stun.invalid' }]) {
  const peers = []
  const db = {
    users: [
      { id: 1, role: 'patient' },
      { id: 2, role: 'therapist' },
    ],
    bookings: [{ id: 5, patient: 1, therapist: 2, kind: 'video', status: 'confirmed' }],
    rooms: {},
  }
  class Peer {
    signalingState = 'stable'
    connectionState = 'new'
    offers = []
    candidates = []
    constructor({ iceServers }) {
      assert.deepEqual(iceServers, servers)
      this.configuration = { iceServers }
      peers.push(this)
    }
    getConfiguration() { return this.configuration }
    setConfiguration(configuration) { this.configuration = configuration }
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
  function join(role = 'patient', intercept, afterCommit) {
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
        if (intercept) await intercept(payload)
        const user = db.users.find((person) => person.role === role)
        const sessionKey = (role === 'patient' ? 'a' : 'b').repeat(64)
        const result = handleCare(db, user, action, payload, sessionKey)
        afterCommit?.(payload)
        return result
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
  return { join, peers, tick, doc, db }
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

test('a lost join acknowledgement can be recovered without evicting another call tab', async (t) => {
  const { join, tick } = environment(t)
  let lost = false
  const patient = join('patient', null, (payload) => {
    if (payload.op === 'join' && !lost) {
      lost = true
      throw new Error('Lost response after commit')
    }
  })
  await flush()
  await tick(600)
  const joins = patient.calls.filter((c) => c.payload.op === 'join')
  assert.equal(joins.length, 2)
  assert.equal(joins[0].payload.requestId, joins[1].payload.requestId)
  assert.match(patient.state.status, /Waiting/)
  const duplicate = join()
  await flush()
  assert.match(duplicate.state.error, /already in the room/)
  patient.session.stop()
})

test('a candidate arriving before SDP is queued and a stale generation is discarded', async (t) => {
  const { join, db, peers, tick } = environment(t)
  const therapist = join('therapist')
  await flush()
  const room = db.rooms[5]
  const send = (signal) => room.members.therapist.queue.push({ id: ++room.sequence, signal })
  send({ candidate: { candidate: 'current', usernameFragment: 'first' } })
  send({ candidate: { candidate: 'old', usernameFragment: 'fir' } })
  await tick(500)
  assert.deepEqual(peers[0].candidates, [])
  // Join the patient before answering the buffered offer.
  handleCare(db, db.users[0], 'room', { op: 'join', id: 5 }, 'a'.repeat(64))
  db.rooms[5].members.therapist.queue.push({
    id: ++db.rooms[5].sequence,
    signal: { description: { type: 'offer', sdp: 'v=0\r\na=ice-ufrag:first\r\n' } },
  })
  await tick(500)
  assert.deepEqual(peers[0].candidates.map((c) => c.candidate), ['current'])
  therapist.session.stop()
})

test('waits for a delayed therapist, then explains unavailable relay if negotiation stalls', async (t) => {
  const { join, tick, peers } = environment(t)
  const patient = join()
  await flush()
  await tick(60000)
  assert.match(patient.state.status, /Waiting/)
  const therapist = join('therapist')
  await flush()
  for (let i = 0; i < 4; i++) await tick(500)
  assert.equal(peers[0].remoteDescription.type, 'answer')
  await tick(40000)
  assert.match(patient.state.error, /relay is unavailable/)
  assert.ok(peers.every(pc => pc.closed))
  assert.ok(therapist.state.error)
})

test('if both devices join but direct ICE stalls, a gathered relay gets a fresh offer', async (t) => {
  const { join, tick, peers } = environment(t, undefined, [{ urls: 'turn:relay.invalid' }])
  const patient = join()
  const therapist = join('therapist')
  await flush()
  for (let i = 0; i < 4; i++) await tick(500)
  peers[0].onicecandidate({
    candidate: { type: 'relay', toJSON: () => ({ candidate: 'test-relay' }) },
  })
  await tick(12000)
  await tick(500)
  assert.equal(peers[0].configuration.iceTransportPolicy, 'relay')
  assert.equal(peers[0].offers.at(-1).iceRestart, true)
  assert.match(patient.state.status, /visit relay/)
  patient.session.stop()
  therapist.session.stop()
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
