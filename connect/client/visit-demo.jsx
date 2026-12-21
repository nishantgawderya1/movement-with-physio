import {useEffect, useState} from 'react'
import {interviewFor} from '../server/consultation.mjs'

const day = 86400000
const intake = {
  age:38, region:'Shoulder', side:'Right', pain:4,
  concern:'I notice the discomfort when I lift my right arm to a high shelf.',
  history:'Asha reports no previous shoulder surgery. She spends most of her workday at a desk.',
  goal:'Reach the kitchen shelf comfortably.',
}
const interview = interviewFor(intake)
const sampleAnswers = {
  onset:'Gradually', course:'About the same', activity:'Reaching overhead',
  situation:'With the arm raised', effect:'Independent with changes',
  priority:'Daily activities', plan:'Assign a home exercise',
}
const people = {
  asha:{name:'Asha Rao', descriptor:'Shoulder · Home exercise plan', area:'South Delhi', title:'Patient', detail:'Asha is working with Mira on her goal of reaching the kitchen shelf comfortably.'},
  arjun:{name:'Arjun Shah', descriptor:'Knee · Follow-up booked', area:'New Delhi', title:'Patient', detail:'Arjun would like to use the stairs in his apartment building more comfortably. His next visit will review that goal.'},
  mira:{name:'Mira Sen', descriptor:'Primary physiotherapist', area:'South Delhi', title:'Physiotherapist', detail:'Mira reviewed Asha’s shoulder intake and manages her home exercise plan and follow-up visits.'},
  leena:{name:'Leena Das', descriptor:'Covering physiotherapist', area:'South Delhi', title:'Physiotherapist', detail:'Leena helps Mira coordinate video appointments and provides a second point of contact for Asha.'},
}

const css = `
.demo-feature{min-width:0;color:inherit}.demo-feature .feature-row{display:grid;grid-template-columns:minmax(185px,.77fr) minmax(0,1.4fr);gap:clamp(12px,2.5vw,28px);align-items:start}.demo-feature .feature-list{display:grid;gap:6px}.demo-feature .feature-list button{display:block;width:100%;min-height:54px;text-align:left;background:transparent;border:1px solid transparent;padding:8px 11px}.demo-feature .feature-list button[aria-pressed=true]{background:#e8f0e9;border-color:#bccfc2}.demo-feature .feature-list strong,.demo-feature .feature-list small,.demo-feature dd,.demo-feature p{overflow-wrap:anywhere}.demo-feature .feature-detail{min-width:0;padding:0 0 0 16px;border-left:1px solid #d9ded5}.demo-feature h3{font-size:1.16rem;line-height:1.35;margin:0 0 .4rem}.demo-feature p{margin:.5rem 0 1rem}.demo-feature details{margin:.7rem 0}.demo-feature summary{cursor:pointer;font-weight:700;padding:8px 0}.demo-feature dl{margin:0}.demo-feature .facts div{padding:9px 0;border-bottom:1px solid #e2e6dd}.demo-feature dt{font-size:.88rem;color:#405d52}.demo-feature dd{margin:3px 0 0}.demo-feature .interview-list{display:grid;gap:12px;margin-top:.6rem}.demo-feature .interview-list label{display:grid;gap:4px}.demo-feature select{min-width:0;max-width:100%;font:inherit;background:#fffefa;border:1px solid #adbaaf;border-radius:8px;padding:8px;color:inherit}.demo-feature .thread-feed{list-style:none;padding:0;display:flex;flex-direction:column;gap:9px;max-height:300px;overflow:auto;scrollbar-gutter:stable;margin:12px 0}.demo-feature .thread-feed li{max-width:88%;border-radius:12px;padding:8px 12px;background:#f0f0e9;align-self:flex-start;overflow-wrap:anywhere}.demo-feature .thread-feed .mine{background:#e3eee4;align-self:flex-end}.demo-feature .thread-feed small{margin-bottom:2px}.demo-feature .demo-replies{display:flex;gap:6px;flex-wrap:wrap}.demo-feature .demo-replies button{font-size:.92rem;text-align:left}.demo-feature .feature-detail form{display:grid;gap:12px}.demo-feature .feature-detail input{width:100%}.demo-feature .thread-hint{font-size:.9rem;color:#4a635b}.demo-feature .thread-back{display:none}.demo-feature .thread-mobile-list{display:none}@media(max-width:680px){.demo-feature .feature-row{grid-template-columns:1fr}.demo-feature .feature-detail{padding:12px 0 0;border-left:0;border-top:1px solid #d9ded5}.demo-feature .feature-list button{padding:7px 8px}.demo-feature .thread-mobile-list,.demo-feature .thread-back{display:block}.demo-feature .thread-back{margin-bottom:12px}.demo-feature .thread-layout .feature-list{display:none}.demo-feature .thread-layout.show-list .feature-list{display:grid}.demo-feature .thread-layout.show-list .feature-detail{display:none}.demo-feature .thread-layout .feature-detail{border:0;padding:0}}
`

