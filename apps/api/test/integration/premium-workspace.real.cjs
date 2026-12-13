// Run with the same isolated target and browser prerequisites as the Phase 7 suites.
// Set PREMIUM_SCREENSHOTS=1 to save desktop and mobile evidence.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { mkdir, writeFile } = require('node:fs/promises')
const path = require('node:path')
const nodeTest = require('node:test')
const { openBrowser } = require('./chrome.cjs')
const { check, openIntegrationDatabase, readProfile, request, verifiedWrite } = require('./target.cjs')

const widths = [[1440, 1040, 'desktop'], [768, 1024, 'tablet'], [390, 1180, 'mobile']]
const screens = path.resolve(__dirname, '../../../../docs/screenshots')
const prefix = 'INT-PREMIUM-' + randomBytes(5).toString('hex')
const demo = [
  ['After Hours Jazz', 'Music', 'The Blue Room', 24.5, 60],
  ['Into the Light', 'Theatre', 'Orchard Playhouse', 38, 120],
  ['The Design Assembly', 'Workshop', 'Studio Commons', 19.95, 34],
]

async function submitLogin(browser, profile, role) {
  const credentials = {
    email: profile['INTEGRATION_' + role + '_EMAIL'],
    password: profile['INTEGRATION_' + role + '_PASSWORD'],
  }
  await browser.evaluate(`(() => {
    const form = document.querySelector('main form')
    for (const [key, value] of Object.entries(${JSON.stringify(credentials)})) form.elements.namedItem(key).value = value
    form.requestSubmit()
  })()`)
}

async function login(browser, profile, role, destination) {
  await browser.open(role === 'ADMIN' ? '/admin/login' : '/login', role === 'ADMIN' ? 'Admin Login' : 'Customer Login')
  await submitLogin(browser, profile, role)
  await browser.until(() => browser.evaluate('location.pathname === ' + JSON.stringify(destination)), 'Login did not reach ' + destination)
  const response = browser.network.findLast(({ url, verb }) => new URL(url).pathname === '/api/auth/login' && verb === 'POST')
  check(response?.status === 200, 'Expected successful synthetic browser login')
  const { accessToken, role: actualRole } = await browser.body(response)
  check(actualRole === role && typeof accessToken === 'string', 'Unexpected synthetic login identity')
  return accessToken
}

async function navigate(browser, path, destination = path) {
  await browser.setViewport(1440, 1040)
  await browser.evaluate(`(() => {
    const link = [...document.querySelectorAll('a')].find(link => link.getAttribute('href') === ${JSON.stringify(path)} && link.getClientRects().length)
    if (link) link.click()
    else {
      history.pushState(history.state, '', ${JSON.stringify(path)})
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
    }
  })()`)
  await browser.until(
    () => browser.evaluate('location.pathname === ' + JSON.stringify(destination)),
    'Navigation did not reach ' + destination,
  )
}

async function inspect(browser, slug, title, ready = title, capture = false, hasNavigation = true) {
  await browser.until(() => browser.evaluate(
    `document.querySelector('main h1')?.textContent === ${JSON.stringify(title)} &&
     document.querySelector('main').innerText.includes(${JSON.stringify(ready)})`
  ), 'Screen did not become ready: ' + title)
  for (const [width, height, device] of widths) {
    await browser.setViewport(width, height)
    await browser.evaluate('scrollTo(0, 0); document.fonts.ready.then(() => true)')
    const result = await browser.evaluate(`(() => {
      const main = document.querySelector('main')
      const banner = document.querySelector('body header')
      const toggle = banner.querySelector('button[aria-expanded]')
      return {
        content: main.getClientRects().length === 1 && main.getBoundingClientRect().width > 0,
        size: innerWidth,
        overflow: document.documentElement.scrollWidth > innerWidth,
        primaryVisible: Boolean(banner.querySelector('nav[aria-label="Primary navigation"]')?.getClientRects().length),
        toggleVisible: Boolean(toggle?.getClientRects().length),
        badLink: [...document.querySelectorAll('a[href]')].some(a => !a.getAttribute('href')),
      }
    })()`)
    assert.deepEqual(result, {
      content: true, size: width, overflow: false,
      primaryVisible: hasNavigation && width >= 768, toggleVisible: hasNavigation && width < 768, badLink: false,
    }, title + ' at ' + width + 'px')
    if (capture && process.env.PREMIUM_SCREENSHOTS === '1' && device !== 'tablet') {
      await mkdir(screens, { recursive: true })
      await writeFile(path.resolve(screens, slug + '-' + device + '.png'), await browser.screenshot())
    }
  }
}

