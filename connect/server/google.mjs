import { randomBytes, createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { check, getSession, initialState, issue, signIn } from './auth.mjs'

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const hash = value => createHash('sha256').update(value).digest('hex')
export async function verifyGoogle(token, clientId, resolver = keys, androidClientId) {
  check(typeof token === 'string' && token.length <= 12000, 400, 'Choose a Google account.')
  try {
    const {payload} = await jwtVerify(token, resolver, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: clientId,
      algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
    })
    if (typeof payload.sub !== 'string' || !payload.sub || (payload.azp && payload.azp !== clientId && payload.azp !== androidClientId)) throw Error()
    return payload
  } catch {
    check(false, 401, 'Google could not verify this sign-in. Please try again.')
  }
}

export async function google(runtime, action, body, token, ip, device) {
  const {store, secret, expires, env} = runtime
  const clientId = env.GOOGLE_WEB_CLIENT_ID
  if (action === 'googleconfig') return {enabled: Boolean(clientId)}
  check(clientId, 503, 'Google sign-in is not available yet.')
  check(await store.limit(hash('google:' + action + ':' + ip), 40, 600000), 429, 'Please try again later.')
  const nativeFinish = (action === 'googlefinish' || action === 'googlelink') && typeof body.credential === 'string'
  const identity = nativeFinish || action === 'googleverify'
    ? await verifyGoogle(body.credential, clientId, runtime.googleKeys, env.GOOGLE_ANDROID_CLIENT_ID) : null
  return store.transact(initialState, async db => {
    const now = Date.now()
    db.googleRequests = (db.googleRequests || []).filter(r => r.expires > now)
    if (action === 'googlestart') {
      check(['link','login','activate'].includes(body.mode), 400, 'Choose a sign-in option.')
      const owner = body.mode === 'link' ? getSession(db, token).key : null
      check(db.googleRequests.length < 2000, 429, 'Please try again later.')
      const nonce = randomBytes(24).toString('base64url'), verifier = randomBytes(32).toString('base64url')
      db.googleRequests.push({nonce, proof:hash(verifier), mode:body.mode, owner, expires:now + 600000})
      return {value:{nonce,verifier,clientId},changed:true}
    }
    const request = db.googleRequests.find(r => r.nonce === body.nonce)
    check(request, 400, 'This sign-in expired. Start again in Revive.')
    if (action === 'googleoptions') return {value:{clientId, mode:request.mode},changed:false}
    if (action === 'googleverify') {
      check(identity.nonce === request.nonce && !request.subject, 403, 'Start a new Google sign-in.')
      const code = randomBytes(6).toString('hex').toUpperCase()
      Object.assign(request,{subject:identity.sub, code:hash(code)})
      return {value:{code},changed:true}
    }
    check(action === 'googlefinish' || action === 'googlelink', 404, 'Unknown sign-in action.')
    check(request.proof === hash(String(body.verifier)), 403, 'Start a new Google sign-in.')
    if (nativeFinish) {
      check(identity.nonce === request.nonce && !request.subject, 403, 'Start a new Google sign-in.')
      request.subject = identity.sub
    } else {
      check(request.subject && request.code === hash(String(body.code).trim().toUpperCase()),
        403, 'Check the confirmation code or start again.')
    }
    const linked = db.auth.find(a => a.googleSub === request.subject)
    let value
    if (request.mode === 'link') {
      check(action === 'googlelink', 403, 'Open your profile to link Google.')
      const {user,key} = getSession(db, token)
      check(key === request.owner, 403, 'Use the account that started this request.')
      const account = db.auth.find(a => a.id === user.id)
      check((!linked || linked === account) && (!account.googleSub || account.googleSub === request.subject),
        409, 'This Google account cannot be linked to this profile.')
      account.googleSub = request.subject
      value = {linked:true}
    } else {
      check(action === 'googlefinish', 403, 'Start again from sign-in.')
      if (request.mode === 'login') {
        check(linked, 403, 'First sign in with your username and link Google in Profile, or use your invitation.')
        value = issue(db, linked.id, device)
      } else {
        check(!linked, 409, 'This Google account already has a workspace. Use sign-in.')
        value = await signIn(db,'activate',{...body.enrollment, username:'g-'+randomBytes(10).toString('hex'),
          password:randomBytes(32).toString('hex')},secret,expires,device)
        db.auth.find(a => a.id === getSession(db,value.token).user.id).googleSub = request.subject
      }
    }
    db.googleRequests = db.googleRequests.filter(r => r !== request)
    return {value,changed:true}
  })
}

