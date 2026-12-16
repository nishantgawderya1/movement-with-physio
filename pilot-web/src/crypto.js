import { scrypt } from '@noble/hashes/scrypt.js'
import { bytesToHex } from '@noble/hashes/utils.js'

function bytes(data) {
  return {
    toString(format) {
      if (format === 'hex') return bytesToHex(data)
      if (format === 'base64url')
        return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
      throw new Error('Unsupported encoding')
    },
  }
}

export const randomUUID = () => crypto.randomUUID()
export const randomBytes = (size) => bytes(crypto.getRandomValues(new Uint8Array(size)))

// Match Studio's Node scryptSync parameters and UTF-8 string salts. Run only
// in the worker so the UI and the camera stream stay responsive.
export function scryptSync(password, salt, dkLen) {
  return bytes(scrypt(password, salt, { N: 16384, r: 8, p: 1, dkLen }))
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
