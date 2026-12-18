import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';

import * as patient from '../movement-with-physios-patient/src/lib/accountPolicy.js';
import * as therapist from '../movement-with-physios/apps/therapist/src/lib/accountPolicy.js';
import { tokenProvider as patientTokens } from '../movement-with-physios-patient/src/lib/tokenProvider.js';
import { tokenProvider as therapistTokens } from '../movement-with-physios/apps/therapist/src/lib/tokenProvider.js';
import { apiClient as patientApi } from '../movement-with-physios-patient/src/lib/apiClient.js';
import { apiClient as therapistApi } from '../movement-with-physios/apps/therapist/src/lib/apiClient.js';
import { attachCall as patientCall } from '../movement-with-physios-patient/src/lib/callSignaling.js';
import { attachCall as therapistCall } from '../movement-with-physios/apps/therapist/src/lib/callSignaling.js';
import { nextSet, hasStarted } from '../movement-with-physios-patient/src/lib/planSession.js';

const identity = 'account-a';

for (const [name, client, provider] of [['patient', patientApi, patientTokens], ['therapist', therapistApi, therapistTokens]]) {
  test(name + ' requires an API acknowledgement before reporting a successful update', async t => {
    provider.setTokenFetcher(async () => 'local-session');
    t.after(() => provider.setTokenFetcher(null));
    const send = t.mock.method(globalThis, 'fetch');
    for (const body of ['<html>Login</html>', '{}', '{"success":"false"}']) {
      send.mock.mockImplementation(async () => new Response(body));
      assert.equal((await client.patch('/assignments/fixture/complete', {})).success, false);
    }
    send.mock.mockImplementation(async () => Response.json({ success: true, data: { saved: true } }));
    assert.deepEqual((await client.patch('/assignments/fixture/complete', {})).data, { saved: true });
  });
}
const response = (role, extra = {}) => ({
  success: true, data: { user: {
    _id: 'mongo-id', clerkId: identity, role, isVerified: true, onboardingCompleted: true, ...extra,
  } },
});

for (const [name, policy, provider] of [
  ['patient', patient, patientTokens],
  ['therapist', therapist, therapistTokens],
]) {
  test(name + ' accepts only its own role for the active user', () => {
    assert.equal(policy.appRole, name);
    assert.equal(policy.accountState(response(name), identity), 'ready');
    for (const role of ['patient', 'therapist', 'admin', undefined]) {
      if (role === name) continue;
      assert.equal(policy.accountState(response(role), identity), 'conflict');
    }
    assert.equal(policy.accountState(response(name), 'account-b'), 'error');
    assert.equal(policy.accountState(response(name, { _id: null }), identity), 'error');
    assert.equal(policy.accountState({ status: 409, success: false }, identity), 'conflict');
    for (const res of [null, {}, { success: false }, { success: true, data: {} }, { status: 401 }]) {
      assert.equal(policy.accountState(res, identity), 'error');
    }
  });

  test(name + ' drops an outstanding token read on session replacement', async () => {
    let finish;
    provider.setTokenFetcher(() => new Promise(resolve => { finish = resolve; }));
    const stale = provider.getToken();
    provider.setTokenFetcher(async () => 'next');
    finish('previous');
    assert.equal(await stale, null);
    assert.equal(await provider.getToken(), 'next');
    provider.setTokenFetcher(null);
    assert.equal(await provider.getToken(), null);
  });
}

test('unverified therapists can enroll and wait without receiving a dashboard', () => {
  for (const isVerified of [false, null, undefined, 'false', 'true']) {
    assert.equal(therapist.accountState(response('therapist', { isVerified }), identity), 'pending');
    assert.equal(therapist.accountState(response('therapist', {
      isVerified, onboardingCompleted: false,
    }), identity), 'enroll');
  }
});

test('patient onboarding status must be an explicit Boolean', () => {
  assert.equal(patient.accountState(response('patient', { onboardingCompleted: false }), identity), 'ready');
  assert.equal(patient.accountState(response('patient', { onboardingCompleted: 'true' }), identity), 'error');
});

