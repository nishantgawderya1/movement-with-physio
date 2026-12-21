import {useEffect,useRef,useState} from 'react'
import {startMotion} from '../../studio/public/motion/index.js'

export function Overview({state,role,go}) {
  const therapist=role==='therapist'
  const entries=[
    [therapist?'Patients':'Care team','2',therapist?'Asha Rao and Arjun Shah':'Mira Sen and Leena Das','people'],
    ['Exercise plan',Object.keys(state.plan).length,'Movements assigned to Asha','exercises'],
    ['Appointments','3','Two completed visits and one follow-up','visits'],
    ['Practice sessions',state.sessions.length,'Recorded in Asha’s history','progress']
  ]
  return <section aria-label="Overview"><div className="metric-grid">{entries.map(([label,value,detail,id])=>
    <button key={id} onClick={()=>go(id)}><small>{label}</small><strong>{value}</strong><span>{detail}</span></button>)}</div>
    <div className="summary-grid"><section className="sheet"><h2>Next appointment</h2><p>Asha Rao with Mira Sen</p><p>Shoulder follow-up · Video visit</p><button onClick={()=>go('visits')}>View appointments</button></section>
    <section className="sheet"><h2>{therapist?'Patient goal':'My recovery goal'}</h2><blockquote>“I want to reach the kitchen shelf comfortably.”</blockquote><button onClick={()=>go('intake')}>View shoulder intake</button></section></div></section>
}
export function ProfileDemo({role,theme,onTheme}) {
  const therapist=role==='therapist'
  const rows=therapist?[['Role','Physiotherapist'],['Practice','Musculoskeletal physiotherapy'],['Care team','Leena Das'],['Location','South Delhi']]:[['Age','38 years'],['Primary therapist','Mira Sen'],['Care area','Right shoulder'],['Location','South Delhi']]
  return <div className="summary-grid"><section className="sheet"><h2>{therapist?'Mira Sen':'Asha Rao'}</h2><dl className="profile-fields">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
   <section className="sheet"><h2>Appearance</h2><label>Demo theme<select value={theme} onChange={e=>onTheme(e.target.value)}><option value="light">Warm white</option><option value="dark">Charcoal</option></select></label><p>Saved for this role on this device.</p></section></div>
}
export function MotionExample() {
  const canvas=useRef(null), runner=useRef(null)
  const [started,setStarted]=useState(false),[stats,setStats]=useState(null)
  useEffect(()=>()=>runner.current?.stop(),[])
  function play(){
    runner.current?.stop();setStarted(true);setStats(null)
    runner.current=startMotion({canvas:canvas.current,mode:'replay',exercise:'raise',target:2,
      onFrame:frame=>{setStats(frame);if(frame.done)setStarted(false)},
      onError:message=>{setStats({cue:message});setStarted(false)}})
  }
  return <section className="sheet motion-sample"><h2>Shoulder raise tracking example</h2><p>Replay a synthetic movement through the rep counter. You can present this example without a camera.</p>
    <canvas ref={canvas} width="960" height="540" hidden={!started&&!stats} aria-label="Simulated shoulder raise"/>
    {stats&&<p>{stats.reps||0} / 2 reps · {stats.done?'Replay complete':stats.cue}</p>}
    <button onClick={started?()=>{runner.current?.stop();setStarted(false)}:play}>{started?'Pause sample':stats?'Replay tracking sample':'Play tracking sample'}</button></section>
}