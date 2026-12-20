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


test('native account linking and login preserve the patient, clinician and care history', async t=>{
  const db=createClient({url:'file::memory:'})
  t.after(()=>db.close())
  const android='android-test.apps.googleusercontent.com'
  const runtime=configure({CONNECT_MASTER:randomBytes(32).toString('hex'), CONNECT_INVITE_UNTIL:String(Date.now()+600000),
    GOOGLE_WEB_CLIENT_ID:audience,GOOGLE_ANDROID_CLIENT_ID:android},db)
  runtime.googleKeys=keys.publicKey
  const post=(action,body,token)=>execute(runtime,action,body,token,'local',true)
  const account=async role=>post('activate',{name:role+' Demo',username:role+'-demo',password:'a-fixture-password',
    code:invitation(runtime.secret,role)})
  const [patient,therapist]=[await account('patient'), await account('therapist')]
  await post('assign',{patient:1,exercise:'raise',reps:3,instructions:'Practice'},therapist.token)
  await post('record',{plan:1,reps:2,source:'manual',pain:0},patient.token)
  const credential=(role,nonce,azp=android)=>new SignJWT({nonce,azp}).setProtectedHeader({alg:'RS256'})
    .setAudience(audience).setSubject('native-'+role).setIssuer('https://accounts.google.com').setIssuedAt().setExpirationTime('2m').sign(keys.privateKey)
  for (const [role,session] of [['patient',patient],['therapist',therapist]]) {
    const before=await post('state',{},session.token)
    const start=await post('googlestart',{mode:'link'},session.token)
    await assert.rejects(post('googlelink',{...start,credential:await credential(role,start.nonce,'another-client')},session.token),{status:401})
    await assert.rejects(post('googlelink',{...start,credential:await credential(role,'another-nonce')},session.token),{status:403})
    const link={...start,credential:await credential(role,start.nonce)}
    assert.equal((await post('googlelink',link,session.token)).linked,true)
    await assert.rejects(post('googlelink',link,session.token),{status:400})
    const login=await post('googlestart',{mode:'login'})
    const fresh=await post('googlefinish',{...login,credential:await credential(role,login.nonce)})
    const after=await post('state',{},fresh.token)
    assert.equal(after.user.id,before.user.id)
    assert.equal(after.user.role,role)
    assert.equal(after.user.googleLinked,true)
    assert.deepEqual(after.plans,before.plans)
    assert.deepEqual(after.results,before.results)
  }
})

test('new Android Google accounts take their role from the invitation',async t=>{
  const db=createClient({url:'file::memory:'})
  t.after(()=>db.close())
  const android='registered-android.apps.googleusercontent.com'
  const runtime=configure({CONNECT_MASTER:randomBytes(32).toString('hex'), CONNECT_INVITE_UNTIL:String(Date.now()+600000),
    GOOGLE_WEB_CLIENT_ID:audience,GOOGLE_ANDROID_CLIENT_ID:android},db)
  runtime.googleKeys=keys.publicKey
  const post=(action,body,token)=>execute(runtime,action,body,token,'local',true)
  for (const role of ['patient','therapist']) {
    const start=await post('googlestart',{mode:'activate'})
    const credential=await new SignJWT({nonce:start.nonce,azp:android}).setProtectedHeader({alg:'RS256'})
      .setAudience(audience).setSubject('new-android-'+role).setIssuer('https://accounts.google.com')
      .setIssuedAt().setExpirationTime('2m').sign(keys.privateKey)
    const enrollment={name:'New '+role,code:invitation(runtime.secret,role),city:'Pune'}
    const signed=await post('googlefinish',{...start,credential,enrollment})
    const state=await post('state',{},signed.token)
    assert.equal(state.user.role,role)
    assert.equal(state.user.city,'Pune')
    assert.equal(state.user.googleLinked,true)
  }
})
