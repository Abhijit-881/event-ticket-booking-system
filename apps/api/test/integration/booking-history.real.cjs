// pnpm --filter api exec node --test test/integration/booking-history.real.cjs
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { randomBytes, randomUUID } = require('node:crypto')
const { readFileSync, writeFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { after, before, test } = require('node:test')
const { openBrowser, BrowserTestError } = require('./chrome.cjs')
const { apiDirectory, apiOrigin, check, openIntegrationDatabase, readProfile, request, verifiedWrite } = require('./target.cjs')

const profileName = '.env.integration-auth.local'
const profile = readProfile(profileName)
const user = { email: profile.INTEGRATION_USER_EMAIL, password: profile.INTEGRATION_USER_PASSWORD }
const admin = { email: profile.INTEGRATION_ADMIN_EMAIL, password: profile.INTEGRATION_ADMIN_PASSWORD }
const prefix = 'INT-HISTORY-' + randomBytes(5).toString('hex') + '-'
const futureDate = new Date(Date.now() + 30 * 86_400_000).toISOString()
const missingId = randomUUID()
const historyPath = '/api/bookings/me'
const ownerId = profile.INTEGRATION_USER_ID
const adminId = profile.INTEGRATION_ADMIN_ID
const retainedId = profile.INTEGRATION_BOOKING_ID
const retainedEventId = profile.INTEGRATION_BOOKING_EVENT_ID
const previousConfirmedId = profile.INTEGRATION_CONFIRMED_BOOKING_ID
let db, browser, userToken, adminToken, initial, target, supplemental, past, failed, shouldRetain
const displayDate = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
})

function scenario(name, run) {
  void test(name, { timeout: 45_000 }, async () => {
    try { await run() } catch (error) {
      failed = true
      if (error?.code === 'ERR_ASSERTION' || error instanceof BrowserTestError) throw error
      throw Error('Integration scenario did not complete: ' + name)
    }
  })
}

function cancelPath(id) { return '/api/bookings/' + id + '/cancel' }
function detailsPath(id) { return '/api/v1/events/' + id }
function eventLink(id) { return '/events/' + id }
function mark() { return browser.network.length }

async function exchange(from, path, verb, status, bearer) {
  let record
  await browser.until(async () => {
    record = browser.network.slice(from).find(item => item.url === apiOrigin + path && item.verb === verb && item.finished)
    return Boolean(record)
  }, 'No completed browser ' + verb + ' ' + path)
  assert.equal(record.status, status, verb + ' ' + path)
  assert.equal(record.bearer, bearer, 'Browser Bearer header')
  return record
}

function booking(id) {
  return db.booking.findUniqueOrThrow({ where: { id }, include: { event: true } })
}

async function snapshot() {
  const [bookings, events] = await Promise.all([
    db.booking.findMany({ orderBy: { id: 'asc' } }),
    db.event.findMany({ orderBy: { id: 'asc' } }),
  ])
  return { bookings, events }
}

async function rejected(id, token, status) {
  const before = await snapshot()
  const response = await request(cancelPath(id), 'POST', undefined, token)
  assert.equal(response.status, status)
  assert.deepEqual(await snapshot(), before, 'Rejected cancellation changed persisted history or inventory')
  return response.json()
}

async function createBooking(key, token, quantity = 1, price = 60) {
  const response = await request('/api/events', 'POST', {
    eventCode: prefix + key, name: 'Integration history ' + key, description: 'Synthetic cancellation fixture',
    venue: 'Integration Hall', category: 'Music', ticketPrice: price, totalSeats: 10, eventDate: futureDate,
  }, adminToken)
  assert.equal(response.status, 201)
  const event = await response.json()
  check(event.eventCode === prefix + key && event.availableSeats === 10, 'Unexpected fixture event response')
  const created = await request('/api/events/' + event.id + '/book', 'POST', { tickets: quantity }, token)
  assert.equal(created.status, 201)
  const body = await created.json()
  return booking(body.id)
}

function evaluate(expression) { return browser.evaluate(expression) }

function click(selector) {
  return evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
}

function button(label, from = 'main') {
  return '[...document.querySelectorAll(' + JSON.stringify(from + ' button') + ')].find(element=>element.textContent.trim()===' + JSON.stringify(label) + ')'
}

function card(code) {
  return '[...document.querySelectorAll("main article")].find(element=>element.innerText.includes(' + JSON.stringify(code) + '))'
}

async function login(credentials, identity, role) {
  const from = mark()
  await evaluate('Object.entries(' + JSON.stringify(credentials) + ').forEach(([key,value])=>{document.querySelector("input[name="+key+"]").value=value});document.querySelector("main form").requestSubmit()')
  const response = await browser.body(await exchange(from, '/api/auth/login', 'POST', 200, false))
  check(response.id === identity && response.role === role && typeof response.accessToken === 'string', 'Incorrect login identity')
  return response.accessToken
}

