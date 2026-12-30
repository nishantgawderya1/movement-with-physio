import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleCare } from '../server/care.mjs'

const { chromium } = createRequire(new URL('../../studio/package.json', import.meta.url))('playwright')
const site = process.argv[2] || fileURLToPath(new URL('../dist/public/', import.meta.url))
const screenshots = process.argv[3]
const origin = 'http://127.0.0.1:4188'
const types = {
  '.avif': 'image/avif',
  '.css': 'text/css',
  '.html': 'text/html',
  '.jpg': 'image/jpeg',
  '.js': 'application/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function pageWith(options = {}, actor, contacts = []) {
  const context = await browser.newContext(options)
  const requests = []
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    assert.equal(url.origin, origin, 'The local test must not contact an external service.')
    requests.push(url.pathname)
    if (actor && ['/api/state','/api/intakeview'].includes(url.pathname)) {
      const records = { users: [actor, ...contacts], auth: [], bookings: [], plans: [], messages: [], results: [], rooms: {} }
      return route.fulfill({ json: handleCare(records, actor, url.pathname.slice(5), route.request().postDataJSON() || {}) })
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { enabled: false } })
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    assert.match(file, /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.[a-z0-9]+$/i)
    try {
      return await route.fulfill({ body: await readFile(join(site, file)), contentType: types[extname(file)] })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      errors.push('Missing asset: ' + file)
      return route.fulfill({ status: 404, body: 'Not found' })
    }
  })
  if (actor) await page.addInitScript(() => sessionStorage.setItem('ticket', 'memory-only-route-test'))
  return { context, page, requests }
}

async function checkWidth(page) {
  const { actual, viewport } = await page.evaluate(() => ({
    actual: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }))
  assert(actual <= viewport, 'Page width ' + actual + 'px exceeds the ' + viewport + 'px viewport')
}

async function checkLayout(page) {
  await checkWidth(page)
  assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1)
  const illustration = page.locator('.hero-picture img')
  await illustration.waitFor({ state: 'visible' })
  await illustration.evaluate(img => img.decode())
  assert(await illustration.evaluate(img => img.naturalWidth > 0))
}

async function checkSiteNavigation(page) {
  const header = page.getByRole('banner')
  const footer = page.getByRole('contentinfo')
  for (const hash of ['#about', '#care', '#clinicians', '#questions']) {
    const destination = page.locator(hash)
    assert.equal(await destination.count(), 1, 'Expected a unique destination for ' + hash)
    assert(await destination.getByRole('heading').first().isVisible())
    for (const landmark of [header, footer]) {
      const link = landmark.locator('a[href="' + hash + '"]')
      assert(await link.isVisible(), hash + ' should be available from the header and footer')
    }
  }
  for (const path of ['/practice-overview.html', '/home-practice.html', '/?signin=1', '/?activate=1']) {
    assert(await footer.locator('a[href="' + path + '"]').first().isVisible(), 'Footer is missing ' + path)
  }
  assert.deepEqual(await page.locator('a').evaluateAll(links => links.flatMap(link => {
    const href = link.getAttribute('href')
    if (!href || href === '#') return [link.textContent.trim()]
    const url = new URL(href, location.href)
    if (url.origin === location.origin && url.pathname === location.pathname && url.hash
        && !document.getElementById(decodeURIComponent(url.hash.slice(1)))) return [href]
    return []
  })), [], 'Every in-page link should lead to a real destination')
}

async function checkQuestions(page) {
  const link = page.getByRole('banner').locator('a[href="#questions"]')
  await link.focus()
  await page.keyboard.press('Enter')
  assert.equal(new URL(page.url()).hash, '#questions')
  const item = page.locator('#questions details').first()
  const summary = item.locator('summary')
  await summary.focus()
  const wasOpen = await item.evaluate(details => details.open)
  await page.keyboard.press('Space')
  assert.equal(await item.evaluate(details => details.open), !wasOpen)
  await page.keyboard.press('Enter')
  assert.equal(await item.evaluate(details => details.open), wasOpen)
}

