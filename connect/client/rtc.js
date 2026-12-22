const ended = 'The call ended. You can rejoin if the other person is still available.'
const networkIssue = 'Connection interrupted. Check your network and try joining again.'
const mediaIssue = 'Camera or microphone disconnected. Close other camera apps and rejoin.'
const unavailable = 'Video is unavailable here. Open the secure link in an updated Chrome browser.'
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const transient = (e) => !e.status || e.status >= 500

function mediaFailure(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
    return 'Allow camera and microphone access in site or app settings, then try again.'
  if (error.name === 'NotFoundError') return 'This visit requires a working camera and microphone.'
  return mediaIssue
}

// Only the selected pair describes the active path. Other successful checks can coexist.
function networkPath(stats) {
  const selected = []
  for (const row of stats.values()) {
    if (row.type === 'transport' && row.selectedCandidatePairId)
      selected.push(stats.get(row.selectedCandidatePairId))
  }
  // Some browsers expose selection on the pair itself.
  if (!selected.length)
    for (const row of stats.values())
      if (row.type === 'candidate-pair' && row.selected === true) selected.push(row)

  let direct = selected.length > 0
  for (const pair of selected) {
    if (pair?.type !== 'candidate-pair' || (pair.state && pair.state !== 'succeeded')) {
      direct = false
      continue
    }
    for (const id of [pair.localCandidateId, pair.remoteCandidateId]) {
      const type = stats.get(id)?.candidateType
      if (type === 'relay') return 'Via relay'
      if (!['host', 'srflx', 'prflx'].includes(type)) direct = false
    }
  }
  return direct ? 'Direct' : ''
}