function textVisible(text) {
  return browser.until(() => evaluate('document.querySelector("main")?.innerText.includes(' + JSON.stringify(text) + ')'), 'Expected page text: ' + text)
}

function verifyCards(codes) {
  return browser.until(async () => JSON.stringify(await evaluate(
    '[...document.querySelectorAll("main article")].map(card=>card.querySelector("p").textContent.replace(/^Booking code: /,""))',
  )) === JSON.stringify(codes), 'Booking cards did not match API order and ownership')
}

async function ownerHistory(from) {
  const history = await browser.body(await exchange(from, historyPath, 'GET', 200, true))
  const expected = await db.booking.findMany({
    where: { userId: ownerId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, bookingCode: true },
  })
  assert.deepEqual(history.map(({ id }) => id), expected.map(({ id }) => id))
  await verifyCards(expected.map(({ bookingCode }) => bookingCode))
  return history
}

before(async () => {
  check(retainedId && retainedEventId && ownerId && adminId, 'Missing retained Phase 7 fixture identifiers')
  execFileSync('git', ['check-ignore', '-q', profileName], { cwd: apiDirectory, windowsHide: true })
  db = await openIntegrationDatabase()
  assert.equal(await db.user.count(), 2)
  assert.equal(await db.event.count(), previousConfirmedId ? 2 : 1)
  assert.equal(await db.booking.count(), previousConfirmedId ? 2 : 1)
  initial = await booking(retainedId)
  check(initial.userId === ownerId && initial.eventId === retainedEventId, 'Unexpected retained booking ownership')
  const available = initial.status === 'CONFIRMED' ? 7 : 10
  assert.deepEqual([initial.quantity, initial.ticketPrice.toFixed(2), initial.totalAmount.toFixed(2), initial.event.totalSeats, initial.event.availableSeats],
    [3, '199.99', '599.97', 10, available])
  if (previousConfirmedId) {
    const retained = await booking(previousConfirmedId)
    check(initial.status === 'CANCELLED' && retained.status === 'CONFIRMED' && retained.userId === ownerId &&
      retained.eventId === profile.INTEGRATION_CONFIRMED_EVENT_ID &&
      retained.event.totalSeats === 10 && retained.event.availableSeats === 9, 'Unexpected retained repeat-run state')
  }
  shouldRetain = !previousConfirmedId
  const signedIn = await request('/api/auth/login', 'POST', admin)
  assert.equal(signedIn.status, 200, 'ADMIN fixture login')
  const identity = await signedIn.json()
  check(identity.id === adminId && identity.role === 'ADMIN' && typeof identity.accessToken === 'string', 'Wrong ADMIN fixture identity')
  adminToken = identity.accessToken
  browser = await openBrowser()
}, { timeout: 30_000 })

after(async () => {
  try {
    if (db && initial) {
      const retain = shouldRetain && !failed && supplemental
      const remove = { eventCode: { startsWith: prefix }, ...(retain ? { id: { not: supplemental.eventId } } : {}) }
      await verifiedWrite(db, async tx => {
        await tx.booking.deleteMany({ where: { event: remove } })
        await tx.event.deleteMany({ where: remove })
      })
      if (retain) {
        const cancelled = await booking(retainedId)
        check(cancelled.status === 'CANCELLED' && cancelled.event.availableSeats === 10, 'Retained original event is not fully restored')
        const pathname = resolve(apiDirectory, profileName)
        const updated = readFileSync(pathname, 'utf8').replace(/^INTEGRATION_EVENT_AVAILABLE_SEATS=\d+$/m, 'INTEGRATION_EVENT_AVAILABLE_SEATS=10')
        writeFileSync(pathname, updated.trimEnd() + '\n' + [
          'INTEGRATION_CANCELLED_BOOKING_ID=' + cancelled.id,
          'INTEGRATION_CANCELLED_EVENT_ID=' + cancelled.eventId,
          'INTEGRATION_CANCELLED_EVENT_AVAILABLE_SEATS=10',
          'INTEGRATION_CONFIRMED_BOOKING_ID=' + supplemental.id,
          'INTEGRATION_CONFIRMED_EVENT_ID=' + supplemental.eventId,
          'INTEGRATION_CONFIRMED_EVENT_AVAILABLE_SEATS=9',
        ].join('\n') + '\n')
        console.log('Retained original cancelled booking ' + cancelled.id + ' and supplemental confirmed booking ' + supplemental.id)
      }
    }
  } catch {
    throw Error('Could not reconcile guarded booking history fixtures')
  } finally {
    await browser?.close()
    await db?.$disconnect()
  }
})

