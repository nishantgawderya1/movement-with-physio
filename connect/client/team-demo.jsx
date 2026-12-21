import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import catalogue from '../catalogue.json'
import {VisitDemo, ChatDemo, IntakeDemo, DirectoryDemo} from './visit-demo'
import {ProgressDemo} from './progress-demo'
import {Overview, ProfileDemo, MotionExample} from './demo-overview'
import './team-demo.css'

const clips = catalogue.filter(item => item.video)
const byId = Object.fromEntries(catalogue.map(item => [item.id,item]))
const params = new URLSearchParams(location.hash.slice(1))
const roleFromUrl = params.get('role') === 'patient' ? 'patient' : 'therapist'
const sections = {overview:'Overview', exercises:'Exercises', visits:'Visits', messages:'Messages', progress:'Progress', people:'Patients', intake:'Intake', profile:'Profile'}
const sectionFrom = value => Object.hasOwn(sections,value) ? value : 'exercises'
function roomFrom(input) {
  const v = String(input || '').trim()
  const id = v.includes('#') ? new URLSearchParams(v.split('#')[1]).get('room') : v
  return /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id || '') ? id : ''
}
function roomLink(id, role, section='exercises') { return location.origin + '/team-demo.html#' + new URLSearchParams({room:id,role,section}) }
async function request(data) {
  const response = await fetch('/api/teamdemo',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),credentials:'omit',signal:AbortSignal.timeout(15000)})
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Could not reach this rehearsal.')
  return result
}
function Video({item}) {
  if (!item.video) return <section className="reference-box"><h3>Exercise reference</h3><p>{item.publisher}</p><a href={item.reference} target="_blank" rel="noreferrer">Open exercise reference</a></section>
  return <div className="clip"><video key={item.id} controls playsInline preload="metadata" poster={item.poster} aria-label={item.name + ' demonstration'} src={item.video}/>
    <details><summary>Video credit</summary><p>{item.credit} Converted to MP4. <a href={item.reference} target="_blank" rel="noreferrer">Original film</a> · <a href={item.licenseUrl} target="_blank" rel="noreferrer">{item.license}</a></p></details></div>
}
function App() {
  const [state,setState] = useState(null)
  const [role,setRole] = useState(roleFromUrl)
  const [section,setSection] = useState(()=>sectionFrom(params.get('section')))
  const [allExercises,browse] = useState(false)
  const [region,filterRegion] = useState('')
  const [theme,setTheme] = useState('light')
  useEffect(()=>{
    let saved='light'
    try {saved=localStorage.getItem('revive.rehearsal.theme.'+role)||'light'} catch {}
    setTheme(saved)
  },[role])
  useEffect(()=>{document.documentElement.dataset.demoTheme=theme},[theme])
  function chooseTheme(value){setTheme(value);try{localStorage.setItem('revive.rehearsal.theme.'+role,value)}catch{}}
  const [selected,select] = useState('shoulder-pendulum')
  const [reps,setReps] = useState('2')
  const [busy,setBusy] = useState(false)
  const [message,announce] = useState('')
  const [failure,fail] = useState('')
  const [copyValue,showCopy] = useState('')
  const [joinValue,editJoin] = useState('')
  const [joining,showJoin] = useState(false)
  const retry = useRef(null)
  const currentRoom = useRef('')
  const item = byId[selected]
  const therapist = role === 'therapist'
  function receive(value) {
    if (currentRoom.current === value.id) setState(old => old?.id === value.id && old.revision > value.revision ? old : value)
  }
  async function openRoom(id, nextRole, nextSection='exercises') {
    fail(''); announce(''); setBusy(true)
    try {
      const value = await request(id ? {op:'read',room:id} : {op:'create'})
      currentRoom.current = value.id; setState(value); setRole(nextRole); select('shoulder-pendulum'); setReps('2')
      setSection(nextSection);browse(false);filterRegion('');history.replaceState(null,'',roomLink(value.id,nextRole,nextSection)); showCopy(''); showJoin(false); retry.current=null
    } catch(e) {fail(e.message)} finally {setBusy(false)}
  }
  useEffect(()=>{openRoom(params.get('room'),roleFromUrl,sectionFrom(params.get('section')))},[])
  useEffect(()=>{
    if (!state) return
    let active = true
    const refresh = async () => {
      if (document.hidden) return
      try {const result = await request({op:'read',room:state.id}); if(active){receive(result); fail(old=>old.startsWith('Sync paused')?'':old)}}
      catch(e) {if(active)fail('Sync paused. ' + e.message)}
    }
    const timer=setInterval(refresh,3500); document.addEventListener('visibilitychange',refresh)
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[state?.id])
  function changeRole(next) {
    setRole(next); history.replaceState(null,'',roomLink(state.id,next,section)); announce(''); showCopy(''); setReps(String(state.plan[selected] || 2))
    if(next==='patient' && !state.plan[selected]){select('shoulder-pendulum');setReps(String(state.plan['shoulder-pendulum']))}
  }
  function go(next){
    setSection(next); announce('');history.replaceState(null,'',roomLink(state.id,role,next));window.scrollTo(0,0)
  }
  const featureRetry=useRef(null)
  async function demoAction(op,fields){
    const action={op,room:state.id,...fields}, key=JSON.stringify(action)
    if(featureRetry.current?.key!==key)featureRetry.current={key,id:crypto.randomUUID()}
    const value=await request({...action,requestId:featureRetry.current.id})
    receive(value);featureRetry.current=null
  }
  async function save(e) {
    e.preventDefault(); setBusy(true); fail(''); announce('')
    const action={op:therapist?'assign':'log',room:state.id,exercise:selected,reps:Number(reps)}
    const key=JSON.stringify(action)
    if(retry.current?.key!==key) retry.current={key,id:crypto.randomUUID()}
    try {
      const result=await request({...action,requestId:retry.current.id}); receive(result); retry.current=null
      announce(therapist?'Saved to Asha’s plan.':reps+' reps saved. Mira can now see this session.')
    } catch(e){fail(e.message)}finally{setBusy(false)}
  }
  async function share() {
    const link=roomLink(state.id,'patient')
    try {await navigator.clipboard.writeText(link);announce('Patient link copied. Open it on the second device.')}
    catch {showCopy(link)}
  }
  const choices=therapist?(allExercises?catalogue.filter(c=>!region||c.region===region):clips):catalogue.filter(c=>state?.plan[c.id])
  const title=section==='people'&&!therapist?'Care team':sections[section]
  const featureProps={state,role,onDemoAction:demoAction}
  return <><header className="mast"><a href="/" aria-label="Revive home"><img src="/revive-wordmark.png" alt="Revive"/></a><span>Team demo <b>·</b> Fictional data</span></header><main>
    {!state ? <section className="intro"><small>Revive rehearsal</small><h1>{failure?'Open a rehearsal':'Preparing your workspace…'}</h1>{failure&&<><p role="alert">{failure}</p><button onClick={()=>openRoom(params.get('room'),role)}>Retry</button> <button onClick={()=>openRoom('',role)}>Start a new rehearsal</button></>}</section> :
    <><nav className="roles" aria-label="Demo role">{['therapist','patient'].map(r=><button key={r} aria-pressed={r===role} onClick={()=>changeRole(r)} disabled={busy}>{r==='therapist'?'Therapist view':'Patient view'}</button>)}</nav>
    <nav className="sections" aria-label="Demo sections">{Object.entries(sections).map(([id,label])=><button key={id} aria-current={section===id?'page':undefined} onClick={()=>go(id)}>{id==='people'&&!therapist?'Care team':label}</button>)}</nav>
    {section==='exercises'?<><section className="intro"><small>{therapist?'Mira Sen’s practice':'Asha Rao’s home plan'}</small><h1>{therapist?'Asha’s care plan':'Your home practice'}</h1><p>{therapist?'Shoulder intake · Asha wants to reach the kitchen shelf comfortably.':'Mira Sen has prepared these exercises for you. Watch a demonstration, then record your practice.'}</p></section>
    <div className="grid"><section className="sheet film"><div className="film-head"><small>{item.region}</small><h2>{item.name}</h2></div><Video item={item}/>
      <form onSubmit={save}><label>{therapist?'Target reps':'Reps completed'}<input type="number" inputMode="numeric" min="1" max="40" required value={reps} onChange={e=>setReps(e.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Saving…':therapist?'Save to patient plan':'Log reps'}</button></form>
      {!therapist&&<p className="hint">Assigned target · {state.plan[selected]} reps per session</p>}
    </section><aside><section className="sheet"><h2>{therapist?(allExercises?'Exercise catalogue':'Video library'):'Your exercises'}</h2>{therapist&&<div className="catalogue-filter"><button onClick={()=>{browse(!allExercises);filterRegion('')}}>{allExercises?'Show four in-app videos':'Browse all 54 exercises'}</button>{allExercises&&<label>Body region<select data-demo-region="" value={region} onChange={e=>filterRegion(e.target.value)}><option value="">All body regions</option>{[...new Set(catalogue.map(c=>c.region))].map(name=><option key={name}>{name}</option>)}</select></label>}</div>}<div className="choices">{choices.map(c=><button data-demo-exercise={c.id} key={c.id} aria-pressed={c.id===selected} onClick={()=>{select(c.id);setReps(String(state.plan[c.id]||2));announce('')}}>{c.poster?<img src={c.poster} alt=""/>:<span className="reference-icon" aria-hidden="true">↗</span>}<span>{c.name}<small>{therapist?c.region:state.plan[c.id]+' reps'}</small></span></button>)}</div></section>
    <section className="sheet activity"><h2>Practice history</h2><ul>{state.sessions.map((s,i)=><li key={s.at+'-'+i}><strong>{s.reps} reps</strong><span>{byId[s.exercise].name}<small>{s.sample?'Sample session':new Date(s.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+' · Patient logged'}</small></span></li>)}</ul></section></aside></div>
    </>:<><section className="intro"><small>{therapist?'Mira Sen’s practice':'Asha Rao’s workspace'}</small><h1>{title}</h1></section>
      {section==='overview'&&<Overview {...featureProps} go={go}/>}
      {section==='visits'&&<VisitDemo {...featureProps}/>}
      {section==='messages'&&<ChatDemo key={role} {...featureProps}/>}
      {section==='progress'&&<><ProgressDemo {...featureProps}/><MotionExample/></>}
      {section==='people'&&<DirectoryDemo key={role} {...featureProps} go={go}/>}
      {section==='intake'&&<IntakeDemo {...featureProps}/>}
      {section==='profile'&&<ProfileDemo role={role} theme={theme} onTheme={chooseTheme}/>}
    </>}
    <div className="status" role="status">{message}</div>{failure&&<p role="alert">{failure}</p>}
    <footer><div><h2>Present on two devices</h2><p>Open the patient link on your phone. Both screens share this rehearsal for 24 hours.</p></div><div className="tools"><button onClick={share}>Copy patient link</button><button onClick={()=>showJoin(!joining)}>Join a rehearsal</button><button disabled={busy} onClick={()=>openRoom('',role)}>New rehearsal</button></div>
    {copyValue&&<label>Patient link<input readOnly value={copyValue} onFocus={e=>e.target.select()}/></label>}
    {joining&&<form onSubmit={e=>{e.preventDefault();const id=roomFrom(joinValue);if(id)openRoom(id,'patient');else fail('Paste the complete patient rehearsal link.')}}><label>Patient rehearsal link<input value={joinValue} onChange={e=>editJoin(e.target.value)} required/></label><button>Join</button></form>}</footer></>}
  </main></>
}
createRoot(document.getElementById('demo')).render(<App/>)