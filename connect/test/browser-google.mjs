import assert from 'node:assert/strict'
import {generateKeyPair, SignJWT} from 'jose'
import {navigate} from './browser-care.mjs'

export const clientId = 'local-browser-test.apps.googleusercontent.com'
const keys = await generateKeyPair('RS256')
export const googleKeys = keys.publicKey

export async function installGoogleFixture(context, role) {
  await context.exposeBinding('fixtureCredential',async ({frame},nonce)=>{
    assert.equal(new URL(frame.url()).pathname,'/google-button.html')
    return new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://accounts.google.com')
      .setAudience(clientId).setSubject('fixture-'+role).setIssuedAt().setExpirationTime('3m').sign(keys.privateKey)
  })
  await context.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript', body:`let config;window.google={accounts:{id:{initialize(options){config=options},renderButton(box){
      const b=document.createElement('button');b.textContent='Use fixture account';box.append(b);
      b.onclick=async()=>config.callback({credential:await fixtureCredential(config.nonce)})
    }}}}`
  }))
}

export async function checkGoogle(page, role) {
  const complete = title => page.frameLocator('iframe[title="'+title+'"]').getByRole('button',{name:'Use fixture account'}).click()
  const state = ()=>page.evaluate(async()=> (await fetch('/api/state',{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionStorage.getItem('ticket')},body:'{}'})).json())
  const before = await state()
  await navigate(page,'Profile')
  await complete('Link with Google')
  await page.getByText('Google account linked',{exact:true}).waitFor()
  await navigate(page,'Sign out')
  await complete('Continue with Google')
  await page.getByRole('navigation').first().waitFor()
  const after = await state()
  assert.equal(after.user.id,before.user.id)
  assert.equal(after.user.role,role)
  assert.equal(after.user.googleLinked,true)
  for (const k of ['plans','results','bookings','contacts']) assert.deepEqual(after[k],before[k])
  console.log('PASS Google link and sign-in retained '+role+' identity and care records (signed fixture)')
}

