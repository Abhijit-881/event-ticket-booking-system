// pnpm --filter api exec node --test test/integration/admin.real.cjs
// Use the guarded Phase 7 profile. Allow the configured login window to clear between runs.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { after, before, test } = require('node:test')
const { openBrowser, BrowserTestError } = require('./chrome.cjs')
const { apiOrigin, check, openIntegrationDatabase, readProfile, request, verifiedWrite } = require('./target.cjs')

const profile = readProfile('.env.integration-auth.local')
const prefix = 'INT-ADMIN-' + randomBytes(5).toString('hex') + '-'
const year = new Date().getUTCFullYear() + 2
const createDate = year + '-06-15T04:30:00.000Z'
const editDate = year + '-07-16T06:45:00.000Z'
const list = '/api/events'
let db, browser, initial, adminToken, created, savedBooking

function scenario(name, run) {
  void test(name, { timeout: 35_000 }, async () => {
    try { await run() } catch (error) {
      if (error?.code === 'ERR_ASSERTION' || error instanceof BrowserTestError) throw error
      throw Error('Integration scenario did not complete: ' + name)
    }
  })
}

function mark() { return browser.network.length }
function evaluate(source) { return browser.evaluate(source) }
function eventPath(id) { return list + '/' + id }
function detailPath(id) { return '/api/v1/events/' + id }
function matches(record, path, method) {
  const url = new URL(record.url)
  return url.origin === apiOrigin && url.pathname === path && record.verb === method
}
function matching(from, path, method) {
  return browser.network.slice(from).filter(record => matches(record, path, method))
}

async function exchange(from, path, method, status, bearer = true) {
  let record
  await browser.until(async () => {
    record = matching(from, path, method).find(item => item.finished)
    return Boolean(record)
  }, 'No finished browser ' + method + ' ' + path)
  assert.equal(record.status, status, method + ' ' + path)
  assert.equal(record.bearer, bearer, 'Browser Bearer header')
  return record
}

function textVisible(text, selector = 'main') {
  return browser.until(() => evaluate('document.querySelector(' + JSON.stringify(selector) +
    ')?.innerText.includes(' + JSON.stringify(text) + ')'), 'Expected UI text: ' + text)
}

function button(label, root = 'main') {
  return '[...document.querySelectorAll(' + JSON.stringify(root + ' button') +
    ')].find(node=>node.textContent.trim()===' + JSON.stringify(label) + ')'
}

function card(code) {
  return '[...document.querySelectorAll("main article")].find(article=>article.querySelector("p")?.textContent===' + JSON.stringify(code) + ')'
}

function cardText(code, message) {
  return browser.until(() => evaluate(card(code) + '?.innerText.includes(' + JSON.stringify(message) + ')'), 'Wrong inventory or card text')
}

