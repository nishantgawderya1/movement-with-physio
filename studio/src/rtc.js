import { api } from './common.jsx'

function testSource(name) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 540
  const ctx = canvas.getContext('2d')
  const draw = () => {
    ctx.fillStyle = '#0d483e'
    ctx.fillRect(0, 0, 960, 540)
    ctx.fillStyle = '#d8ed9e'
    ctx.beginPath()
    ctx.arc(480 + Math.sin(Date.now() / 650) * 138, 190, 22, 0, 2 * Math.PI)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.font = 'bold 36px sans-serif'
    ctx.fillStyle = '#fff'
    ctx.fillText(name, 480, 277, 800)
    ctx.font = '26px sans-serif'
    ctx.fillText('Test feed · ' + new Date().toLocaleTimeString(), 480, 330)
  }
  draw()
  const id = setInterval(draw, 120)
  const stream = canvas.captureStream(10)
  return { stream, cleanup: () => clearInterval(id) }
}

export function connect({ id, user, source, local, remote, report, failed }) {
  let stream,
    cleanup,
    pc,
    key,
    timer,
    disconnect,
    closed = false,
    offered = false,
    ack = 0,
    retries = 0
  const pending = []
  const token = sessionStorage.getItem('ticket')
  const room = (op, extra = {}) => api('room', { id, key, op, ...extra }, token)
  function stop() {
    if (closed) return
    closed = true
    window.removeEventListener('pagehide', stop)
    clearTimeout(timer)
    clearTimeout(disconnect)
    cleanup?.()
    stream?.getTracks().forEach((t) => t.stop())
    local.srcObject = null
    remote.srcObject = null
    pc?.close()
    if (key) room('leave').catch(() => {})
  }
  function error(e) {
    if (closed) return
    stop()
    failed(e.message || 'Connection interrupted. Join again.')
  }
  async function describe(description) {
    await pc.setLocalDescription(description)
    await room('send', { signal: { description: pc.localDescription } })
  }
  async function receive(signal) {
    if (signal.description) {
      await pc.setRemoteDescription(signal.description)
      for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate)
      if (signal.description.type === 'offer') await describe(await pc.createAnswer())
    } else if (signal.candidate) {
      if (!pc.remoteDescription) pending.push(signal.candidate)
      else await pc.addIceCandidate(signal.candidate)
    }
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
        if (e.status || ++retries > 2) throw e
        timer = setTimeout(poll, 800)
        return
      }
      if (closed) return
      if (state.ended) throw new Error('The call ended. You can close this window or rejoin.')
      if (state.ready && !offered && user.role === 'patient') {
        offered = true
        await describe(await pc.createOffer())
      }
      for (const m of state.messages) {
        if (m.id <= ack) continue
        await receive(m.signal)
        ack = m.id
      }
      if (!closed) timer = setTimeout(poll, pc.connectionState === 'connected' ? 900 : 280)
    } catch (e) {
      error(e)
    }
  }
  async function join() {
    if (source === 'test') {
      const test = testSource(user.name)
      stream = test.stream
      cleanup = test.cleanup
    } else {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 540 } },
          audio: { echoCancellation: true, noiseSuppression: true },
        })
      } catch {
        throw new Error(
          'Camera or microphone unavailable. Check permissions, close other camera apps, or use the test feed.',
        )
      }
    }
    if (closed) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    for (const track of stream.getAudioTracks()) track.enabled = false
    for (const track of stream.getTracks())
      track.onended = () =>
        error(
          new Error(
            (track.kind === 'audio' ? 'Microphone' : 'Camera') +
              ' disconnected. Check permissions and rejoin.',
          ),
        )
    local.srcObject = stream
    pc = new RTCPeerConnection({ iceServers: [] })
    pc.onconnectionstatechange = () => {
      if (closed) return
      clearTimeout(disconnect)
      if (pc.connectionState === 'disconnected')
        disconnect = setTimeout(
          () => error(new Error('Connection lost. Rejoin the visit to try again.')),
          15000,
        )
      if (pc.connectionState === 'failed')
        error(new Error('Peer connection failed. Leave and rejoin on the same laptop.'))
      else
        report(
          { connected: 'Connected', connecting: 'Connecting…', disconnected: 'Reconnecting…' }[
            pc.connectionState
          ] || 'Waiting for the other person…',
        )
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && !closed) room('send', { signal: { candidate: candidate.toJSON() } }).catch(error)
    }
    pc.ontrack = (e) => {
      remote.srcObject = e.streams[0]
    }
    for (const kind of ['audio', 'video']) {
      const track = stream.getTracks().find((t) => t.kind === kind)
      if (track) pc.addTrack(track, stream)
      else pc.addTransceiver(kind, { direction: 'recvonly' })
    }
    key = (await room('join')).key
    if (closed) {
      await room('leave')
      return
    }
    report('Waiting for the other person…')
    poll()
  }
  window.addEventListener('pagehide', stop)
  join().catch(error)
  return {
    stop,
    toggle(kind) {
      const track = stream?.getTracks().find((t) => t.kind === kind)
      if (!track) return false
      track.enabled = !track.enabled
      return track.enabled
    },
  }
}