function Section({title,children}) {
  return <section className="sheet demo-feature"><style>{css}</style><h2>{title}</h2>{children}</section>
}
function Facts({items}) {
  return <dl className="facts">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}
function chooseItem(id,selected,onSelect,name,detail) {
  return <button key={id} type="button" aria-pressed={selected===id} onClick={()=>onSelect(id)}><strong>{name}</strong><small>{detail}</small></button>
}
function roomDate(state,offset) {
  const start = Number(state?.expires) || Date.now()+day
  return new Date(start-day+offset*day).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'})
}

export function IntakeDemo({role}) {
  return <Section title={role==='patient'?'Your shoulder intake':'Asha’s shoulder intake'}>
    <div className="feature-row"><div><h3>Asha Rao</h3><p>38 years · South Delhi</p><strong>Daily activity goal</strong><p>“{intake.goal}”</p></div>
    <div className="feature-detail"><Facts items={[
      ['Main concern',intake.concern],['Body area',intake.side+' shoulder'],['Reported pain',intake.pain+' out of 10'],
      ['History shared at intake',intake.history],
    ]}/></div></div>
  </Section>
}

const visits = [
  {id:'next',name:'Next video follow-up',offset:1,time:'4:00 pm',status:'Confirmed',purpose:'Review the home practice log and discuss how reaching the shelf feels this week.'},
  {id:'follow',name:'Home practice review',offset:-2,time:'4:00 pm',status:'Completed',purpose:'Mira and Asha reviewed the demonstration video and discussed how to record completed reps.'},
  {id:'first',name:'First shoulder consultation',offset:-7,time:'11:00 am',status:'Completed',purpose:'Mira reviewed Asha’s intake, discussed the shelf-reaching goal and recorded the shoulder interview.'},
]
function Interview({role,state,onDemoAction}) {
  const [pending,setPending]=useState(false)
  const [notice,setNotice]=useState('')
  const answers={...sampleAnswers,...state?.answers}
  async function change(question,answer){
    setPending(true);setNotice('')
    try{await onDemoAction('answer',{question,answer});setNotice('Interview answer saved.')}
    catch(e){setNotice(e.message||'Could not save the answer. Please try again.')}
    finally{setPending(false)}
  }
  return <details open><summary>Shoulder interview · {interview.questions.length} questions</summary>
    {role==='therapist'?<div className="interview-list">{interview.questions.map(q=><label key={q.id}>{q.prompt}
      <select value={answers[q.id]} disabled={pending} onChange={e=>change(q.id,e.target.value)}>{q.options.map(o=><option key={o}>{o}</option>)}</select>
    </label>)}</div>:<Facts items={interview.questions.map(q=>[q.label,answers[q.id]])}/>}
    <div role="status">{notice}</div>
  </details>
}
export function VisitDemo({role,state,onDemoAction}) {
  const [selected,select]=useState('next')
  const visit=visits.find(v=>v.id===selected)
  return <Section title={role==='therapist'?'Visits with Asha':'Your visits with Mira'}><div className="feature-row">
    <div className="feature-list" aria-label="Visit list">{visits.map(v=>chooseItem(v.id,selected,select,v.name,roomDate(state,v.offset)+' · '+v.status))}</div>
    <div className="feature-detail"><h3>{visit.name}</h3><small>{roomDate(state,visit.offset)} · {visit.time} IST · {visit.status}</small><p>{visit.purpose}</p>
    {selected==='first'?<Interview role={role} state={state} onDemoAction={onDemoAction}/>:<Facts items={[['Participants','Asha Rao and Mira Sen'],['Format','Video follow-up'],['Focus','Right shoulder · Home exercise plan']]}/>}
    </div></div></Section>
}

