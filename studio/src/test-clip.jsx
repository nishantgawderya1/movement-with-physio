import { useEffect, useRef, useState } from 'react'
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