scenario('real owner history shows loading, newest-first cards, exact totals and UTC dates', async () => {
  await browser.open('/events', 'Customer Login')
  check(await evaluate('Function.prototype.toString.call(fetch).includes("[native code]")'), 'Browser Fetch is not native')
  userToken = await login(user, ownerId, 'USER')
  target = initial.status === 'CONFIRMED' ? initial : await createBooking('repeat', userToken, 3, 199.99)
  supplemental = await createBooking('confirmed', userToken)
  past = await createBooking('started', userToken)
  await verifiedWrite(db, tx => tx.event.update({ where: { id: past.eventId, eventCode: prefix + 'started' },
    data: { eventDate: new Date(Date.now() - 86_400_000) } }))
  const from = mark()
  const held = await browser.holdResponse(historyPath, 'GET')
  try {
    await click('nav[aria-label="Primary navigation"] a[href="/bookings"]')
    await held.wait()
    await textVisible('Loading bookings')
  } finally {
    await held.release()
  }
  const item = (await ownerHistory(from)).find(({ id }) => id === target.id)
  assert.deepEqual([item.bookingCode, item.eventId, item.event.name, item.event.venue, item.event.eventDate, item.quantity,
    item.ticketPrice, item.totalAmount, item.status, item.createdAt],
  [target.bookingCode, target.eventId, target.event.name, target.event.venue, target.event.eventDate.toISOString(), 3,
    '199.99', '599.97', 'CONFIRMED', target.createdAt.toISOString()])
  const labels = ['Booking code: ' + target.bookingCode, target.event.name, 'Confirmed']
  for (const label of labels) check(await evaluate(card(target.bookingCode) + '.innerText.includes(' + JSON.stringify(label) + ')'), 'Missing history detail: ' + label)
  const fields = await evaluate('Object.fromEntries([...' + card(target.bookingCode) + '.querySelectorAll("dt")].map(dt=>[dt.textContent, dt.nextElementSibling.textContent]))')
  assert.deepEqual(fields, {
    Venue: target.event.venue, 'Event date': displayDate.format(target.event.eventDate), Tickets: '3',
    'Price per ticket': '199.99', 'Booking total': '599.97', 'Booked on': displayDate.format(target.createdAt),
  })
})

scenario('event price changes after purchase while history and event navigation stay accurate', async () => {
  const updated = await request('/api/v1/events/' + target.eventId, 'PATCH', { ticketPrice: 249.5 }, adminToken)
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).ticketPrice, '249.5')
  const from = mark()
  await evaluate(card(target.bookingCode) + '.querySelector("a").click()')
  const detail = await browser.body(await exchange(from, detailsPath(target.eventId), 'GET', 200, false))
  assert.deepEqual([detail.id, detail.ticketPrice, detail.totalSeats, detail.availableSeats], [target.eventId, '249.5', 10, 7])
  await textVisible('249.50 per ticket')
  const history = mark()
  await click('nav[aria-label="Primary navigation"] a[href="/bookings"]')
  const item = (await ownerHistory(history)).find(({ id }) => id === target.id)
  assert.deepEqual([item.ticketPrice, item.totalAmount], ['199.99', '599.97'])
  check(await evaluate(card(target.bookingCode) + '.innerText.includes("199.99")'), 'History displayed current event price')
})

scenario('foreign, nonexistent, anonymous, invalid, and already-started requests leave state untouched', async () => {
  const foreign = await rejected(target.id, adminToken, 404)
  const missing = await rejected(missingId, adminToken, 404)
  assert.deepEqual(foreign, missing, 'Foreign booking exposed its existence to the administrator')
  await rejected(target.id, undefined, 401)
  await rejected('invalid-id', userToken, 400)
  await rejected(past.id, userToken, 409)
  check(await evaluate('!' + card(past.bookingCode) + '.querySelector("button")'), 'Started event offered cancellation')
})

