import { randomUUID } from 'node:crypto'

// One call per booking. Signalling is ephemeral, and each side acknowledges
// messages by sequence number so a lost poll does not discard an offer.
export function makeRooms() {
  const rooms = new Map()
  function expire() {
    for (const [id, room] of rooms) {
      if (Object.values(room.members).some((m) => Date.now() - m.at > 45000)) rooms.delete(id)
    }
  }
  return {
    close: (id) => rooms.delete(id),
    leave(token) {
      for (const [id, room] of rooms) {
        if (Object.values(room.members).some((m) => m.token === token)) rooms.delete(id)
      }
    },
    handle(id, token, role, b) {
      expire()
      let room = rooms.get(id)
      const peer = role === 'patient' ? 'therapist' : 'patient'
      if (b.op === 'join') {
        if (room?.members[role])
          throw Object.assign(
            new Error(
              'This role is already in the room. Leave the other window or retry in 45 seconds.',
            ),
            { status: 409 },
          )
        if (!room) {
          room = { key: randomUUID(), members: {}, sequence: 0 }
          rooms.set(id, room)
        }
        room.members[role] = { token, at: Date.now(), queue: [] }
        return { key: room.key }
      }
      const member = room?.members[role]
      if (!member || room.key !== b.key || member.token !== token) return { ended: true }
      member.at = Date.now()
      if (b.op === 'leave') {
        rooms.delete(id)
        return { ended: true }
      }
      const other = room.members[peer]
      if (b.op === 'send' && other && (b.signal?.candidate || b.signal?.description)) {
        if (other.queue.length >= 128)
          throw Object.assign(new Error('Connection interrupted. Rejoin the room.'), { status: 409 })
        other.queue.push({ id: ++room.sequence, signal: b.signal })
      }
      if (Number.isInteger(b.ack)) member.queue = member.queue.filter((m) => m.id > b.ack)
      return { ready: Boolean(other), messages: member.queue }
    },
  }
}
