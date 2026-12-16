import { useRef, useState, useEffect } from 'react'
import { Camera, MonitorPlay, Mic, MicOff, Video, VideoOff, PhoneOff } from 'lucide-react'
import { Modal, useStudio, fullDate } from './common'
import { connect } from './rtc'
export function Call({ item }) {
  const { close, data } = useStudio()
  const [source, choose] = useState(''),
    [status, report] = useState(''),
    [error, fail] = useState('')
  const [audio, mic] = useState(false),
    [video, cam] = useState(true),
    [muted, mute] = useState(true)
  const local = useRef(),
    remote = useRef(),
    link = useRef()
  useEffect(() => {
    if (!source) return
    report('Setting up…')
    fail('')
    mic(false)
    cam(true)
    mute(true)
    link.current = connect({
      id: item.id,
      user: data.user,
      source,
      local: local.current,
      remote: remote.current,
      report,
      failed: (msg) => {
        choose('')
        fail(msg)
      },
    })
    return () => link.current.stop()
  }, [source, item.id])
  return (
    <Modal title={'Video visit with ' + item.partner} close={close} wide={!!source}>
      {!source ? (
        <div className="stack">
          {error && <p role="alert">{error}</p>}
          <p>
            {fullDate(item.start)} IST · {item.reason}
          </p>
          <p>
            Join this same visit from the other portal. The microphone and speaker start muted to avoid
            feedback on one laptop.
          </p>
          <button className="primary" onClick={() => choose('camera')}>
            <Camera />
            Use camera and microphone
          </button>
          <button className="secondary" onClick={() => choose('test')}>
            <MonitorPlay />
            Join with test feed
          </button>
          <small>
            The test feed sends a moving time stamp over the call without using a camera or microphone.
            No call is recorded.
          </small>
        </div>
      ) : (
        <div className="stack">
          <div className="video-stage">
            <video
              className="remote"
              aria-label="Remote video"
              autoPlay
              playsInline
              muted={muted}
              ref={remote}
            />
            <video className="self" aria-label="Local video" autoPlay playsInline muted ref={local} />
          </div>
          <div className="bar wrap">
            <b role="status">{status}</b>
            <small>{source === 'test' ? 'Test feed · No microphone' : 'Camera and microphone'}</small>
          </div>
          <div className="row wrap">
            {source !== 'test' && (
              <button className="secondary" onClick={() => mic(link.current.toggle('audio'))}>
                {audio ? <Mic /> : <MicOff />}
                {audio ? 'Mute' : 'Unmute'}
              </button>
            )}
            <button className="secondary" onClick={() => cam(link.current.toggle('video'))}>
              {video ? <Video /> : <VideoOff />}
              {video ? 'Stop video' : 'Start video'}
            </button>
            <button
              className="secondary"
              onClick={() => {
                mute(!muted)
                remote.current.play().catch(() => {})
              }}
            >
              {muted ? 'Hear audio' : 'Mute speaker'}
            </button>
            <button className="hangup" onClick={close}>
              <PhoneOff />
              Leave
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
