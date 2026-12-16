// store.mjs encodes the two password verification strings with Buffer.from.
export const Buffer = { from: (text) => new TextEncoder().encode(text) }