// One peer and one authenticated signalling session per visit. The patient
// always initiates offers, including ICE restarts after a network change.
export function connect({ id, role, ticket, api, local, remote, report, failed }) {
  let closed = false,
    key,
    stream,
    pc
  let pollTimer, restartTimer, deadline, pathTimer, relayTimer
  let hasRelay = false, relayCandidate = false, tryingRelay = false, peerReady = false
  let pathGeneration = 0
  let ack = 0,
    retries = 0,
    offered = false,
    restart = false,
    restarting = false
  let lastDescription,
    sendingDescription = false,
    sendingCandidates = false
  const localCandidates = [],
    remoteCandidates = []
  const initiator = role === 'patient'
  const room = (op, fields = {}) => api('room', { id, key, op, ...fields }, ticket)
  const leave = () => room('leave').catch(() => {})
  const status = (text) => {
    if (!closed) report({ status: text })
  }
  function showConnecting() {
    if (tryingRelay) status('Connecting through the visit relay…')
    else status(restarting ? 'Reconnecting…' : 'Connecting…')
  }

  function stop() {
    if (closed) return
    closed = true
    window.removeEventListener('pagehide', background)
    document.removeEventListener('visibilitychange', visibility)
    clearTimeout(pollTimer)
    clearTimeout(pathTimer)
    clearTimeout(restartTimer)
    clearTimeout(relayTimer)
    clearTimeout(deadline)
    stream?.getTracks().forEach((track) => track.stop())
    pc?.close()
    local.srcObject = null
    remote.srcObject = null
    if (key) leave()
  }
  function fail(message) {
    if (closed) return
    stop()
    failed(message)
  }
  function background() {
    fail('The visit stopped when you left the app. Rejoin to share your camera again.')
  }
  function visibility() {
    // An Android system permission prompt can briefly hide the page.
    if (document.hidden && stream) background()
  }
  function error(e) {
    if (e.status === 401) fail('Your session has expired. Sign in again.')
    else if (e.status === 403) fail('This visit is no longer available. Check your appointments.')
    else if (e.status === 409 || e.status === 429) fail(e.message)
    else fail(networkIssue)
  }

  // A lost acknowledgement may cause one duplicate. SDP is deduplicated on
  // receipt. Candidate messages are safe to receive again within an ICE round.
  async function send(signal) {
    if (closed) return
    let response
    try {
      response = await room('send', { signal })
    } catch (e) {
      if (!transient(e)) throw e
      await pause(600)
      if (closed) return
      response = await room('send', { signal })
    }
    if (response?.ended) fail(ended)
  }
  // Cameras can gather a burst of candidates across Wi-Fi, cellular and TURN.
  // Serialize the writes to the room; they share one versioned record.
  async function flushCandidates() {
    if (sendingCandidates || sendingDescription || closed) return
    sendingCandidates = true
    try {
      while (!closed && !sendingDescription && localCandidates.length)
        await send({ candidate: localCandidates.shift() })
    } finally {
      sendingCandidates = false
    }
  }
  async function describe(description) {
    if (closed) return
    sendingDescription = true
    await pc.setLocalDescription(description)
    if (closed) return
    const { type, sdp } = pc.localDescription
    await send({ description: { type, sdp } })
    sendingDescription = false
    flushCandidates().catch(error)
  }
  function addCandidate(candidate) {
    // A retried request can carry a candidate for a previous ICE generation.
    const fragment = candidate.usernameFragment
    if (!fragment || pc.remoteDescription.sdp.split(/\r?\n/).includes('a=ice-ufrag:' + fragment))
      return pc.addIceCandidate(candidate)
  }
  async function receive({ description, candidate }) {
    if (description) {
      if (description.sdp === lastDescription) return
      if (description.type !== (initiator ? 'answer' : 'offer')) return
      await pc.setRemoteDescription(description)
      lastDescription = description.sdp
      for (const queued of remoteCandidates.splice(0)) await addCandidate(queued)
      if (!initiator && !closed) await describe(await pc.createAnswer())
      if (initiator && hasRelay && !relayTimer && !restarting && pc.connectionState !== 'connected') {
        // Some radios keep checking an unusable direct pair for most of the visit
        // timeout. Give a gathered relay candidate its own ICE round.
        relayTimer = setTimeout(() => {
          if (closed || pc.connectionState === 'connected' || !relayCandidate || restarting) return
          try {
            pc.setConfiguration({ ...pc.getConfiguration(), iceTransportPolicy: 'relay' })
            tryingRelay = true
            restart = true
            status('Connecting through the visit relay…')
          } catch {
            // Older WebViews can still try their original TURN candidates.
          }
        }, 12000)
      }
    } else if (candidate) {
      if (!pc.remoteDescription) remoteCandidates.push(candidate)
      else await addCandidate(candidate)
    }
  }

  function limitConnectionTime() {
    deadline ??= setTimeout(() => {
      if (!pc.remoteDescription)
        fail('Both people joined, but the connection details did not arrive. Both people should rejoin the visit.')
      else if (!hasRelay)
        fail('Both people joined, but the visit relay is unavailable. Try the same Wi-Fi network, then rejoin.')
      else
        fail('Both people joined, but the networks could not carry video. Try another network, then rejoin.')
    }, 40000)
  }
  async function checkPath(generation, previous = '') {
    let path = ''
    try {
      path = networkPath(await pc.getStats())
    } catch {
      // Optional diagnostics must never interrupt a visit.
    }
    if (closed || generation !== pathGeneration || pc.connectionState !== 'connected') return
    if (path !== previous) report({ path })
    // ICE can switch pairs without changing connectionState. Never overlap stats requests.
    pathTimer = setTimeout(() => checkPath(generation, path), 5000)
  }

  function connectionChanged() {
    if (closed) return
    const state = pc.connectionState
    clearTimeout(pathTimer)
    pathGeneration++
    if (state === 'connected') {
      clearTimeout(restartTimer)
      clearTimeout(relayTimer)
      clearTimeout(deadline)
      restartTimer = deadline = undefined
      restart = restarting = tryingRelay = false
      report({ status: 'Connected', path: '' })
      if (pc.getStats) checkPath(pathGeneration)
    } else if (state === 'failed' || state === 'disconnected') {
      report({ status: 'Reconnecting…', path: '' })
      limitConnectionTime()
      if (initiator && !restartTimer && !restarting)
        restartTimer = setTimeout(
          () => {
            restart = true
          },
          state === 'failed' ? 0 : 3500,
        )
    } else if (state === 'connecting') showConnecting()
  }

  function playRemote() {
    remote.play().catch(() => {
      if (closed) return
      remote.muted = true
      report({ speaker: false, playbackBlocked: true })
      remote.play().catch(() => {})
    })
  }

  async function poll() {
    if (closed) return
    try {
      let state
      try {
        state = await room('poll', { ack })
        retries = 0
      } catch (e) {
        if (closed) return
        if (!transient(e) || ++retries > 2) throw e
        pollTimer = setTimeout(poll, retries * 750)
        return
      }
      if (closed) return
      if (state.ended) return fail(ended)
      if (state.ready && !peerReady) {
        peerReady = true
        if (role === 'therapist') report({initialConsultation: state.initialConsultation === true})
        showConnecting()
      }
      if (state.ready && pc.connectionState !== 'connected') limitConnectionTime()
      for (const message of state.messages) {
        if (closed) return
        if (message.id <= ack) continue
        await receive(message.signal)
        ack = message.id
      }
      if (closed) return
      if (state.ready && initiator && (!offered || restart) && pc.signalingState === 'stable') {
        restarting = restart
        restart = false
        offered = true
        showConnecting()
        await describe(await pc.createOffer({ iceRestart: restarting }))
      }
      if (!closed) pollTimer = setTimeout(poll, pc.connectionState === 'connected' ? 2000 : 500)
    } catch (e) {
      error(e)
    }
  }

  async function join() {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.RTCPeerConnection
    )
      return fail(unavailable)
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 960 },
          height: { ideal: 540 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (e) {
      return fail(mediaFailure(e))
    }
    if (closed) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    if (document.hidden) return background()
    if (!stream.getAudioTracks().length || !stream.getVideoTracks().length) return fail(mediaIssue)
    for (const track of stream.getTracks()) track.onended = () => fail(mediaIssue)
    local.srcObject = stream
    local.play().catch(() => {
      if (!closed) fail(mediaIssue)
    })
    report({ ready: true, status: 'Joining visit…' })
    const { iceServers } = await api('ice', { id }, ticket)
    if (closed) return
    if (!Array.isArray(iceServers)) return fail(networkIssue)
    hasRelay = iceServers.some((server) => [server.urls].flat().some((url) => /^turns?:/i.test(url)))
    pc = new RTCPeerConnection({ iceServers })
    pc.onconnectionstatechange = connectionChanged
    pc.onicecandidate = ({ candidate }) => {
      if (closed || !candidate) return
      const data = candidate.toJSON()
      if (candidate.type === 'relay' || / typ relay(?: |$)/.test(data.candidate)) relayCandidate = true
      localCandidates.push(data)
      flushCandidates().catch(error)
    }
    // Some Android WebView versions deliver tracks without a streams array.
    const incoming = new MediaStream()
    pc.ontrack = ({ track }) => {
      if (closed) return
      incoming.addTrack(track)
      if (remote.srcObject !== incoming) remote.srcObject = incoming
      if (track.kind === 'video') {
        track.onunmute = () => {
          if (!closed) report({ playing: true })
        }
        if (!track.muted) track.onunmute()
      }
      playRemote()
    }
    for (const track of stream.getTracks()) pc.addTrack(track, stream)
    const requestId = crypto.randomUUID()
    try {
      key = (await room('join', { requestId })).key
    } catch (e) {
      if (!transient(e)) throw e
      await pause(600)
      // A lost response may have committed this join. Recover its key even
      // after cancellation, so the ordinary leave below can release it.
      key = (await room('join', { requestId })).key
    }
    if (closed) return leave()
    if (!key) return fail(networkIssue)
    status('Waiting for the other person…')
    poll()
  }

  window.addEventListener('pagehide', background)
  document.addEventListener('visibilitychange', visibility)
  join().catch(error)
  return {
    stop,
    toggle(kind) {
      const track = stream?.getTracks().find((item) => item.kind === kind)
      if (!track || closed) return
      track.enabled = !track.enabled
      report({ [kind]: track.enabled })
    },
    speaker(enabled) {
      if (closed) return
      remote.muted = !enabled
      report({ speaker: enabled, playbackBlocked: false })
      // Must run inside the tap handler on mobile browsers.
      if (enabled && remote.srcObject) playRemote()
    },
  }
}
