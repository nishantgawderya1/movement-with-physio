// Records the untouched camera stream. Nothing here leaves the device.
const formats = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']

export function createRecorder(stream, { Recorder = globalThis.MediaRecorder, onError } = {}) {
  const mime = formats.find((type) => Recorder?.isTypeSupported?.(type))
  if (!mime) return null
  let media
  try {
    media = new Recorder(stream, { mimeType: mime, videoBitsPerSecond: 800000 })
  } catch {
    return null
  }
  const parts = []
  let dropped = false
  const ended = new Promise((resolve) => {
    media.ondataavailable = (event) => { if (!dropped && event.data?.size) parts.push(event.data) }
    media.onstop = () => resolve()
    // A clip cut short by an error would not match its warning times.
    media.onerror = () => {
      dropped = true
      parts.length = 0
      resolve()
      onError?.()
    }
  })
  const halt = () => { if (media.state !== 'inactive') media.stop() }
  return {
    start: () => media.start(1000),
    // Call before stopping the camera tracks, so the last frames are kept.
    async finish() {
      if (dropped) return null
      halt()
      await ended
      return parts.length && !dropped ? { blob: new Blob(parts, { type: mime }), mime } : null
    },
    discard() {
      dropped = true
      parts.length = 0
      halt()
    },
  }
}