async function waitForText(browser, text) {
  await browser.until(() => browser.evaluate(
    'document.querySelector("main")?.innerText.includes(' + JSON.stringify(text) + ')'
  ), 'Expected screen text: ' + text)
}

function checkBrowser(browser) {
  const appError = browser.messages.some(({ method, params }) =>
    method === 'Runtime.exceptionThrown' ||
    (method === 'Runtime.consoleAPICalled' && params.type === 'error')
  )
  check(!appError, 'Unexpected browser exception or console error')
}

function syntheticRecords(tx) {
  return tx.event.findMany({ where: { eventCode: { startsWith: prefix } }, select: { id: true } })
}

void nodeTest.test('premium workspace uses real APIs, displays both roles, and fits desktop, tablet and mobile', { timeout: 120_000 }, async (context) => {
  const database = await openIntegrationDatabase()
  context.after(() => database.$disconnect())
  const profile = readProfile('.env.integration-auth.local')
  const admin = await openBrowser()
  context.after(() => admin.close())
  const customer = await openBrowser()
  context.after(() => customer.close())

  try {
    await context.test('public authentication screens and fallback routes at all widths', async () => {
      await customer.open('/login', 'Customer Login')
      await inspect(customer, 'login', 'Customer Login', 'Email', true)
      await navigate(customer, '/admin/login')
      await inspect(customer, 'admin-login', 'Admin Login', 'Back to Customer Login', true, false)
      await submitLogin(customer, profile, 'USER')
      await waitForText(customer, 'Invalid administrator credentials.')
      await navigate(customer, '/admin', '/admin/login')
      check(await customer.evaluate('!document.querySelector(\'nav a[href="/admin/events"]\')'), 'Customer credentials established an admin workspace')
      await navigate(customer, '/register')
      await inspect(customer, 'registration', 'Create account', 'Password', true)
      await navigate(customer, '/unknown-screen')
      await inspect(customer, 'not-found', 'Page not found', 'Back to events')
    })

    const adminToken = await login(admin, profile, 'ADMIN', '/admin')
    const userToken = await login(customer, profile, 'USER', '/dashboard')
    const events = []
    for (const [index, [name, category, venue, ticketPrice, totalSeats]] of demo.entries()) {
      const date = new Date()
      date.setUTCDate(date.getUTCDate() + 30 + index)
      date.setUTCHours(18, 30, 0, 0)
      const response = await request('/api/events', 'POST', {
        eventCode: prefix + '-' + index, name, category, venue, ticketPrice, totalSeats, eventDate: date.toISOString(),
        description: 'An evening of live performances and conversation in an intimate venue.',
      }, adminToken)
      assert.equal(response.status, 201, 'Synthetic event creation')
      events.push(await response.json())
    }
    const [music] = events
    const booked = await request('/api/events/' + music.id + '/book', 'POST', { tickets: 2 }, userToken)
    assert.equal(booked.status, 201, 'Synthetic purchase')
    const booking = await booked.json()
    assert.equal(await database.booking.count({ where: { id: booking.id, userId: profile.INTEGRATION_USER_ID } }), 1)

    await context.test('customer dashboard, discovery, details, booking history and account', async () => {
      await navigate(customer, '/events')
      await navigate(customer, '/dashboard')
      await inspect(customer, 'customer-dashboard', 'Customer dashboard', 'Confirmed tickets', true)
      const mobile = 'document.querySelector("button[aria-expanded]")'
      await customer.evaluate(mobile + '.click()')
      assert.equal(await customer.evaluate(mobile + '.getAttribute("aria-expanded")'), 'true')
      await customer.evaluate('document.querySelector(\'nav[aria-label="Mobile navigation"] a[href="/events"]\').click()')
      assert.equal(await customer.evaluate(mobile + '.getAttribute("aria-expanded")'), 'false')
      await customer.until(() => customer.evaluate('Boolean(document.querySelector(\'form[aria-label="Filter events"]\'))'), 'Event filter did not render')
      await customer.evaluate(`(() => {
        const form = document.querySelector('form[aria-label="Filter events"]')
        const field = form.elements.namedItem('name')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(music.name)})
        field.dispatchEvent(new Event('input', { bubbles: true }))
        form.requestSubmit()
      })()`)
      await inspect(customer, 'explore-events', 'Events', music.name, true)
      await customer.until(() => customer.evaluate(
        '[...document.images].some(img => img.currentSrc.endsWith("live-stage.jpg") && img.naturalWidth > 0)'
      ), 'Music artwork did not load')
      await navigate(customer, '/events/' + music.id)
      await inspect(customer, 'event-details', music.name, '58 seats available', true)
      await navigate(customer, '/bookings')
      await inspect(customer, 'my-bookings', 'My bookings', booking.bookingCode, true)
      await navigate(customer, '/account')
      await inspect(customer, 'customer-account', 'My Account', 'Account created', true)
      await navigate(customer, '/admin/events', '/unauthorized')
      await inspect(customer, 'access-denied', 'Access denied')
      check(await customer.evaluate('!document.querySelector(\'nav a[href="/admin"]\')'), 'Customer navigation exposed admin links')
    })

    await context.test('admin dashboard, event forms, inventory and native dialog focus', async () => {
      await admin.setViewport(1440, 1040)
      const refresh = '[...document.querySelectorAll("main button")].find(button => button.textContent.trim() === "Refresh events" && !button.disabled)'
      await admin.until(() => admin.evaluate('Boolean(' + refresh + ')'), 'Administrator dashboard did not finish loading')
      await admin.evaluate(refresh + '.click()')
      await inspect(admin, 'admin-dashboard', 'Admin dashboard', music.name, true)
      check(await admin.evaluate('!document.querySelector(\'nav a[href="/events"], nav a[href="/bookings"]\')'), 'Admin portal exposed customer links')
      await navigate(admin, '/admin/events')
      await inspect(admin, 'manage-events', 'Manage Events', music.name, true)
      await navigate(admin, '/admin/events/new')
      await inspect(admin, 'create-event', 'Create event', 'Event code', true)
      await navigate(admin, '/admin/events/' + music.id + '/edit')
      await inspect(admin, 'edit-event', 'Edit event', 'Event code', true)
      await navigate(admin, '/admin/seats')
      await inspect(admin, 'manage-seats', 'Manage Seats', 'Available seats: 58', true)
      const trigger = '[...document.querySelectorAll("main article")].find(card => card.innerText.includes("After Hours Jazz")).querySelector("button")'
      await admin.evaluate(trigger + '.click()')
      assert.equal(await admin.evaluate('document.activeElement.textContent.trim()'), 'Cancel')
      const accessible = await admin.evaluate(`(() => {
        const dialog = document.querySelector('dialog[open]')
        return dialog.matches(':modal') && document.getElementById(dialog.getAttribute('aria-labelledby')).textContent === 'Add seats'
      })()`)
      check(accessible, 'Seat dialog did not expose its accessible modal title')
      await admin.evaluate('document.activeElement.click()')
      check(await admin.evaluate('document.activeElement === ' + trigger), 'Seat dialog did not restore focus')
      await navigate(admin, '/admin/account')
      await inspect(admin, 'admin-account', 'My Account', 'Administrator')
    })

    await context.test('both sessions log out without persistent tokens or browser exceptions', async () => {
      for (const [browser, account, login] of [[admin, '/admin/account', '/admin/login'], [customer, '/account', '/login']]) {
        await navigate(browser, account)
        await browser.evaluate('document.querySelector(".primary-nav button").click()')
        await browser.until(() => browser.evaluate('location.pathname === ' + JSON.stringify(login)), 'Logout left the account route accessible')
        check(await browser.evaluate('!localStorage.length && !sessionStorage.length && !document.cookie'), 'Browser login persisted data')
        checkBrowser(browser)
      }
    })
  } finally {
    await verifiedWrite(database, async (tx) => {
      const ids = (await syntheticRecords(tx)).map(({ id }) => id)
      if (!ids.length) return
      await tx.booking.deleteMany({ where: { eventId: { in: ids } } })
      await tx.event.deleteMany({ where: { id: { in: ids }, eventCode: { startsWith: prefix } } })
    })
  }
})