function click(selector) { return evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()') }
function clickButton(label, root) { return evaluate(button(label, root) + '.click()') }

function submit(fields, selector = 'main form') {
  return evaluate('(async()=>{const form=document.querySelector(' + JSON.stringify(selector) + ');for(const [key,value] of Object.entries(' +
    JSON.stringify(fields) + ')){const control=form.elements.namedItem(key);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control),"value").set.call(control,value);' +
    'control.dispatchEvent(new Event("input",{bubbles:true}));control.dispatchEvent(new Event("change",{bubbles:true}));await new Promise(requestAnimationFrame)}form.requestSubmit()})()')
}

async function login(role, identity) {
  const from = mark()
  await submit({ email: profile['INTEGRATION_' + role + '_EMAIL'], password: profile['INTEGRATION_' + role + '_PASSWORD'] })
  const user = await browser.body(await exchange(from, '/api/auth/login', 'POST', 200, false))
  check(user.id === identity && user.role === role && typeof user.accessToken === 'string', 'Incorrect integration login identity')
  return user.accessToken
}

async function snapshot() {
  const [users, events, bookings] = await Promise.all([
    db.user.findMany({ select: { id: true, role: true }, orderBy: { id: 'asc' } }),
    db.event.findMany({ orderBy: { id: 'asc' } }),
    db.booking.findMany({ orderBy: { id: 'asc' } }),
  ])
  return { users, events, bookings }
}

async function noWrite(cases, token) {
  const before = await snapshot()
  for (const [path, method, input, status] of cases) {
    const response = await request(path, method, input, token)
    assert.equal(response.status, status, method + ' ' + path)
    assert.deepEqual(await snapshot(), before, 'Rejected operation changed persisted data')
  }
}

function event(id) { return db.event.findUniqueOrThrow({ where: { id } }) }
function booking(id) { return db.booking.findUniqueOrThrow({ where: { id } }) }

function fields(key, eventDate = createDate) {
  return {
    eventCode: prefix + key, name: 'Synthetic admin event ' + key, venue: 'Integration Hall', category: 'Music',
    description: 'One temporary admin fixture', eventDate, ticketPrice: 199.99, totalSeats: 10,
  }
}

function persisted(row) {
  const { eventCode, name, venue, category, description, eventDate, ticketPrice, totalSeats, availableSeats } = row
  return { eventCode, name, venue, category, description, eventDate: eventDate.toISOString(),
    ticketPrice: ticketPrice.toFixed(2), totalSeats, availableSeats }
}

async function seed(key, timestamp) {
  const response = await request(list, 'POST', fields(key, timestamp), adminToken)
  assert.equal(response.status, 201, 'Create temporary admin fixture')
  return response.json()
}

async function action(code, label) {
  await cardText(code, code)
  await evaluate('[...' + card(code) + '.querySelectorAll("button")].find(node=>node.textContent.trim()===' +
    JSON.stringify(label) + ').click()')
  await browser.until(() => evaluate('Boolean(document.querySelector("dialog[open]"))'), 'Expected action dialog')
}

before(async () => {
  db = await openIntegrationDatabase()
  initial = await snapshot()
  assert.equal(initial.users.length, 2)
  assert.equal(initial.events.length, 2)
  assert.equal(initial.bookings.length, 2)
  for (const [state, available] of [['CONFIRMED', 9], ['CANCELLED', 10]]) {
    const entry = initial.bookings.find(row => row.id === profile['INTEGRATION_' + state + '_BOOKING_ID'])
    check(entry?.status === state && entry.userId === profile.INTEGRATION_USER_ID &&
      entry.eventId === profile['INTEGRATION_' + state + '_EVENT_ID'], 'Retained booking identity mismatch')
    const row = initial.events.find(item => item.id === entry.eventId)
    assert.deepEqual([row.totalSeats, row.availableSeats], [10, available])
  }
  browser = await openBrowser()
  await browser.setTimezone('Asia/Kolkata')
}, { timeout: 30_000 })

after(async () => {
  try {
    if (db && initial) {
      const temporary = { eventCode: { startsWith: prefix } }
      await verifiedWrite(db, async tx => {
        await tx.booking.deleteMany({ where: { event: temporary } })
        await tx.event.deleteMany({ where: temporary })
      })
      assert.deepEqual(await snapshot(), initial, 'Repeat-run cleanup changed retained fixtures')
    }
  } finally {
    await browser?.close()
    await db?.$disconnect()
  }
})

scenario('anonymous writes are rejected and ADMIN login recovers from a real dashboard transport error', async () => {
  const retainedId = profile.INTEGRATION_CONFIRMED_EVENT_ID
  await noWrite([[list, 'POST', {}, 401], [eventPath(retainedId), 'PUT', {}, 401],
    [eventPath(retainedId) + '/add-seats', 'POST', { seats: 1 }, 401], [eventPath(retainedId), 'DELETE', undefined, 401]])
  await browser.open('/admin', 'Admin Login')
  check(await evaluate('Function.prototype.toString.call(fetch).includes("[native code]")'), 'Browser Fetch is not native')
  const hold = await browser.holdResponse('/api/events?*', 'GET')
  try {
    adminToken = await login('ADMIN', profile.INTEGRATION_ADMIN_ID)
    await hold.wait()
    await textVisible('Loading upcoming events')
  } finally {
    await hold.release({ disconnect: true })
  }
  await textVisible('Could not load events.', '[role=alert]')
  const from = mark()
  await clickButton('Try again')
  const loaded = await browser.body(await exchange(from, list, 'GET', 200))
  assert.equal(loaded.meta.total, 2)
  await textVisible('Admin dashboard')
  await textVisible('Create event')
})

scenario('ADMIN creates a future event once and invalid or duplicate submissions leave PostgreSQL unchanged', async () => {
  await click('main a[href="/admin/events/new"]')
  await textVisible('Create event', 'main h1')
  const expected = fields('managed')
  const local = { ...expected, eventDate: year + '-06-15', eventHour: '10', eventMinute: '00', eventPeriod: 'AM' }
  const beforeInvalid = mark()
  await submit({ ...local, ticketPrice: '-1' })
  await textVisible('Enter a nonnegative decimal price')
  assert.equal(matching(beforeInvalid, list, 'POST').length, 0)
  assert.deepEqual(await snapshot(), initial)
  const from = mark()
  await submit(local)
  created = await browser.body(await exchange(from, list, 'POST', 201))
  await textVisible('Event created.')
  await cardText(expected.eventCode, expected.name)
  assert.equal(matching(from, list, 'POST').length, 1)
  assert.deepEqual(persisted(await event(created.id)), { ...expected, ticketPrice: '199.99', availableSeats: 10 })
  assert.deepEqual([created.eventDate, created.ticketPrice, created.totalSeats, created.availableSeats], [createDate, '199.99', 10, 10])
  await exchange(from, list, 'GET', 200)
  const beforeDuplicate = await snapshot()
  await click('main a[href="/admin/events/new"]')
  await textVisible('Create event', 'main h1')
  const duplicate = mark()
  await submit(local)
  await exchange(duplicate, list, 'POST', 409)
  await textVisible('That event code is already in use.', '[role=alert]')
  assert.deepEqual(await snapshot(), beforeDuplicate)
  await noWrite([[list, 'POST', { ...expected, eventCode: prefix + 'invalid', totalSeats: 0 }, 400]], adminToken)
  const back = mark()
  await click('main a[href="/admin"]')
  await exchange(back, list, 'GET', 200)
})

scenario('PUT persists venue, date, category, description and price while protecting occupied seats and booking snapshots', async () => {
  const purchase = await request(eventPath(created.id) + '/book', 'POST', { tickets: 3 }, adminToken)
  assert.equal(purchase.status, 201)
  savedBooking = await booking((await purchase.json()).id)
  assert.deepEqual([savedBooking.quantity, savedBooking.ticketPrice.toFixed(2), savedBooking.totalAmount.toFixed(2)], [3, '199.99', '599.97'])
  const editLink = '/admin/events/' + created.id + '/edit'
  const edit = mark()
  await click('main a[href="' + editLink + '"]')
  await exchange(edit, detailPath(created.id), 'GET', 200, false)
  await textVisible('Unavailable seats: 3')
  const expected = { ...fields('managed', editDate), venue: 'Revised Hall', category: 'Theatre', description: 'Revised admin description', ticketPrice: 249.5 }
  const local = { ...expected, eventDate: year + '-07-16', eventHour: '12', eventMinute: '15', eventPeriod: 'PM' }
  const invalid = mark()
  await submit({ ...local, totalSeats: 2 })
  await textVisible('cover all unavailable seats')
  assert.equal(matching(invalid, eventPath(created.id), 'PUT').length, 0)
  await noWrite([[eventPath(created.id), 'PUT', { ...expected, totalSeats: 2 }, 400]], adminToken)
  const from = mark()
  await submit(local)
  const edited = await browser.body(await exchange(from, eventPath(created.id), 'PUT', 200))
  await textVisible('Event updated.')
  await cardText(expected.eventCode, 'Revised Hall')
  await cardText(expected.eventCode, 'Theatre')
  await exchange(from, list, 'GET', 200)
  assert.deepEqual(persisted(await event(created.id)), { ...expected, ticketPrice: '249.50', availableSeats: 7 })
  assert.deepEqual([edited.eventDate, edited.ticketPrice], [editDate, '249.5'])
  assert.deepEqual(await booking(savedBooking.id), savedBooking)
})

scenario('add seats prevents invalid and duplicate submissions and preserves occupied seats', async () => {
  const path = eventPath(created.id) + '/add-seats'
  await action(created.eventCode, 'Add seats')
  const invalid = mark()
  for (const seats of [0, -1, 1.5]) {
    await submit({ seats }, 'dialog form')
    await textVisible('Enter a positive whole number', 'dialog')
  }
  assert.equal(matching(invalid, path, 'POST').length, 0)
  await noWrite([[path, 'POST', { seats: 0 }, 400], [path, 'POST', { seats: -1 }, 400], [path, 'POST', { seats: 1.5 }, 400]], adminToken)
  const from = mark()
  const response = await browser.holdResponse(path, 'POST')
  try {
    await submit({ seats: 5 }, 'dialog form')
    await response.wait()
    check(await evaluate(button('Add seats', 'dialog') + '.disabled'), 'Pending seat request did not disable submission')
    await evaluate('document.querySelector("dialog form").requestSubmit()')
  } finally {
    await response.release()
  }
  const updated = await browser.body(await exchange(from, path, 'POST', 200))
  assert.deepEqual([updated.totalSeats, updated.availableSeats], [15, 12])
  assert.equal(matching(from, path, 'POST').length, 1)
  await textVisible('Seats added.')
  await cardText(created.eventCode, 'Total seats: 15')
  await cardText(created.eventCode, 'Available seats: 12')
  const row = await event(created.id)
  assert.deepEqual([row.totalSeats, row.availableSeats, row.totalSeats - row.availableSeats], [15, 12, 3])
  assert.deepEqual(await booking(savedBooking.id), savedBooking)
})

scenario('a lost real seat response is not retried and dashboard refresh reconciles inventory', async () => {
  const path = eventPath(created.id) + '/add-seats'
  await action(created.eventCode, 'Add seats')
  const from = mark()
  const response = await browser.holdResponse(path, 'POST')
  try {
    await submit({ seats: 2 }, 'dialog form')
    await response.wait()
    const row = await event(created.id)
    assert.deepEqual([row.totalSeats, row.availableSeats], [17, 14])
  } finally {
    await response.release({ disconnect: true })
  }
  await textVisible('Could not verify the outcome. Refresh events and check the current event state before trying again.', '[role=alert]')
  await cardText(created.eventCode, 'Available seats: 12')
  check(await evaluate('[...' + card(created.eventCode) + '.querySelectorAll("button")].find(node=>node.textContent.trim()==="Add seats").disabled'), 'Unverified mutation could be repeated before refresh')
  assert.equal(matching(from, path, 'POST').length, 1)
  const refresh = mark()
  await clickButton('Refresh events')
  await exchange(refresh, list, 'GET', 200)
  await cardText(created.eventCode, 'Available seats: 14')
  assert.equal(matching(from, path, 'POST').length, 1)
  assert.deepEqual(await booking(savedBooking.id), savedBooking)
})

scenario('confirmed and cancelled booking records both protect their events from deletion', async () => {
  for (const state of ['CONFIRMED', 'CANCELLED']) {
    const row = await event(profile['INTEGRATION_' + state + '_EVENT_ID'])
    const before = await snapshot()
    const from = mark()
    await action(row.eventCode, 'Delete')
    await clickButton('Delete event', 'dialog')
    await exchange(from, eventPath(row.id), 'DELETE', 409)
    await textVisible('Events with existing booking records cannot be deleted, including cancelled bookings.', '[role=alert]')
    await cardText(row.eventCode, row.name)
    assert.deepEqual(await snapshot(), before)
  }
})

scenario('dashboard pagination handles dismissal, successful deletion and an empty page after an external deletion', async () => {
  const results = await Promise.allSettled(Array.from({ length: 17 }, (_, index) =>
    seed('page-' + index, (year + 1) + '-01-01T' + String(index).padStart(2, '0') + ':00:00Z')))
  check(results.every(result => result.status === 'fulfilled'), 'Could not create pagination fixtures')
  const lastDate = (year + 2) + '-01-01T00:00:00Z'
  const last = await seed('last', lastDate)
  let from = mark()
  await clickButton('Refresh events')
  const page1 = await browser.body(await exchange(from, list, 'GET', 200))
  assert.deepEqual(page1.meta, { total: 21, page: 1, limit: 20, totalPages: 2 })
  from = mark()
  await clickButton('Next')
  const page2 = await browser.body(await exchange(from, list, 'GET', 200))
  assert.deepEqual(page2.data.map(item => item.id), [last.id])
  await textVisible('Page 2 of 2')
  await action(last.eventCode, 'Delete')
  const dismissed = mark()
  await clickButton('Keep event', 'dialog')
  assert.equal(matching(dismissed, eventPath(last.id), 'DELETE').length, 0)
  assert.equal((await event(last.id)).id, last.id)
  await action(last.eventCode, 'Delete')
  const removing = mark()
  await clickButton('Delete event', 'dialog')
  await exchange(removing, eventPath(last.id), 'DELETE', 204)
  assert.equal(matching(removing, eventPath(last.id), 'DELETE').length, 1)
  await exchange(removing, list, 'GET', 200)
  await textVisible('Event deleted.')
  await textVisible('Page 1 of 1')
  assert.equal(await db.event.findUnique({ where: { id: last.id } }), null)
  check(!await evaluate('Boolean(' + card(last.eventCode) + ')'), 'Deleted card remained on dashboard')

  const spare = await seed('spare', lastDate)
  from = mark()
  await clickButton('Refresh events')
  await exchange(from, list, 'GET', 200)
  from = mark()
  await clickButton('Next')
  await exchange(from, list, 'GET', 200)
  await cardText(spare.eventCode, spare.name)
  assert.equal((await request(eventPath(spare.id), 'DELETE', undefined, adminToken)).status, 204)
  from = mark()
  await clickButton('Refresh events')
  const empty = await browser.body(await exchange(from, list, 'GET', 200))
  assert.deepEqual([empty.data, empty.meta.total], [[], 20])
  await browser.until(async () => matching(from, list, 'GET').some(record =>
    new URL(record.url).searchParams.get('page') === '1' && record.status === 200 && record.finished),
  'Dashboard did not automatically fetch the last valid page')
  await textVisible('Page 1 of 1')
  await cardText(created.eventCode, 'Available seats: 14')
  check(!await evaluate('document.querySelector("main").innerText.includes("No upcoming events")'), 'Valid page displayed the empty collection message')
})

scenario('switching from ADMIN to USER hides administration and shows the updated event and inventory', async () => {
  await evaluate(button('Log out', 'nav[aria-label="Primary navigation"]') + '.click()')
  await browser.open('/events', 'Customer Login')
  const from = mark()
  const token = await login('USER', profile.INTEGRATION_USER_ID)
  const listing = await browser.body(await exchange(from, list, 'GET', 200))
  const shown = listing.data.find(item => item.id === created.id)
  assert.deepEqual([shown.name, shown.venue, shown.category, shown.ticketPrice, shown.availableSeats],
    [created.name, 'Revised Hall', 'Theatre', '249.5', 14])
  await textVisible('14 seats available')
  const detail = mark()
  await click('main a[href="/events/' + created.id + '"]')
  await exchange(detail, detailPath(created.id), 'GET', 200, false)
  await textVisible('14 seats available')
  await textVisible('249.50 per ticket')
  await noWrite([[list, 'POST', {}, 403], [eventPath(created.id), 'PUT', {}, 403],
    [eventPath(created.id) + '/add-seats', 'POST', { seats: 1 }, 403], [eventPath(created.id), 'DELETE', undefined, 403]], token)
  for (const path of ['/admin', '/admin/events/new', '/admin/events/' + created.id + '/edit']) {
    await evaluate('history.pushState(history.state, "", ' + JSON.stringify(path) +
      ');dispatchEvent(new PopStateEvent("popstate",{state:history.state}))')
    await textVisible('Access denied', 'main h1')
    check(!await evaluate('Boolean(document.querySelector("main article,main form,nav a[href=\\"/admin\\"]"))'), 'USER was shown administrator controls')
  }
})
