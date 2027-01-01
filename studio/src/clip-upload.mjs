const PIECE = 524_288
const MAX_BYTES = 10_000_000

// Safe to repeat with the same requestId: the server keeps one clip for it.
export async function uploadClip({ blob, mime, plan, requestId, call, put }) {
  if (blob.size > MAX_BYTES)
    throw new Error('This video is over 10 MB, so it can’t be sent. Record a shorter one.')
  const { id, chunks } = await call('clipstart', { plan, mime, bytes: blob.size, requestId })
  for (let seq = 0; seq < chunks; seq++) await put(id, seq, blob.slice(seq * PIECE, (seq + 1) * PIECE))
  return id
}
