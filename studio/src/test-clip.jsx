import { useEffect, useRef, useState } from 'react'
import { getPiece } from './common'
import './test-clip.css'

export const warningText = {
  side: 'Trunk leaning sideways',
  tilt: 'Shoulders uneven',
  fore: 'Trunk leaning forward or back',
}
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
export const timer = (seconds) => clock(seconds) + ' / 1:00'
const parse = (list) => (list ? list.split(',').map((row) => row.split(':')) : [])

export function Warnings({ flags, totals, onSeek }) {
  const marks = parse(flags)
  if (!marks.length) return <p className="muted">No posture warnings were raised. This is not a clinical check.</p>
  return (
    <div className="clip-warnings">
      <p>{parse(totals).map(([code, n]) => warningText[code] + ' × ' + n).join(' · ')}</p>
      <ul>
        {marks.map(([at, code], i) => (
          <li key={i}>
            <button type="button" className="link" disabled={!onSeek} onClick={() => onSeek(+at)}>
              {clock(+at)} · {warningText[code]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Video({ blob, flags, totals }) {
  const video = useRef(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  // Browser recordings carry no duration, which blocks seeking until one is found.
  function findDuration() {
    const el = video.current
    if (el.duration !== Infinity) return
    el.addEventListener('timeupdate', () => { el.currentTime = 0 }, { once: true })
    el.currentTime = 1e9
  }
  function seek(seconds) {
    video.current.currentTime = seconds
    video.current.focus()
  }
  return (
    <div className="test-clip">
      {url && <video ref={video} src={url} controls muted playsInline preload="auto" onLoadedMetadata={findDuration} />}
      <Warnings flags={flags} totals={totals} onSeek={seek} />
    </div>
  )
}

// Loads the pieces only when someone asks to watch.
export function ClipPlayer({ result }) {
  const [blob, setBlob] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => { open.current = false }
  }, [])
  async function load() {
    setBusy(true)
    setError('')
    try {
      const first = await getPiece(result.id, 0)
      const parts = [first.data]
      for (let seq = 1; seq < first.chunks && open.current; seq++)
        parts.push((await getPiece(result.id, seq)).data)
      if (open.current) setBlob(new Blob(parts, { type: first.mime }))
    } catch (e) {
      if (open.current) setError(e.message)
    } finally {
      if (open.current) setBusy(false)
    }
  }
  if (blob) return <Video blob={blob} flags={result.flags} totals={result.flagTotals} />
  return (
    <div>
      <button type="button" className="secondary small" disabled={busy} onClick={load}>
        {busy ? 'Loading video…' : 'Watch video'}
      </button>
      {error && <p role="alert">{error}</p>}
      <Warnings flags={result.flags} totals={result.flagTotals} />
    </div>
  )
}

export function TestResult({ result, remove }) {
  const [confirming, confirm] = useState(false),
    [error, setError] = useState('')
  return (
    <div className="test-result">
      <p><b>Recorded test</b></p>
      {result.clip
        ? <ClipPlayer key={result.clip} result={result} />
        : <><p className="muted">Video removed</p><Warnings flags={result.flags} totals={result.flagTotals} /></>}
      {remove && result.clip && (confirming
        ? <div className="row wrap">
            <span>Delete this video? Your numbers stay.</span>
            <button type="button" className="secondary small" onClick={() => confirm(false)}>Keep it</button>
            <button type="button" className="secondary small" onClick={() => remove().catch((e) => setError(e.message))}>Delete for good</button>
          </div>
        : <button type="button" className="link" onClick={() => confirm(true)}>Delete video</button>)}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
