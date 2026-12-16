// The patient offers, the therapist answers. Register listeners before joining
// so neither arrival order races a missing handler. No media is sent until
// the server admits this session to the matching room.
export function attachCall({ socket, pc, callId, otherUserId, offerer, onEnd, onError }) {
  const subscriptions = [];
  let active = true;
  let offering = false;
  let bufferedIce = [];

  function listen(event, listener) {
    socket.on(event, listener);
    subscriptions.push(() => socket.off(event, listener));
  }

  function receive(event, handler) {
    listen(event, async payload => {
      if (!active || payload?.callId !== callId) return;
      const sender = payload.from || payload.userId;
      if (sender && otherUserId && sender !== otherUserId) return;
      try { await handler(payload); }
      catch { if (active) onError('SIGNALING_FAILED'); }
    });
  }

  function send(event, data) {
    if (active && socket.connected) socket.emit(event, { callId, to: otherUserId, ...data });
  }

  async function makeOffer() {
    if (!active || !offerer || offering) return;
    offering = true;
    try {
      if (pc.signalingState !== 'have-local-offer') {
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
        if (!active) return;
        await pc.setLocalDescription(offer);
      }
      send('offer', { offer: pc.localDescription });
    } catch {
      if (active) onError('OFFER_CREATION_FAILED');
    }
  }

  async function setRemote(description) {
    await pc.setRemoteDescription(description);
    const candidates = bufferedIce;
    bufferedIce = [];
    for (const candidate of candidates) {
      if (!active) return;
      await pc.addIceCandidate(candidate).catch(() => {});
    }
  }

  if (offerer) {
    receive('user_joined', () => {
      // A peer may retry on the same socket. Renegotiate its fresh connection.
      if (pc.connectionState === 'connected') offering = false;
      return makeOffer();
    });
    receive('user_left', () => { offering = false; });
    receive('answer', async ({ answer }) => {
      if (answer && pc.signalingState === 'have-local-offer') await setRemote(answer);
    });
  } else {
    receive('offer', async ({ offer }) => {
      if (!offer) return;
      await setRemote(offer);
      if (!active) return;
      const answer = await pc.createAnswer();
      if (!active) return;
      await pc.setLocalDescription(answer);
      send('answer', { answer: pc.localDescription });
    });
  }

  receive('ice_candidate', async ({ candidate }) => {
    if (!candidate) return;
    if (!pc.remoteDescription) bufferedIce.push(candidate);
    else await pc.addIceCandidate(candidate).catch(() => {});
  });
  receive('call_ended', onEnd);
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) send('ice_candidate', { candidate });
  };

  function enterRoom() {
    if (!active) return;
    offering = false;
    socket.timeout(10000).emit('join_call', { callId }, (error, result) => {
      if (!active) return;
      if (error || !result?.ok) return onError('JOIN_FAILED');
      if (result.peerPresent) makeOffer();
    });
  }

  listen('connect', enterRoom);
  if (socket.connected) enterRoom();
  return () => {
    active = false;
    pc.onicecandidate = null;
    subscriptions.forEach(remove => remove());
  };
}
