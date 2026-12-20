import test from 'node:test'
import assert from 'node:assert/strict'
import {recoverySummary,dayStart,dayMs} from '../src/recovery.mjs'

test('analytics sum split daily targets, respect assignment dates and distinguish pain and camera measures',()=>{
  const now=Date.parse('2026-12-22T09:00:00Z'), today=dayStart(now)
  const plans=[{id:1,patient:1,exercise:'raise',reps:3,created:today-dayMs+900000,active:1},
    {id:2,patient:1,exercise:'knee',reps:2,created:today+1000,active:1}]
  const log={plan:1,patient:1,exercise:'raise',at:now,source:'manual',reps:1,pain:0,range:null}
  const results=[log,{...log,id:2,source:'camera',reps:2,range:59,pain:null},{...log,at:today-1,pain:4},
    {...log,patient:2},{...log,source:'replay'},{...log,at:now-30*dayMs}]
  const bookings=[{patient:1,status:'completed',initialConsultation:true},{patient:1,status:'requested'},{patient:2,status:'completed'}]
  const stats=recoverySummary({plans,results,bookings},1,7,'',now)
  assert.deepEqual([stats.achieved,stats.due,stats.logs.length,stats.visits,stats.consultations],[1,3,3,1,1])
  assert.deepEqual(stats.daily.slice(-2).map(d=>d.reps),[1,3])
  assert.deepEqual(stats.pain.map(r=>r.pain),[4,0])
  assert.deepEqual(stats.range.map(r=>r.range),[59])
  const knee=recoverySummary({plans,results,bookings},1,28,'knee',now)
  assert.deepEqual([knee.due,knee.achieved,knee.logs.length,knee.visits],[1,0,0,1])
})
