import { useEffect, useRef, useState } from 'react'
import { availableDictation, prepareDictation } from './local-dictation.mjs'
import { appendDraftText } from './visit-review.mjs'

const languages = [['en-IN', 'English (India)'], ['hi-IN', 'Hindi'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)']]

export function NoteDictation({ fields, draft, change, onPending, disabled }) {
  const [open, setOpen] = useState(false)
  const [lang, setLang] = useState('en-IN')
  const [field, setField] = useState('subjective')
  const [support, setSupport] = useState(null)
  const [listening, setListening] = useState(false)
  const [preview, setPreview] = useState('')
  const [message, setMessage] = useState('')
  const active = useRef(null)
  const pending = listening || Boolean(preview)
  useEffect(() => { onPending(pending) }, [pending, onPending])
  useEffect(() => {
    if (!open) return
    let current = true
    setSupport(null)
    availableDictation(window, lang).then(Recognition => {
      if (current) setSupport({ lang, Recognition })
    })
    return () => { current = false }
  }, [open, lang])

  function abort() {
    if (!active.current) return
    const r = active.current
    active.current = null
    r.onend = r.onerror = r.onresult = null
    r.abort()
  }
  useEffect(() => {
    function pause() {
      if (!document.hidden || !active.current) return
      abort()
      setListening(false)
      setMessage('Dictation stopped when you left the screen.')
    }
    document.addEventListener('visibilitychange', pause)
    return () => { document.removeEventListener('visibilitychange', pause); abort() }
  }, [])

  function start() {
    if (active.current || pending || disabled || !support?.Recognition || support.lang !== lang) return
    setMessage('')
    let heard = false
    let failed = false
    try {
      const r = prepareDictation(support.Recognition, lang)
      active.current = r
      r.onresult = (event) => {
        const pieces = Array.from(event.results).filter(result => result.isFinal).map(result => result[0].transcript.trim())
        if (pieces.length) { heard = true; setPreview(pieces.join(' ')) }
      }
      r.onerror = (event) => {
        failed = true
        setMessage(event.error === 'not-allowed' ? 'Microphone permission was declined. You can type below.' :
          'The device could not complete dictation. Try again or type your note.')
      }
      r.onend = () => {
        active.current = null
        setListening(false)
        if (!heard && !failed) setMessage('No words were captured.')
      }
      setListening(true)
      r.start()
    } catch {
      abort()
      setListening(false)
      setMessage('On-device dictation could not start. You can type below.')
    }
  }
  const next = appendDraftText(draft[field], preview)
  return <details className="chart-tool" onToggle={event => {
    const expanded = event.currentTarget.open
    setOpen(expanded)
    if (!expanded && active.current) { abort(); setListening(false) }
  }}>
    <summary>Dictate a note{!open && preview ? ' · transcript pending' : ''}</summary>
    {open && <div className="chart-tool-body">
      <p>Dictate your own note after the conversation. Review the words before adding them to the record.</p>
      <div className="chart-input"><label htmlFor="note-dictation-language">Dictation language</label>
      <select id="note-dictation-language" value={lang} disabled={pending || disabled} onChange={e => { setLang(e.target.value); setMessage('') }}>
        {languages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></div>
      {!support || support.lang !== lang ? <p role="status">Checking on-device dictation…</p> : !support.Recognition ?
        <p role="status">On-device dictation is unavailable for this language here. Type directly into the note fields.</p> :
        <>
          <div className="chart-input"><label htmlFor="note-dictation-field">Dictate into</label>
          <select id="note-dictation-field" value={field} disabled={pending || disabled} onChange={e => setField(e.target.value)}>
            {fields.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></div>
          {listening ? <button type="button" className="secondary" onClick={() => active.current?.stop()}>Stop dictation</button> :
            !preview && <button type="button" className="secondary" disabled={disabled} onClick={start}>Start on-device dictation</button>}
          {listening && <p role="status">Listening on this device…</p>}
        </>}
      {message && <p role="status">{message}</p>}
      {!!preview && !listening && <>
        <label>Review transcript<textarea value={preview} onChange={e => setPreview(e.target.value)} /></label>
        {!next && <p>Shorten the transcript to fit the 1,200-character note field.</p>}
        <div className="chart-tool-actions">
          <button type="button" className="secondary" disabled={!next || disabled} onClick={() => {
            change(field, next); setPreview(''); setMessage('Added to the editable draft.')
          }}>Add to draft</button>
          <button type="button" className="link" disabled={disabled} onClick={() => {setPreview(''); setMessage('Transcript discarded.')}}>Discard transcript</button>
        </div>
      </>}
    </div>}
  </details>
}
