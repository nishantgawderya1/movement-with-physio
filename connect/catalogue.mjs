import shortlist from './catalogue.json' with { type: 'json' }
import { cameraExercises as tracked } from '../studio/public/motion/counter.js'

const camera = new Map(tracked.map(item => [item.id, item]))
const legacyAreas = { curl: 'Upper arm or elbow', raise: 'Shoulder' }
export const bodyAreas = [...new Set(shortlist.map(item => item.region))]
export const movements = [
  ...shortlist.map(item => ({ ...camera.get(item.id), ...item, tracked: camera.has(item.id) })),
  ...tracked.filter(item => legacyAreas[item.id]).map(item => ({
    ...item, region: legacyAreas[item.id], tracked: true,
  })),
]
const byId = new Map(movements.map(item => [item.id, item]))
export const movementById = id => byId.get(id)