scenario('confirmation is bodyless, suppresses pending duplicates and restores exactly three seats', async () => {
  const previous = await snapshot()
  const path = cancelPath(target.id)
  const from = mark()
  const open = () => evaluate(card(target.bookingCode) + '.querySelector("button").click()')
  await open()
  check(await evaluate('document.querySelector("dialog[open]")?.innerText.includes("Cancel booking")'), 'Confirmation dialog did not open')
  await evaluate(button('Keep booking', 'dialog') + '.click()')
  check(await evaluate('!document.querySelector("dialog[open]")'), 'Dialog did not dismiss')
  assert.deepEqual(await snapshot(), previous)
  check(!browser.network.slice(from).some(item => item.url.endsWith(path) && item.verb === 'POST'), 'Dismissing submitted cancellation')
  await open()
  const held = await browser.holdResponse(path, 'POST')
  try {
    await evaluate(button('Confirm cancellation', 'dialog') + '.click()')
    await held.wait()
    check(await evaluate(button('Confirm cancellation', 'dialog') + '.disabled'), 'Pending cancellation left the confirm button enabled')
    await evaluate(button('Confirm cancellation', 'dialog') + '.click();document.querySelector("dialog form").requestSubmit()')
  } finally {
    await held.release()
  }
  const response = await exchange(from, path, 'POST', 200, true)
  assert.equal(response.hasBody, false, 'Cancellation sent a request body')
  assert.equal(browser.network.slice(from).filter(item => item.url.endsWith(path) && item.verb === 'POST').length, 1)
  const updated = await browser.body(response)
  assert.deepEqual([updated.id, updated.status, updated.quantity, updated.ticketPrice, updated.totalAmount, updated.bookingCode],
    [target.id, 'CANCELLED', 3, '199.99', '599.97', target.bookingCode])
  await textVisible('Booking cancelled.')
  check(await evaluate(card(target.bookingCode) + '.innerText.includes("Cancelled") && !' + card(target.bookingCode) + '.querySelector("button")'), 'Cancelled card still offered cancellation')
  const persisted = await booking(target.id)
  assert.deepEqual([persisted.status, persisted.quantity, persisted.ticketPrice.toFixed(2), persisted.totalAmount.toFixed(2),
    persisted.createdAt.toISOString(), persisted.event.totalSeats, persisted.event.availableSeats],
  ['CANCELLED', 3, '199.99', '599.97', target.createdAt.toISOString(), 10, 10])
  const current = await snapshot()
  assert.deepEqual(current.bookings.filter(row => row.id !== target.id), previous.bookings.filter(row => row.id !== target.id))
  assert.deepEqual(current.events.filter(row => row.id !== target.eventId), previous.events.filter(row => row.id !== target.eventId))
})

scenario('direct retries cannot restore seats twice and refreshed history and details show restored inventory', async () => {
  await rejected(target.id, userToken, 409)
  await rejected(target.id, userToken, 409)
  const from = mark()
  await evaluate(button('Refresh history') + '.click()')
  const item = (await ownerHistory(from)).find(({ id }) => id === target.id)
  assert.deepEqual([item.status, item.quantity, item.ticketPrice, item.totalAmount], ['CANCELLED', 3, '199.99', '599.97'])
  const detailFrom = mark()
  check(await evaluate(card(target.bookingCode) + '.querySelector("a").getAttribute("href") === ' + JSON.stringify(eventLink(target.eventId))), 'Wrong history detail link')
  await evaluate(card(target.bookingCode) + '.querySelector("a").click()')
  const detail = await browser.body(await exchange(detailFrom, detailsPath(target.eventId), 'GET', 200, false))
  assert.deepEqual([detail.totalSeats, detail.availableSeats], [10, 10])
  await textVisible('10 seats available')
  check((await snapshot()).events.every(({ availableSeats, totalSeats }) => availableSeats >= 0 && availableSeats <= totalSeats), 'Inventory invariant violated')
})

scenario('switching to ADMIN shows empty then owner-only history and logout blocks protected access', async () => {
  await evaluate('[...document.querySelectorAll(\'nav[aria-label="Primary navigation"] button\')].find(button=>button.textContent==="Log out").click()')
  await browser.open('/admin/login', 'Admin Login')
  const browserAdminToken = await login(admin, adminId, 'ADMIN')
  await textVisible('Admin dashboard')
  const from = mark()
  await evaluate('history.pushState(history.state, "", "/bookings"); dispatchEvent(new PopStateEvent("popstate", { state: history.state }))')
  const empty = await browser.body(await exchange(from, historyPath, 'GET', 200, true))
  assert.deepEqual(empty, [])
  await textVisible('No bookings yet')
  await verifyCards([])
  const own = await createBooking('admin-owned', browserAdminToken)
  const refresh = mark()
  await evaluate(button('Refresh history') + '.click()')
  const history = await browser.body(await exchange(refresh, historyPath, 'GET', 200, true))
  assert.deepEqual(history.map(item => item.id), [own.id])
  await verifyCards([own.bookingCode])
  const originalOwner = await request(historyPath, 'GET', undefined, userToken)
  assert.equal(originalOwner.status, 200)
  const expectedOwnerIds = (await db.booking.findMany({
    where: { userId: ownerId }, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })).map(item => item.id)
  assert.deepEqual((await originalOwner.json()).map(item => item.id), expectedOwnerIds)
  await rejected(target.id, browserAdminToken, 404)
  await evaluate('[...document.querySelectorAll(\'nav[aria-label="Primary navigation"] button\')].find(button=>button.textContent==="Log out").click()')
  await browser.open('/bookings', 'Customer Login')
  assert.equal((await request(historyPath)).status, 401)
  check(await evaluate('!document.querySelector("main article")'), 'Logged-out browser kept private booking cards')
})
