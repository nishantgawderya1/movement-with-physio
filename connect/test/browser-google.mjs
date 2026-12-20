import assert from 'node:assert/strict'
import {generateKeyPair, SignJWT} from 'jose'
import {navigate} from './browser-care.mjs'

export const clientId = 'local-browser-test.apps.googleusercontent.com'
const keys = await generateKeyPair('RS256')
export const googleKeys = keys.publicKey

export async function checkGoogle(page, role) {
  const context = page.context()
  await context.exposeBinding('fixtureCredential',async ({page:popup},nonce)=>{
    assert.equal(new URL(popup.url()).pathname,'/google.html')
    return new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://accounts.google.com')
      .setAudience(clientId).setSubject('fixture-'+role).setIssuedAt().setExpirationTime('3m').sign(keys.privateKey)
  })
  await context.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript', body:`let config;window.google={accounts:{id:{initialize(options){config=options},renderButton(box){
      const b=document.createElement('button');b.textContent='Use fixture account';box.append(b);
      b.onclick=async()=>config.callback({credential:await fixtureCredential(config.nonce)})
    }}}}`
  }))
  async function complete(start,finish) {
    await page.getByRole('button',{name:start,exact:true}).click()
    const opened = context.waitForEvent('page')
    await page.getByRole('link',{name:'Choose a Google account'}).click()
    const popup = await opened
    await popup.getByRole('button',{name:'Use fixture account'}).click()
    await popup.waitForFunction(()=>document.querySelector('#confirmation')?.textContent.length===12)
    const code = await popup.locator('#confirmation').innerText()
    await popup.close()
    await page.getByLabel('Confirmation code').fill(code)
    await page.getByRole('button',{name:finish,exact:true}).click()
  }
  const state = ()=>page.evaluate(async()=> (await fetch('/api/state',{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionStorage.getItem('ticket')},body:'{}'})).json())
  const before = await state()
  await navigate(page,'Profile')
  await complete('Link Google account','Confirm link')
  await page.getByText('Google account linked',{exact:true}).waitFor()
  await navigate(page,'Sign out')
  await complete('Continue with Google','Finish sign-in')
  await page.getByRole('navigation').first().waitFor()
  const after = await state()
  assert.equal(after.user.id,before.user.id)
  assert.equal(after.user.role,role)
  assert.equal(after.user.googleLinked,true)
  for (const k of ['plans','results','bookings','contacts']) assert.deepEqual(after[k],before[k])
  console.log('PASS Google link and sign-in retained '+role+' identity and care records (signed fixture)')
}

