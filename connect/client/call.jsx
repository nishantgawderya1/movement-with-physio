import { useEffect, useRef, useState } from 'react'
import { Camera, Mic, MicOff, Video, VideoOff, Volume2, VolumeX, PhoneOff } from 'lucide-react'
import { api, currentTicket, fullDate, Modal, useStudio } from '../../studio/src/common.jsx'
import { VisitInterview } from '../../studio/src/consultation.jsx'
import { connect } from './rtc.js'
import './call.css'

const initial = {
  status: 'Allow camera and microphone access…',
  path: '',
  audio: true,
  video: true,
  speaker: true,
  ready: false,
  playing: false,
  playbackBlocked: false,
}

export function Call({ item }) {
  const { close, data } = useStudio()
  const [active, setActive] = useState(false)
  const [questionsOpen, setQuestions] = useState(true)
  const [error, setError] = useState('')
  const [call, setCall] = useState(initial)
  const local = useRef(null)
  const remote = useRef(null)
  const link = useRef(null)
  const role = data.user.role
  const eligible = role === 'therapist' && call.initialConsultation === true
  const showQuestions = eligible && questionsOpen

  useEffect(() => {
    if (!active) return
    const session = connect({
      id: item.id,
      role,
      api,
      ticket: currentTicket(),
      local: local.current,
      remote: remote.current,
      report: (changes) => setCall((previous) => ({ ...previous, ...changes })),
      failed: (message) => {
        setError(message)
        setActive(false)
      },
    })
    link.current = session
    return () => {
      session.stop()
      link.current = null
    }
  }, [active, item.id, role])

  function start() {
    setCall(initial)
    setQuestions(true)
    setError('')
    setActive(true)
  }

  function leave() {
    link.current?.stop()
    close()
  }

  return (
    <Modal title={'Video visit with ' + item.partner} close={leave} fullScreen={active}>
      {!active ? (
        <div className="stack">
          {error && <p role="alert">{error}</p>}
          <p>
            {fullDate(item.start)} IST · {item.reason}
          </p>
          <p>
            Your camera, microphone and speaker start on. Use headphones if both phones are nearby.
          </p>
          <button className="primary" onClick={start}>
            <Camera />
            {error ? 'Rejoin visit' : 'Use camera and microphone'}
          </button>
          <small>
            Keep this screen open during the call. Switching apps or locking your phone ends the
            visit.
          </small>
        </div>
      ) : (
        <div className="visit-call">
          <div className={'visit-layout' + (showQuestions && role === 'therapist' ? ' with-questions' : '')}>
          <div className="visit-screen">
            <video
              className="remote"
              aria-label="Remote video"
              ref={remote}
              playsInline
              autoPlay
              muted={!call.speaker}
            />
            <video
              className={'self' + (call.playing ? ' inset' : '')}
              aria-label="Local video"
              ref={local}
              playsInline
              autoPlay
              muted
              hidden={!call.video}
            />
            {!call.playing && !call.video && (
              <span>
                <VideoOff />
                Your camera is off
              </span>
            )}
          </div>
          {role === 'therapist' && showQuestions && <VisitInterview visit={item.id} />}
          </div>
          <div className="call-toolbar">
          <div className="visit-state">
            {eligible && <button className="secondary interview-toggle" aria-expanded={showQuestions}
              onClick={() => setQuestions(shown => !shown)}>{showQuestions ? 'Hide questions' : 'Consultation questions'}</button>}
            <b role="status">{call.status}</b>
            {call.status === 'Connected' && call.path && <small>{call.path}</small>}
            {call.ready && <small>{call.audio ? 'Mic on' : 'Mic muted'}</small>}
          </div>
          {call.playbackBlocked && (
            <p role="alert">Tap “Hear audio” to enable sound on this device.</p>
          )}
          <div className="visit-controls">
            <button
              className="secondary"
              disabled={!call.ready}
              onClick={() => link.current?.toggle('audio')}
            >
              {call.audio ? <Mic /> : <MicOff />}
              {call.audio ? 'Mute' : 'Unmute'}
            </button>
            <button
              className="secondary"
              disabled={!call.ready}
              onClick={() => link.current?.toggle('video')}
            >
              {call.video ? <Video /> : <VideoOff />}
              {call.video ? 'Stop video' : 'Start video'}
            </button>
            <button
              className="secondary"
              disabled={!call.ready}
              onClick={() => link.current?.speaker(!call.speaker)}
            >
              {call.speaker ? <Volume2 /> : <VolumeX />}
              {call.speaker ? 'Mute speaker' : 'Hear audio'}
            </button>
            <button className="hangup" onClick={leave}>
              <PhoneOff />
              Leave
            </button>
          </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