// Verify the rendered wordmark against the token that also drives primary actions.
async function checkBrandInk(wordmark, token) {
  const capture = await wordmark.screenshot()
  const matches = await wordmark.evaluate(async (element, { ink, png }) => {
    const rendered = new Image()
    rendered.src = 'data:image/png;base64,' + png
    await rendered.decode()
    const canvas = document.createElement('canvas')
    canvas.width = rendered.width
    canvas.height = rendered.height
    const brush = canvas.getContext('2d')
    brush.fillStyle = getComputedStyle(element).getPropertyValue(ink).trim()
    brush.fillRect(0, 0, 1, 1)
    const [r, g, b] = brush.getImageData(0, 0, 1, 1).data
    brush.drawImage(rendered, 0, 0)
    const pixels = brush.getImageData(0, 0, canvas.width, canvas.height).data
    let inkPixels = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === r && pixels[i + 1] === g && pixels[i + 2] === b) inkPixels++
    }
    return inkPixels > canvas.width * canvas.height * 0.1
  }, { ink: token, png: capture.toString('base64') })
  assert(matches, 'Wordmark must render using ' + token)
}

function checkPrivateAssets(requests) {
  const publicArt = requests.filter(file => /^\/(movement-study|clinic-study|home-steps|clinic-visit|therapy)(-small)?\.(webp|png)$/.test(file))
  assert.deepEqual(publicArt, [], 'Private entry points must not request public art assets')
}

