// Buys tickets in a real browser. Needs the site running with seeded data and RATE_LIMITS=off.
// Run with: npm run e2e, or npm run e2e -- buy to run only scenarios whose name contains "buy".
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const SITE = process.env.SITE_URL ?? 'http://localhost:5173'
const INBOX = process.env.MAILPIT_URL ?? 'http://localhost:8025'
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH ?? '/usr/bin/brave' })
const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA')
const newEmail = () => `e2e-${crypto.randomUUID()}@example.com`
const PASSWORD = 'correct horse'

// Every scenario gets its own showing, so they can run side by side.
const listings = (await (await fetch(`${SITE}/api/v1/showtimes?date=${tomorrow}`)).json()).filter((s) => s.seatsLeft > 30)
let used = Math.floor(Math.random() * 5)
const nextShowing = () => `/showtimes/${listings[(used += 1) % listings.length].id}`

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce', ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.problems = []
  page.on('pageerror', (error) => page.problems.push(error.message))
  return page
}
const button = (page, name) => page.getByRole('button', { name })
const heading = (page, name) => page.getByRole('heading', { name })
const free = (page) => page.locator('.seat-plan .seat[data-state=free]')

const loggedIn = (page) => page.getByRole('link', { name: 'Account', exact: true }).waitFor()

async function register(page, email = newEmail()) {
  await page.goto(`${SITE}/register`)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel(/Password/).fill(PASSWORD)
  await button(page, 'Create account').click()
  await loggedIn(page)
  return email
}
/** Chooses `count` seats from the front, however the free ones are spread. */
async function pick(page, count) {
  await page.locator('.party').getByRole('button', { name: String(count), exact: true }).click()
  while ((await page.locator('.chips li').count()) < count) {
    const before = await page.locator('.chips li').count()
    await free(page).first().click()
    await page.waitForFunction((n) => document.querySelectorAll('.chips li').length > n, before)
  }
}
async function holdSeats(page, count, showing = nextShowing()) {
  await page.goto(SITE + showing)
  await pick(page, count)
  await button(page, /^Continue with/).click()
  await button(page, /^Pay/).waitFor()
}