const threads={
  'asha-mira':{patient:'asha',therapist:'mira',messages:[
    ['therapist','I added the shoulder pendulum video to your plan. Can you see it on your phone?'],
    ['patient','Yes, I can see the video and the box for my reps.'],
    ['therapist','Great. We can look at your practice history together at our next visit.']]},
  'asha-leena':{patient:'asha',therapist:'leena',messages:[
    ['therapist','Hi Asha, I’m helping Mira coordinate the next video visit.'],
    ['patient','Thank you. The afternoon time works for me.']]},
  'arjun-mira':{patient:'arjun',therapist:'mira',messages:[
    ['patient','Can we review my stairs goal during our follow-up?'],
    ['therapist','Yes, I have added it to our discussion for the next visit.']]},
}
const replies={
  therapist:['Let’s review this at our next visit.','Thanks for the update.'],
  patient:['I’ll bring this up at my next visit.','Thanks, I can see the update.'],
}
export function ChatDemo({role,state,onDemoAction}) {
  const [selected,select]=useState('asha-mira')
  const [showList,setShowList]=useState(true)
  const [waiting,setWaiting]=useState(false)
  const [notice,setNotice]=useState('')
  const ids=role==='therapist'?['asha-mira','arjun-mira']:['asha-mira','asha-leena']
  const id=ids.includes(selected)?selected:'asha-mira'
  const thread=threads[id]
  const peer=t=>people[t[role==='therapist'?'patient':'therapist']].name
  const roomMessages=Array.isArray(state?.messages)?state.messages:[]
  const transcript=t=>[...threads[t].messages,...roomMessages.filter(m=>m.thread===t&&replies[m.role]?.[m.reply]).map(m=>[m.role,replies[m.role][m.reply]])]
  const messages=transcript(id)
  const feed=useRefFeed(messages.length,id)
  async function send(reply){
    setWaiting(true);setNotice('')
    try{await onDemoAction('message',{thread:id,role,reply});setNotice('Demo reply sent.')}
    catch(e){setNotice(e.message||'Could not send the reply. Please try again.')}
    finally{setWaiting(false)}
  }
  return <Section title="Messages"><div className={'feature-row thread-layout'+(showList?' show-list':'')}>
    <div className="feature-list" aria-label="Conversations">{ids.map(t=>chooseItem(t,id,v=>{select(v);setShowList(false);setNotice('')},peer(threads[t]),transcript(t).at(-1)[1]))}</div>
    <div className="feature-detail"><button type="button" className="thread-back" onClick={()=>setShowList(true)}>All conversations</button><h3>{peer(thread)}</h3>
    <ul ref={feed} className="thread-feed" aria-label="Conversation messages">{messages.map(([author,msg],i)=><li key={i} className={author===role?'mine':''}><small>{people[thread[author]].name}</small>{msg}</li>)}</ul>
    <p className="thread-hint">Send a demo reply</p><div className="demo-replies">{replies[role].map((label,i)=><button type="button" disabled={waiting} key={label} onClick={()=>send(i)}>{label}</button>)}</div>
    <div role="status">{notice}</div></div></div></Section>
}
function useRefFeed(count,thread){
  const [node,setNode]=useState(null)
  useEffect(()=>{if(node)node.scrollTop=node.scrollHeight},[count,thread,node])
  return setNode
}

export function DirectoryDemo({role}) {
  const [id,setId]=useState('')
  const [query,setQuery]=useState('')
  const ids=role==='patient'?['mira','leena']:['asha','arjun']
  const matches=ids.filter(k=>[people[k].name,people[k].descriptor,people[k].area].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const active=matches.includes(id)?id:matches[0]
  const person=people[active]
  return <Section title={role==='patient'?'Your care team':'Patient roster'}><div className="feature-row">
    <div><label>{role==='patient'?'Find a therapist by name or area':'Find a patient'}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={role==='patient'?'Try South Delhi':'Try Asha or knee'}/></label>
      <div className="feature-list" aria-label={role==='patient'?'Therapists':'Patients'}>{matches.map(k=>chooseItem(k,active,setId,people[k].name,people[k].descriptor))}</div></div>
    {person?<div className="feature-detail"><h3>{person.name}</h3><p>{person.detail}</p><Facts items={[['City and area',person.area],['Care relationship',person.descriptor]]}/></div>
      :<div className="feature-detail"><p role="status">No matches for this search.</p><button onClick={()=>setQuery('')}>Show everyone</button></div>}
    </div></Section>
}
