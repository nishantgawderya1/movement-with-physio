import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPair,SignJWT} from 'jose'
import {randomBytes} from 'node:crypto'
import {createClient} from '@libsql/client'
import {configure} from '../server/handler.mjs'
import {execute} from '../server/service.mjs'
import {invitation} from '../server/auth.mjs'

const audience = 'test.apps.googleusercontent.com'
const keys = await generateKeyPair('RS256')
for (const role of ['patient','therapist']) {
  test(role+' invitation grants the same role through Google and the handoff is single use',async t=>{
    const db = createClient({url:'file::memory:'})
    t.after(()=>db.close())
    const runtime = configure({CONNECT_MASTER:randomBytes(32).toString('hex'),CONNECT_INVITE_UNTIL:String(Date.now()+600000),
      GOOGLE_WEB_CLIENT_ID:audience}, db)
    runtime.googleKeys = keys.publicKey
    const post = (action,body,token)=>execute(runtime,action,body,token,'local')
    const start = await post('googlestart',{mode:'activate'})
    const verify = async (nonce,aud,subject)=>{
      const credential = await new SignJWT({nonce}).setProtectedHeader({alg:'RS256'})
        .setSubject(subject).setAudience(aud).setIssuer('https://accounts.google.com').setIssuedAt().setExpirationTime('2m').sign(keys.privateKey)
      return post('googleverify',{nonce:start.nonce,credential})
    }
    await assert.rejects(verify(start.nonce,'other-client','test'),{status:401})
    await assert.rejects(verify('different-nonce',audience,'test'),{status:403})
    const {code} = await verify(start.nonce,audience,'test')
    const finish = {...start,code,enrollment:{name:'Example Person',code:'bad-invite',role:'therapist'}}
    await assert.rejects(post('googlefinish',finish),{status:403})
    finish.enrollment.code = invitation(runtime.secret,role)
    await assert.rejects(post('googlefinish',{...finish,verifier:'wrong'}),{status:403})
    const session = await post('googlefinish',finish)
    assert.equal(session.role,role)
    assert.equal((await post('state',{},session.token)).user.googleLinked,true)
    await assert.rejects(post('googlefinish',finish),{status:400})
    const otherRole = role === 'patient' ? 'therapist' : 'patient'
    const other = await post('activate',{name:'Other Person',code:invitation(runtime.secret,otherRole),
      username:'other-user',password:'long-test-password'})
    const link = await post('googlestart',{mode:'link'},other.token)
    const credential = await new SignJWT({nonce:link.nonce}).setProtectedHeader({alg:'RS256'})
      .setSubject('test').setAudience(audience).setIssuer('https://accounts.google.com').setIssuedAt().setExpirationTime('2m').sign(keys.privateKey)
    const proof = await post('googleverify',{...link,credential})
    await assert.rejects(post('googlelink',{...link,...proof},session.token),{status:403})
    await assert.rejects(post('googlelink',{...link,...proof},other.token),{status:409})
    assert.equal((await post('state',{},other.token)).user.googleLinked,false)
  })
}