try {
  if (screenshots) await mkdir(screenshots, { recursive: true })
  for (const width of [1440, 768, 393, 320]) {
    const { page, context, requests } = await pageWith({ viewport: { width, height: width > 768 ? 900 : 844 } })
    await page.goto(origin)
    await page.evaluate(() => document.fonts.ready)
    await checkLayout(page)
    assert(await page.locator('.hero-picture img').evaluate((img, small) =>
      new URL(img.currentSrc).pathname === (small ? '/movement-study-small.webp' : '/movement-study.webp'), width <= 640))
    await checkSiteNavigation(page)
    if (width === 1440) {
      await checkBrandInk(page.locator('.mast .brand img').last(), '--rv-brand-deep')
      await checkBrandInk(page.locator('.foot .brand img').last(), '--rv-brand-mint')
      await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}))
    }
    assert(await page.getByRole('heading', { name: 'Physio for everyday life.', level: 1 }).isVisible())
    const inviteContrast = await page.locator('.hero .rv-action').evaluate(button => {
      function luminance(cssColor) {
        const channels = cssColor.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) / 255)
          .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
        return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2]
      }
      const styles = getComputedStyle(button)
      const pair = [luminance(styles.color), luminance(styles.backgroundColor)].sort((a,b) => b-a)
      return (pair[0] + .05) / (pair[1] + .05)
    })
    assert(inviteContrast >= 4.5, 'The primary patient invitation needs legible text')
    const hero = page.locator('main')
    for (const name of ['Use my invitation', 'For physiotherapists']) {
      const link = hero.getByRole('link', { name, exact: true }).first()
      const rect = await link.boundingBox()
      assert(rect && rect.y >= 0 && rect.y + rect.height <= page.viewportSize().height,
        name + ' must be reachable in the first screen at ' + width + 'px')
    }
    assert.equal(requests.some(file => file.startsWith('/api/') || ['/app.js', '/app.css'].includes(file)), false)
    assert.equal(await page.locator('canvas').count(), 0)

    if (screenshots) {
      await page.screenshot({ path: resolve(screenshots, 'revive-home-' + width + '.png') })
      if ([393, 1440].includes(width)) {
        for (const image of await page.locator('main img').all()) {
          await image.scrollIntoViewIfNeeded()
          await image.evaluate(element => element.decode())
        }
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({ path: resolve(screenshots, 'revive-home-full-' + width + '.png'), fullPage: true })
      }
    }

    if (width === 320) {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      assert.equal(await page.locator('.plate-field use').evaluate(trace => getComputedStyle(trace).animationName), 'none')
      for (const size of ['150%', '200%']) {
        await page.evaluate(size => document.documentElement.style.fontSize = size, size)
        await checkWidth(page)
        await checkSiteNavigation(page)
      }
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto')
    }

    await page.keyboard.press('Tab')
    assert.match(await page.locator(':focus').innerText(), /skip/i)
    await page.keyboard.press('Enter')
    assert(await page.locator('main').evaluate(main => main.contains(document.activeElement)))

    if (width === 393) {
      await hero.getByRole('link', {name: 'For physiotherapists', exact: true}).first().click()
      assert.equal(new URL(page.url()).hash, '#clinicians')
      const clinician = page.locator('#clinicians')
      await clinician.getByRole('link', {name: 'Use a clinician invitation', exact: true}).click()
      await page.getByRole('button', {name: 'Activate invitation', exact: true}).waitFor()
      await page.goBack()
      await clinician.getByRole('link', {name: 'Read the practice overview', exact: true}).click()
      assert.equal(new URL(page.url()).pathname, '/practice-overview.html')
      assert(await page.getByRole('heading', {level: 1}).isVisible())
      await page.setViewportSize({width: 320, height: 844})
      await page.evaluate(() => document.documentElement.style.fontSize = '200%')
      await checkWidth(page)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = ''
        window.print = () => document.body.dataset.printRequested = 'true'
      })
      await page.getByRole('button', {name: 'Print or save as PDF'}).click()
      assert.equal(await page.locator('body').getAttribute('data-print-requested'), 'true')
      await page.emulateMedia({media: 'print'})
      assert(await page.getByRole('heading', {level: 1}).isVisible())
      assert.equal(await page.getByRole('button', {name: 'Print or save as PDF'}).isVisible(), false)
      await page.emulateMedia({media: 'screen'})
      await page.setViewportSize({width, height: 844})
      await page.goBack()
      await hero.getByRole('link', {name: 'Use my invitation', exact: true}).first().click()
      await page.getByRole('button', {name: 'Activate invitation', exact: true}).waitFor()
      await page.goBack()
    }
    const signIn = page.getByRole('link', {name: 'Sign in', exact: true}).first()
    await signIn.click()
    await page.getByRole('button', {name: 'Sign in', exact: true}).waitFor()
    assert.equal(await page.locator('#welcome').count(), 0)
    await context.close()
  }

  const noJs = await pageWith({ javaScriptEnabled: false, viewport: { width: 393, height: 844 } })
  await noJs.page.goto(origin)
  await checkLayout(noJs.page)
  await checkSiteNavigation(noJs.page)
  await checkQuestions(noJs.page)
  assert(await noJs.page.getByRole('heading', {name: /from your first visit to home practice/i}).isVisible())
  assert(await noJs.page.locator('a[href*="activate=1"]').first().isVisible())
  await noJs.page.locator('#care a[href="/home-practice.html"]').click()
  assert.equal(new URL(noJs.page.url()).pathname, '/home-practice.html')
  assert(await noJs.page.getByRole('heading', {level: 1}).isVisible())
  await noJs.page.setViewportSize({width: 320, height: 844})
  await noJs.page.evaluate(() => document.documentElement.style.fontSize = '200%')
  await checkWidth(noJs.page)
  await noJs.page.locator('a[href="/#care"]').first().click()
  assert.equal(new URL(noJs.page.url()).hash, '#care')
  await noJs.context.close()

  for (const fromLanding of [false, true]) {
    const { page, context, requests } = await pageWith()
    if (fromLanding) await page.goto(origin)
    await page.goto(origin + '/#code=ABCDEFGHIJKLMNOP')
    await page.getByRole('button', { name: 'Activate invitation', exact: true }).waitFor()
    assert.equal(await page.locator('[name=code]').inputValue(), 'ABCDEFGHIJKLMNOP')
    if (!fromLanding) checkPrivateAssets(requests)
    await context.close()
  }

  for (const role of ['patient', 'therapist']) {
    const { page, context, requests } = await pageWith({
      viewport: {width:393, height:852}, isMobile:true, hasTouch:true, userAgent:'Android MovementConnect/1.6 ReviveNativePrint',
    }, { id: 1, role, name: 'Access test', appearance: role === 'therapist' ? 'charcoal' : 'warm' }, role === 'therapist' ? [
      { id: 2, role: 'patient', therapistId: 1, name: 'Layout patient' },
    ] : [])
    await page.goto(origin)
    await page.waitForSelector('main.workspace')
    await checkBrandInk(page.locator('.workspace-mast .revive-wordmark'), '--rv-accent')
    assert(requests.includes('/api/state'))
    assert.equal(await page.locator('#welcome').count(), 0)
    const home = role === 'patient' ? 'Your care today' : 'Practice desk'
    await page.getByRole('heading', {name:home, level:1}).waitFor()
    await page.setViewportSize({width:320,height:700})
    await page.evaluate(() => document.documentElement.style.fontSize = '200%')
    await checkWidth(page)
    const nav = page.getByRole('navigation', {name:'Workspace navigation'})
    if (role === 'therapist') {
      await nav.getByRole('button', {name:'Patients',exact:true}).tap()
      await page.getByRole('heading', {name:/Layout patient/}).waitFor()
      // Mobile browsers can silently widen the layout viewport when a tab overflows.
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= 320), 'Patient records must fit the physical viewport at 200% text.')
      await nav.getByRole('button', {name:'Visits',exact:true}).tap()
      await page.getByRole('heading', {name:'Appointments',level:1}).waitFor()
      const homeTab = nav.getByRole('button', {name:'Home',exact:true})
      await homeTab.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('heading', {name:home,level:1}).waitFor()
    }
    await page.evaluate(() => document.documentElement.style.fontSize = '')
    for (const label of [role === 'patient' ? 'Exercises' : 'Patients', 'Visits','Messages','Profile','Home']) {
      await nav.getByRole('button', {name:label,exact:true}).click()
      await nav.getByRole('button', {name:label,exact:true,current:'page'}).waitFor()
      const photos = await page.locator('main.workspace img').evaluateAll(images => images
        .map(image => image.getAttribute('src'))
        .filter(src => !/\/(?:revive-(?:mark|wordmark)\.svg|google-g\.png)$/.test(src)))
      assert.deepEqual(photos, [], role + ' ' + label + ' should be photo-free')
    }
    await page.getByRole('heading', {name:home, level:1}).waitFor()
    checkPrivateAssets(requests)
    await context.close()
  }

  const android = await pageWith({ userAgent: 'Android MovementConnect/1.6 ReviveNativePrint' })
  await android.page.goto(origin)
  await android.page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await android.page.locator('#welcome').count(), 0)
  checkPrivateAssets(android.requests)
  await android.context.close()

  const printable = await pageWith()
  await printable.page.goto(origin + '/?printVisit=1')
  await printable.page.getByRole('link', { name: 'Return to Revive' }).waitFor()
  assert.equal(new URL(printable.page.url()).pathname, '/')
  assert.equal(await printable.page.locator('#welcome').count(), 0)
  checkPrivateAssets(printable.requests)
  await printable.context.close()
  assert.deepEqual(errors, [])
  console.log('PASS homepage across four widths, enlarged text, responsive header and footer destinations, keyboard FAQ, responsive original artwork, keyboard entry, reduced motion, no-JS content, both audience paths, practice handout, invite links, signed sessions, Android and print routes')
} finally {
  await browser.close()
}