const scenarios = {
  async 'buy as a new visitor, from the home page to the email'() {
    const page = await open()
    const email = newEmail()
    await page.goto(SITE)
    await page.locator('.rail button').nth(2).click()
    await page.locator('.timetable .dates button').nth(1).click()
    await page.locator('.programme:not([data-stale]) a.time').first().click()
    await button(page, 'Find the best seats').click()
    await button(page, /^Continue with 2 seats/).click()
    await button(page, 'Create an account').click()
    await page.getByLabel('Email').fill(email)
    await page.getByLabel(/Password/).fill(PASSWORD)
    await button(page, 'Create account').click()
    await button(page, /^Pay/).waitFor()
    await page.reload()
    await button(page, /^Pay/).waitFor() // the hold and the login survive a reload
    assert.equal(await page.locator('.seat-plan .seat[data-state=mine]').count(), 2)
    await button(page, /^Pay/).dblclick()
    await heading(page, 'Enjoy the film').waitFor()
    await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/ticket.png` })
    await page.getByRole('link', { name: 'My tickets' }).click()
    await heading(page, /^Tomorrow at/).waitFor()
    assert.equal(await page.locator('.ticket').count(), 1)
    await page.locator('.ticket').click() // anywhere on the ticket opens it
    await heading(page, 'Enjoy the film').waitFor()
    for (let i = 0; ; i++) {
      const { messages } = await (await fetch(`${INBOX}/api/v1/search?query=to:${email}`)).json()
      if (messages.length === 1) break
      assert.ok(i < 20, 'the confirmation email arrives')
      await page.waitForTimeout(250)
    }
    return page
  },

  async 'decline a payment, then pay, then cancel for a refund'() {
    const page = await open()
    await register(page)
    await holdSeats(page, 1)
    await page.getByLabel('Decline the payment').check()
    await button(page, /^Pay/).click()
    await heading(page, 'The payment did not go through').waitFor()
    await page.getByLabel('Approve the payment').check()
    await button(page, /^Pay/).click()
    await heading(page, 'Enjoy the film').waitFor()
    await button(page, 'Cancel booking').click()
    await button(page, 'Cancel booking').click()
    await heading(page, 'Booking cancelled').waitFor()
    await page.getByText(/^We refunded/).waitFor()
    return page
  },

  async 'two people see each other take seats without reloading'() {
    const [a, b] = await Promise.all([open(), open()])
    await Promise.all([register(a), register(b)])
    const showing = nextShowing()
    await b.goto(SITE + showing)
    await a.goto(SITE + showing)
    await Promise.all([pick(a, 1), pick(b, 1)]) // the same first free seat
    const seat = await a.locator('.seat-plan .seat[data-state=mine]').getAttribute('id')
    await b.waitForTimeout(500)
    await button(a, /^Continue with/).click()
    await b.locator(`#${seat}[data-state=held]`).waitFor({ timeout: 2_000 })
    await b.getByText('Someone else just took').waitFor()
    await button(a, 'Change seats').click()
    await b.locator(`#${seat}[data-state=mine]`).waitFor({ timeout: 2_000 })
    a.problems.push(...b.problems)
    return a
  },

  async 'seats taken while logging in'() {
    const [guest, rival] = await Promise.all([open(), open()])
    await register(rival)
    const showing = nextShowing()
    await guest.goto(SITE + showing)
    await rival.goto(SITE + showing)
    const seat = `#${await free(guest).nth(20).getAttribute('id')}`
    for (const page of [guest, rival]) await page.locator('.party').getByRole('button', { name: '1', exact: true }).click()
    await guest.locator(seat).click()
    await button(guest, /^Continue with/).click()
    await button(guest, 'Create an account').click()
    await rival.locator(seat).click()
    await button(rival, /^Continue with/).click()
    await button(rival, /^Pay/).waitFor()
    await guest.getByLabel('Email').fill(newEmail())
    await guest.getByLabel(/Password/).fill(PASSWORD)
    await button(guest, 'Create account').click()
    await guest.getByRole('dialog').waitFor({ state: 'detached' })
    assert.match((await guest.getByRole('alert').allTextContents()).join(), /^Someone else just took \w+\.$/)
    return guest
  },

  async 'the hold runs out'() {
    const page = await open()
    await page.clock.install()
    await register(page)
    await holdSeats(page, 2)
    await page.clock.fastForward('05:01')
    await page.getByText('Your hold ran out').waitFor()
    assert.equal(await button(page, /^Pay/).count(), 0)
    return page
  },

  async 'choose for a group, change it, and use the keyboard'() {
    const page = await open()
    const chosen = () => page.locator('.chips strong').allTextContents()
    await page.goto(SITE + nextShowing())
    await page.locator('.party').getByRole('button', { name: '3', exact: true }).click()
    await button(page, 'Find the best seats').click()
    await button(page, 'Continue with 3 seats').waitFor()
    const [first, second, third] = (await chosen()).map((label) => [label[0], Number(label.slice(1))])
    assert.deepEqual([second, third], [[first[0], first[1] + 1], [first[0], first[1] + 2]], 'three in a row')
    await button(page, `Remove ${first.join('')}`).click()
    await page.getByText('Choose 1 more seat').waitFor()
    await pick(page, 6)
    await free(page).first().click() // a full group moves instead of growing
    assert.ok((await chosen()).length <= 6)
    await page.locator('.seat-plan .seat[tabindex="0"]').focus()
    const before = await page.evaluate(() => document.activeElement.id)
    await page.keyboard.press('ArrowDown')
    assert.notEqual(await page.evaluate(() => document.activeElement.id), before)
    assert.equal(await page.locator('.seat-plan .seat[tabindex="0"]').count(), 1)
    return page
  },

  async 'reset a forgotten password'() {
    const page = await open()
    const email = await register(page)
    await page.getByRole('link', { name: 'Account', exact: true }).click()
    await button(page, 'Log out').click()
    await page.getByRole('link', { name: 'Log in' }).click()
    await page.getByRole('link', { name: 'Forgot password' }).click()
    await heading(page, 'Reset password').waitFor()
    await page.getByLabel('Email').fill(email)
    await button(page, 'Email me a link').click()
    await page.getByText('is on its way').waitFor()
    let link
    for (let i = 0; i < 20 && !link; i++) {
      await page.waitForTimeout(250)
      const { messages } = await (await fetch(`${INBOX}/api/v1/search?query=to:${email}`)).json()
      if (messages[0]) link = (await (await fetch(`${INBOX}/api/v1/message/${messages[0].ID}`)).json()).Text.match(/http\S+/)[0]
    }
    await page.goto(SITE + new URL(link).pathname + new URL(link).hash)
    const password = page.getByLabel(/New password/)
    await password.fill('another password')
    await button(page, 'Show password').click()
    assert.equal(await password.getAttribute('type'), 'text')
    await button(page, 'Hide password').click()
    assert.equal(await password.getAttribute('type'), 'password')
    await button(page, 'Save password').click()
    await page.getByText('Your password is changed').waitFor()
    return page
  },

  async 'on a phone, the first tap zooms and the second chooses'() {
    const page = await open({ viewport: { width: 375, height: 740 }, hasTouch: true })
    const big = listings.reduce((a, b) => (b.seatsTotal > a.seatsTotal ? b : a))
    await page.goto(`${SITE}/showtimes/${big.id}`)
    await page.getByText('Tap an area to zoom in').waitFor()
    const plan = await page.locator('.seat-plan').boundingBox()
    await page.touchscreen.tap(plan.x + plan.width * 0.7, plan.y + plan.height * 0.4)
    await button(page, 'Show the whole room').waitFor()
    assert.equal(await page.locator('.chips li').count(), 0)
    await button(page, 'Find the best seats').tap()
    await page.waitForTimeout(300)
    const seat = await page.locator('.seat[data-state=mine]').first().boundingBox()
    const panel = await page.locator('.basket').boundingBox()
    assert.ok(seat.width >= 24, 'seats are big enough to tap')
    assert.ok(seat.x >= 0 && seat.x + seat.width <= 375 && seat.y + seat.height <= panel.y, 'the chosen seats are in sight')
    return page
  },

  async 'keep a ticket: download, share, calendar and print'() {
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await page.addInitScript(() => {
      navigator.canShare = () => true
      navigator.share = async ({ files }) => { window.shared = [files[0].name, files[0].type, files[0].size] }
    })
    await register(page)
    await page.goto(SITE + nextShowing())
    await button(page, 'Find the best seats').click()
    await button(page, /^Continue with/).click()
    await button(page, /^Pay/).click()
    await heading(page, 'Enjoy the film').waitFor()
    const code = await page.locator('.ticket-stub strong').textContent()
    const qr = await page.locator('.ticket-stub img').boundingBox()
    const tabs = await page.locator('.site-nav').boundingBox()
    assert.ok(qr.y + qr.height < tabs.y, 'the code can be scanned without scrolling')

    const save = async (name) => {
      const [download] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
      const path = `${process.env.SHOTS ?? '/tmp'}/${name === 'Download ticket' ? 'download.png' : 'download.ics'}`
      await download.saveAs(path)
      return [download.suggestedFilename(), await readFile(path)]
    }
    const [name, picture] = await save('Download ticket')
    assert.match(name, new RegExp(`^ticketreel-[a-z-]+-${code}\\.png$`))
    assert.equal(picture.toString('latin1', 1, 4), 'PNG')
    assert.equal(picture.readUInt32BE(16), 1080)
    const [, event] = await save('Add to calendar')
    assert.match(event.toString(), /BEGIN:VEVENT[^]*DTSTART:\d{8}T\d{6}Z[^]*END:VCALENDAR/)
    await button(page, 'Share').click()
    await page.waitForFunction(() => window.shared)
    const [sharedName, type, size] = await page.evaluate(() => window.shared)
    assert.deepEqual([sharedName, type], [name, 'image/png'])
    assert.ok(size > 10_000)

    await page.emulateMedia({ media: 'print' })
    assert.ok(await page.locator('.ticket').isVisible())
    assert.equal(await page.locator('.site-nav, .site-footer, .ticket-actions, h1').filter({ visible: true }).count(), 0)
    return page
  },

  async 'swipe to a film, choose a day, and find both again after going back'() {
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await page.goto(SITE)
    await page.locator('.rail button').nth(2).waitFor()
    await page.locator('.rail').evaluate((rail) => rail.scrollTo({ left: rail.children[2].offsetLeft }))
    await page.locator('.rail button:nth-child(3)[aria-pressed=true]').waitFor()
    const title = await page.locator('.hero h1').textContent()
    await page.locator('.dates button').nth(2).tap()
    await page.locator('.programme:not([data-stale]) a.time').first().tap()
    await page.locator('.seat-plan').waitFor()
    await page.goBack()
    await page.locator('.dates button:nth-child(3)[aria-pressed=true]').waitFor()
    assert.equal(await page.locator('.hero h1').textContent(), title)
    const middle = await page.locator('.rail button').nth(2).evaluate((item) => { const box = item.getBoundingClientRect(); return box.x + box.width / 2 })
    assert.ok(Math.abs(middle - 195) < 4, 'the film is in the middle again')
    // From the seats, the arrow leads to the other times of that film on the same day.
    await page.goForward()
    await page.getByRole('link', { name: 'Back to all times' }).tap()
    await page.locator('.film .dates button:nth-child(3)[aria-pressed=true]').waitFor()
    await page.context().setOffline(true)
    await page.getByText('You are offline').waitFor()
    return page
  },

  async 'every page fits a phone, with controls big enough to tap'() {
    const page = await open({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })
    const check = async (path) => {
      await page.goto(SITE + path)
      await page.waitForTimeout(700)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), `${path} is too wide`)
      const small = await page.evaluate(() => [...document.querySelectorAll('a, button, input:not([type=radio]), select')]
        // Seats have their own zoom. Film titles sit next to a poster that leads to the same page.
        .filter((item) => item.checkVisibility() && !item.closest('.seat-plan, .skip, .programme h3') && item.getBoundingClientRect().height < 44)
        .map((item) => item.outerHTML.slice(0, 120)))
      assert.deepEqual(small, [], path)
    }
    for (const path of ['/login', '/register', '/forgot-password']) await check(path)
    await register(page)
    for (const path of ['/', '/films/the-tin-tiger', '/films/glasshouse', nextShowing(), '/bookings', '/account', '/nowhere']) await check(path)
    return page
  },
}

const chosen = Object.entries(scenarios).filter(([name]) => name.includes(process.argv[2] ?? ''))
const results = await Promise.all(chosen.map(async ([name, run]) => {
  try {
    const page = await run()
    assert.deepEqual(page.problems, [])
    return [true, name]
  } catch (error) {
    const screens = browser.contexts().flatMap((context) => context.pages())
    const alerts = await Promise.all(screens.map((page) => page.getByRole('alert').allTextContents()))
    return [false, `${name}\n     ${error.message.slice(0, 600)}\n     On all screens: ${alerts.flat().join(' / ') || 'no alerts'}`]
  }
}))
for (const [ok, text] of results) console.log(ok ? 'pass' : 'FAIL', text)
await browser.close()
process.exit(results.every(([ok]) => ok) ? 0 : 1)