test('a set changes neither exercise nor whole-plan completion prematurely', () => {
  const exercises = [{ sets: 3 }, { sets: 1 }];
  assert.deepEqual(nextSet(exercises, 0, 1), { index: 0, set: 2 });
  assert.deepEqual(nextSet(exercises, 0, 2), { index: 0, set: 3 });
  assert.deepEqual(nextSet(exercises, 0, 3), { index: 1, set: 1 });
  assert.equal(nextSet(exercises, 1, 1), null);
  const plan = { schedule: { startDate: '2026-06-02T00:00:00Z' } };
  assert.equal(hasStarted(plan, Date.parse('2026-06-01T23:59:59Z')), false);
  assert.equal(hasStarted(plan, Date.parse('2026-06-02T00:00:00Z')), true);
});

// Exercise the same signaling modules Metro bundles, with deterministic doubles
// for the network and native peer. This does not simulate media transport.
function signalingPair() {
  const peers = new Map();
  const transcript = [];
  function socketFor(id) {
    const inbox = new EventEmitter();
    const socket = {
      connected: true,
      receive: inbox.emit.bind(inbox),
      on: inbox.on.bind(inbox),
      off: inbox.off.bind(inbox),
      timeout: () => socket,
      emit(event, data, ack) {
        const other = peers.get(id === 'patient' ? 'therapist' : 'patient');
        transcript.push(event);
        if (event === 'join_call') {
          peers.set(id, socket);
          other?.receive('user_joined', { callId: data.callId, userId: id });
          ack(null, { ok: true, peerPresent: !!other });
          return;
        }
        other?.receive(event, { ...data, from: id });
      },
    };
    return socket;
  }
  return { patient: socketFor('patient'), therapist: socketFor('therapist'), transcript };
}

class Peer {
  signalingState = 'stable';
  ice = [];
  async createOffer() { return { type: 'offer' }; }
  async createAnswer() { return { type: 'answer' }; }
  async setLocalDescription(description) {
    this.localDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
    // Deliberately deliver ICE before the SDP message.
    this.onicecandidate({ candidate: { candidate: 'candidate-' + description.type } });
  }
  async setRemoteDescription(description) {
    this.remoteDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
  }
  async addIceCandidate(candidate) {
    assert.ok(this.remoteDescription);
    this.ice.push(candidate.candidate);
  }
}

for (const first of ['patient', 'therapist']) {
  test(first + ' joins first, waits for peer, exchanges SDP and early ICE, ignores unrelated calls', async () => {
    const sockets = signalingPair();
    const patientPc = new Peer();
    const therapistPc = new Peer();
    const errors = [];
    let ended = 0;
    function enter(id) {
      const offerer = id === 'patient';
      const attachCall = offerer ? patientCall : therapistCall;
      return attachCall({
        pc: offerer ? patientPc : therapistPc, socket: sockets[id], callId: 'room',
        otherUserId: offerer ? 'therapist' : 'patient', offerer,
        onEnd: () => ended++, onError: reason => errors.push(reason),
      });
    }
    const detachFirst = enter(first);
    await tick();
    assert.deepEqual(sockets.transcript, ['join_call']);
    const detachSecond = enter(first === 'patient' ? 'therapist' : 'patient');
    await tick();
    assert.deepEqual(errors, []);
    assert.equal(patientPc.remoteDescription.type, 'answer');
    assert.equal(therapistPc.remoteDescription.type, 'offer');
    assert.deepEqual(patientPc.ice, ['candidate-answer']);
    assert.deepEqual(therapistPc.ice, ['candidate-offer']);
    assert.equal(sockets.transcript.filter(event => event === 'offer').length, 1);
    sockets.patient.receive('call_ended', { callId: 'old' });
    sockets.patient.receive('ice_candidate', { callId: 'room', from: 'unknown', candidate: {} });
    assert.equal(ended, 0);
    assert.equal(patientPc.ice.length, 1);
    sockets.patient.receive('call_ended', { callId: 'room' });
    assert.equal(ended, 1);
    detachFirst();
    detachSecond();
    sockets.patient.receive('call_ended', { callId: 'room' });
    assert.equal(ended, 1);
    assert.equal(patientPc.onicecandidate, null);
  });
}

test('room rejection stops negotiation before an offer', () => {
  const socket = signalingPair().patient;
  const errors = [];
  socket.emit = (event, data, ack) => ack(null, { ok: false });
  const detach = patientCall({
    socket, pc: new Peer(), offerer: true, callId: 'room', otherUserId: 'therapist',
    onError: reason => errors.push(reason), onEnd: () => {},
  });
  assert.deepEqual(errors, ['JOIN_FAILED']);
  detach();
});
