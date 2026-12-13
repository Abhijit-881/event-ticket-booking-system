// pnpm --filter api exec node --test test/integration/discovery-booking.real.cjs
// Set INTEGRATION_KEEP_BOOKING_FIXTURE=1 once to leave the confirmed purchase for Task 7.4.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { randomBytes, randomUUID } = require('node:crypto')
const { appendFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { after, before, test } = require('node:test')
const { openBrowser, BrowserTestError } = require('./chrome.cjs')
const { apiDirectory, apiOrigin, check, openIntegrationDatabase, readProfile, request, verifiedWrite } = require('./target.cjs')

const profileName = '.env.integration-auth.local'
const profile = readProfile(profileName)
const keep = process.env.INTEGRATION_KEEP_BOOKING_FIXTURE === '1'
const run = randomBytes(5).toString('hex')
const prefix = 'INT-' + run + '-'
const year = new Date().getUTCFullYear() + 2
const day = year + '-05-18'
const pastDay = (year - 4) + '-05-18'
const missing = randomUUID()
const fixtures = {}
const selectors = {
  headings: '[...document.querySelectorAll("main article h2")].map(element=>element.textContent)',
  tickets: 'input[name=tickets]',
}
const dateFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
})
const cardDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
})
let browser, db, adminToken, userToken, failed, confirmed
const retainedId = profile.INTEGRATION_BOOKING_EVENT_ID
const retained = [
  { eventId: retainedId, bookingId: profile.INTEGRATION_BOOKING_ID,
    status: profile.INTEGRATION_CANCELLED_BOOKING_ID === profile.INTEGRATION_BOOKING_ID ? 'CANCELLED' : 'CONFIRMED' },
  { eventId: profile.INTEGRATION_CONFIRMED_EVENT_ID, bookingId: profile.INTEGRATION_CONFIRMED_BOOKING_ID, status: 'CONFIRMED' },
].filter(({ eventId, bookingId }) => eventId || bookingId)

function scenario(name, runScenario) {
  void test(name, { timeout: 30_000 }, async () => {
    try { await runScenario() } catch (error) {
      failed = true
      if (error?.code === 'ERR_ASSERTION' || error instanceof BrowserTestError) throw error
      throw Error('Integration scenario did not complete: ' + name)
    }
  })
}

async function createEvent(key, overrides) {
  const event = {
    eventCode: prefix + key, name: 'Integration ' + run + ' ' + key,
    description: 'Synthetic event detail ' + run, venue: 'Studio ' + run,
    category: 'Workshop', ticketPrice: 38.5, totalSeats: 4, eventDate: year + '-05-20T12:00:00Z',
    ...overrides,
  }
  const response = await request('/api/events', 'POST', event, adminToken)
  assert.equal(response.status, 201, 'ADMIN fixture creation')
  const created = await response.json()
  check(created.eventCode === event.eventCode && created.availableSeats === event.totalSeats, 'Unexpected event fixture response')
  return created
}

function book(id, tickets, accessToken) {
  return request('/api/events/' + id + '/book', 'POST', { tickets }, accessToken)
}

function eventHref(id) { return '/events/' + id }
function detailPath(id) { return '/api/v1/events/' + id }
function bookPath(id) { return '/api/events/' + id + '/book' }
function marker() { return browser.network.length }

async function exchange(from, path, verb, status, bearer) {
  let item
  await browser.until(async () => {
    item = browser.network.slice(from).find((entry) =>
      entry.verb === verb && entry.url.startsWith(apiOrigin) && new URL(entry.url).pathname === path && entry.finished)
    return Boolean(item)
  }, 'No completed browser ' + verb + ' ' + path)
  assert.equal(item.status, status, verb + ' ' + path)
  if (bearer !== undefined) assert.equal(item.bearer, bearer, 'Browser Bearer header')
  return item
}

function loginForm() {
  const login = { email: profile.INTEGRATION_USER_EMAIL, password: profile.INTEGRATION_USER_PASSWORD }
  return browser.evaluate('Object.entries(' + JSON.stringify(login) + ').forEach(([key,value])=>{document.querySelector("input[name="+key+"]").value=value});document.querySelector("main form").requestSubmit()')
}

function evaluate(expression) { return browser.evaluate(expression) }
function textVisible(text) {
  return browser.until(() => evaluate('document.querySelector("main")?.innerText.includes(' + JSON.stringify(text) + ')'), 'Expected text: ' + text)
}
function click(selector) { return evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()') }
function button(label) {
  return '[...document.querySelectorAll("main button")].find(element=>element.textContent.trim()===' + JSON.stringify(label) + ')'
}

async function validateCards(body, expectedIds) {
  assert.deepEqual(body.data.map(({ id }) => id), expectedIds)
  const names = body.data.map(({ name }) => name)
  await browser.until(async () => JSON.stringify(await evaluate(selectors.headings)) === JSON.stringify(names), 'Rendered event cards differ from API order')
}

async function filter(filters, ids) {
  const from = marker()
  await evaluate('(()=>{const form=document.querySelector("main form");const filters=' + JSON.stringify(filters) +
    ';form.querySelectorAll("input").forEach(input=>{input.value=filters[input.name]??""});form.requestSubmit()})()')
  const result = await exchange(from, '/api/events/search', 'GET', 200, true)
  const url = new URL(result.url)
  for (const [key, value] of Object.entries(filters)) assert.equal(url.searchParams.get(key), value)
  await validateCards(await browser.body(result), ids)
  return url.search
}

async function clearFilters() {
  const from = marker()
  await evaluate(button('Clear filters') + '.click()')
  const result = await exchange(from, '/api/events', 'GET', 200, true)
  await validateCards(await browser.body(result), upcoming().slice(0, 20).map(event => event.id))
}

const eventOrder = (a, b) => a.eventDate.localeCompare(b.eventDate) || a.id.localeCompare(b.id)
const upcoming = () => fixtures.future.filter(event => Date.parse(event.eventDate) > Date.now()).sort(eventOrder)

async function details(event) {
  const from = marker()
  await click('main a[href="' + eventHref(event.id) + '"]')
  const record = await exchange(from, detailPath(event.id), 'GET', 200, false)
  await textVisible(event.name)
  return browser.body(record)
}

async function back() {
  const from = marker()
  await click('main a[href="/events"]')
  const result = await exchange(from, '/api/events', 'GET', 200, true)
  await validateCards(await browser.body(result), upcoming().slice(0, 20).map(event => event.id))
}

async function quantity(value) {
  await evaluate('(()=>{const input=document.querySelector(' + JSON.stringify(selectors.tickets) +
    ');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,' + JSON.stringify(String(value)) +
    ');input.dispatchEvent(new Event("input",{bubbles:true}))})()')
}

function inventorySnapshot() {
  return db.event.findMany({ where: { eventCode: { startsWith: prefix } }, orderBy: { id: 'asc' },
    select: { id: true, availableSeats: true, totalSeats: true, _count: { select: { bookings: true } } } })
}

before(async () => {
  check(!keep || retained.length === 0, 'A booking fixture is already retained. Rerun without retention.')
  if (keep) execFileSync('git', ['check-ignore', '-q', profileName], { cwd: apiDirectory, windowsHide: true })
  db = await openIntegrationDatabase()
  const accounts = await db.user.findMany({ select: { id: true, role: true, email: true } })
  check(accounts.length === 2 && accounts.some(user => user.id === profile.INTEGRATION_USER_ID && user.role === 'USER' && user.email === profile.INTEGRATION_USER_EMAIL) &&
    accounts.some(user => user.id === profile.INTEGRATION_ADMIN_ID && user.role === 'ADMIN' && user.email === profile.INTEGRATION_ADMIN_EMAIL), 'Expected the two Task 7.2 accounts')
  const expectedExisting = retained.length
  assert.equal(await db.event.count(), expectedExisting, 'Unexpected pre-existing integration event')
  assert.equal(await db.booking.count(), expectedExisting, 'Unexpected pre-existing integration booking')
  for (const fixture of retained) {
    check(fixture.bookingId && fixture.eventId, 'Incomplete retained fixture identifiers')
    const previous = await db.booking.findUnique({ where: { id: fixture.bookingId } })
    check(previous?.eventId === fixture.eventId && previous.status === fixture.status &&
      previous.userId === profile.INTEGRATION_USER_ID, 'Existing retained fixture does not match the profile')
  }
  const login = await request('/api/auth/login', 'POST', { email: profile.INTEGRATION_ADMIN_EMAIL, password: profile.INTEGRATION_ADMIN_PASSWORD })
  assert.equal(login.status, 200, 'ADMIN fixture login')
  const identity = await login.json()
  check(identity.role === 'ADMIN' && identity.id === profile.INTEGRATION_ADMIN_ID && typeof identity.accessToken === 'string', 'Incorrect ADMIN login')
  adminToken = identity.accessToken

  fixtures.primary = await createEvent('concert', {
    name: 'Concert & Keys ' + run, venue: 'Hall + Stage ' + run, category: 'Music',
    eventDate: day + 'T05:30:00.000+05:30', totalSeats: 10, ticketPrice: 199.99,
  })
  fixtures.boundary = await createEvent('matinee', {
    category: 'Music', eventDate: day + 'T23:59:59.999Z', ticketPrice: 200, totalSeats: 5,
  })
  fixtures.sold = await createEvent('sold', { totalSeats: 1, eventDate: year + '-05-19T10:00:00Z' })
  fixtures.limited = await createEvent('limited', { totalSeats: 3, eventDate: year + '-05-19T11:00:00Z' })
  const filler = await Promise.allSettled(Array.from({ length: 17 }, (_, index) =>
    createEvent('page-' + index, { eventDate: year + '-05-20T' + String(index).padStart(2, '0') + ':00:00Z' })))
  check(filler.every(result => result.status === 'fulfilled'), 'Could not create all pagination fixtures')
  fixtures.future = [fixtures.primary, fixtures.boundary, fixtures.sold, fixtures.limited, ...filler.map(result => result.value)]
  for (const { eventId } of retained) {
    const row = await db.event.findUniqueOrThrow({ where: { id: eventId } })
    fixtures.future.push({ ...row, eventDate: row.eventDate.toISOString() })
  }
  assert.equal((await book(fixtures.sold.id, 1, adminToken)).status, 201, 'Prepare a sold-out event through booking API')
  fixtures.past = await verifiedWrite(db, tx => tx.event.create({ data: {
    eventCode: prefix + 'past', name: 'Past ' + run, venue: 'Archive', category: 'Archive', description: '',
    eventDate: new Date(pastDay + 'T12:00:00Z'), ticketPrice: 45, totalSeats: 2,
  } }))
  browser = await openBrowser()
}, { timeout: 40_000 })

after(async () => {
  try {
    if (db) {
      const retain = keep && !failed && confirmed
      const remove = { eventCode: { startsWith: prefix }, ...(retain ? { id: { not: fixtures.primary.id } } : {}) }
      await verifiedWrite(db, async tx => {
        await tx.booking.deleteMany({ where: { event: remove } })
        await tx.event.deleteMany({ where: remove })
      })
      if (retain) {
        appendFileSync(resolve(apiDirectory, profileName), '\n' + [
          'INTEGRATION_BOOKING_EVENT_ID=' + fixtures.primary.id, 'INTEGRATION_BOOKING_ID=' + confirmed.id,
          'INTEGRATION_BOOKING_CODE=' + confirmed.bookingCode, 'INTEGRATION_BOOKING_QUANTITY=3',
          'INTEGRATION_BOOKING_TOTAL=599.97', 'INTEGRATION_EVENT_TOTAL_SEATS=10', 'INTEGRATION_EVENT_AVAILABLE_SEATS=7',
        ].join('\n') + '\n')
        console.log('Retained event ' + fixtures.primary.id + ' and confirmed booking ' + confirmed.id + ' with inventory 7/10.')
      }
    }
  } catch {
    throw Error('Could not reconcile integration event fixtures')
  } finally {
    await browser?.close()
    await db?.$disconnect()
  }
})

scenario('signed-in browser shows real upcoming event loading, persisted cards, and both pages', async () => {
  await browser.open('/events', 'Customer Login')
  check(await evaluate('Function.prototype.toString.call(fetch).includes("[native code]")'), 'Browser Fetch is not native')
  const from = marker()
  const hold = await browser.holdResponse('/api/events?*', 'GET')
  try {
    await loginForm()
    const login = await exchange(from, '/api/auth/login', 'POST', 200, false)
    const user = await browser.body(login)
    check(user.id === profile.INTEGRATION_USER_ID && user.role === 'USER' && typeof user.accessToken === 'string', 'Wrong browser fixture identity')
    userToken = user.accessToken
    await hold.wait()
    await textVisible('Loading events')
  } finally {
    await hold.release()
  }

  const result = await exchange(from, '/api/events', 'GET', 200, true)
  const body = await browser.body(result)
  const ids = upcoming().map(event => event.id)
  assert.deepEqual(body.meta, { total: ids.length, page: 1, limit: 20, totalPages: 2 })
  await validateCards(body, ids.slice(0, 20))
  check(!body.data.some(event => event.id === fixtures.past.id), 'Past fixture leaked into upcoming listing')
  const primary = await db.event.findUnique({ where: { id: fixtures.primary.id } })
  const api = body.data.find(event => event.id === primary.id)
  assert.deepEqual(
    [api.name, api.venue, api.category, api.eventDate, api.ticketPrice, api.availableSeats],
    [primary.name, primary.venue, primary.category, primary.eventDate.toISOString(), primary.ticketPrice.toFixed(2), 10],
  )
  for (const value of [api.name, api.venue, api.category, '199.99', '10 seats available', cardDateFormat.format(primary.eventDate) + ' IST', 'Sold out']) {
    await textVisible(value)
  }
  const next = marker()
  await evaluate(button('Next') + '.click()')
  const second = await exchange(next, '/api/events', 'GET', 200, true)
  assert.equal(new URL(second.url).searchParams.get('page'), '2')
  await validateCards(await browser.body(second), ids.slice(20))
  await textVisible('Page 2 of 2')
  const previous = marker()
  await evaluate(button('Previous') + '.click()')
  await validateCards(await browser.body(await exchange(previous, '/api/events', 'GET', 200, true)), ids.slice(0, 20))
})

scenario('real discovery filters encode input and use inclusive UTC date and Decimal bounds', async () => {
  const primary = fixtures.primary.id
  const boundary = fixtures.boundary.id
  assert.match(await filter({ name: 'cOnCeRt & kEyS ' + run }, [primary]), /%26/)
  assert.match(await filter({ venue: 'hAlL + sTaGe ' + run }, [primary]), /%2B/)
  const all = [...fixtures.future, { ...fixtures.past, eventDate: fixtures.past.eventDate.toISOString() }].sort(eventOrder)
  const ids = predicate => all.filter(predicate).slice(0, 20).map(({ id }) => id)
  await filter({ category: 'Music' }, ids(event => event.category === 'Music'))
  await filter({ startDate: year + '-05-19' }, ids(event => event.eventDate.slice(0, 10) > day))
  await filter({ endDate: day }, ids(event => event.eventDate.slice(0, 10) <= day))
  await filter({ minPrice: '199.99' }, ids(event => Number(event.ticketPrice) >= 199.99))
  await filter({ maxPrice: '199.99' }, ids(event => Number(event.ticketPrice) <= 199.99))
  const bounds = ids(event => event.eventDate.startsWith(day) && Number(event.ticketPrice) >= 199.99 && Number(event.ticketPrice) <= 200)
  await filter({ startDate: day, endDate: day, minPrice: '199.99', maxPrice: '200' }, bounds)
  check(bounds.includes(primary) && bounds.includes(boundary), 'UTC endpoints absent from boundary fixtures')
  await filter({ name: 'Concert & Keys ' + run, venue: 'Hall + Stage ' + run, category: 'Music',
    startDate: day, endDate: day, minPrice: '199.99', maxPrice: '199.99' }, [primary])
  await filter({ name: 'No match ' + run }, [])
  await textVisible('No events match your filters')
  await clearFilters()
})

scenario('sold-out and past event details disable booking while the primary detail shows exact fields', async () => {
  const sold = await details(fixtures.sold)
  assert.equal(sold.availableSeats, 0)
  await textVisible('Sold out')
  check(await evaluate('!document.querySelector("input[name=tickets]")'), 'Sold-out detail exposes booking input')
  await back()
  await filter({ name: 'Past ' + run, startDate: pastDay, endDate: pastDay }, [fixtures.past.id])
  const past = await details(fixtures.past)
  assert.equal(past.eventDate, fixtures.past.eventDate.toISOString())
  await textVisible('Past event')
  check(await evaluate('!document.querySelector("input[name=tickets]")'), 'Past detail exposes booking input')
  await back()
  const event = await details(fixtures.primary)
  assert.equal(event.ticketPrice, '199.99')
  assert.equal(event.availableSeats, 10)
  assert.equal(event.eventDate, day + 'T00:00:00.000Z')
  for (const value of [event.description, event.venue, event.category, '199.99 per ticket', '10 seats available',
    dateFormat.format(new Date(event.eventDate))]) await textVisible(value)
})

scenario('invalid quantities are blocked in Chrome and rejected API requests leave inventory untouched', async () => {
  const before = await inventorySnapshot()
  const from = marker()
  for (const invalid of [0, -1, 1.5, 11]) {
    await quantity(invalid)
    await textVisible('Enter a whole number within the available seats.')
    check(await evaluate(button('Book tickets') + '.disabled'), 'Invalid quantity left submit enabled')
    await evaluate('document.querySelector("main input[name=tickets]").form.requestSubmit()')
  }
  check(!browser.network.slice(from).some(({ verb, url }) => verb === 'POST' && url.endsWith('/book')), 'Invalid quantity reached the booking API')
  for (const [id, tickets, token, status] of [
    [fixtures.primary.id, 0, userToken, 400], [fixtures.primary.id, -1, userToken, 400],
    [fixtures.primary.id, 1.5, userToken, 400], [fixtures.primary.id, 11, userToken, 409],
    [fixtures.sold.id, 1, userToken, 409], [fixtures.past.id, 1, userToken, 409],
    [missing, 1, userToken, 404], [fixtures.primary.id, 1, undefined, 401],
  ]) assert.equal((await book(id, tickets, token)).status, status)
  assert.deepEqual(await inventorySnapshot(), before)
})

scenario('three-ticket purchase confirms exact amounts, suppresses pending duplicates, and refreshes seats', async () => {
  await quantity(3)
  await textVisible('Estimated total: 599.97')
  const path = bookPath(fixtures.primary.id)
  const from = marker()
  const hold = await browser.holdResponse(path, 'POST')
  try {
    await evaluate(button('Book tickets') + '.click()')
    await hold.wait()
    check(await evaluate(button('Book tickets') + '.disabled'), 'Pending purchase left submit enabled')
    await evaluate(button('Book tickets') + '.click();document.querySelector("main input[name=tickets]").form.requestSubmit()')
  } finally {
    await hold.release()
  }
  const posted = await exchange(from, path, 'POST', 201, true)
  assert.equal(posted.tickets, 3)
  const booking = await browser.body(posted)
  await textVisible('Booking confirmed')
  await textVisible(booking.bookingCode)
  await textVisible('3 tickets')
  await textVisible('Booking total: 599.97')
  await textVisible('7 seats available')
  const fresh = await exchange(from, detailPath(fixtures.primary.id), 'GET', 200, false)
  const refreshed = await browser.body(fresh)
  assert.deepEqual([refreshed.totalSeats, refreshed.availableSeats], [10, 7])
  assert.equal(browser.network.slice(from).filter(item => item.verb === 'POST' && item.url.endsWith('/book')).length, 1)
  assert.equal(await db.booking.count({ where: { eventId: fixtures.primary.id } }), 1)
  const stored = await db.booking.findUnique({ where: { id: booking.id } })
  assert.deepEqual(
    [stored.userId, stored.eventId, stored.status, stored.quantity, stored.ticketPrice.toFixed(2), stored.totalAmount.toFixed(2),
      stored.createdAt.toISOString(), stored.updatedAt.toISOString(), stored.bookingCode],
    [profile.INTEGRATION_USER_ID, fixtures.primary.id, 'CONFIRMED', 3, '199.99', '599.97',
      booking.createdAt, booking.updatedAt, booking.bookingCode],
  )
  assert.deepEqual([booking.quantity, booking.ticketPrice, booking.totalAmount, booking.status], [3, '199.99', '599.97', 'CONFIRMED'])
  check(Date.parse(booking.createdAt) > 0 && Date.parse(booking.updatedAt) >= Date.parse(booking.createdAt), 'Invalid persisted booking timestamps')
  const row = await db.event.findUnique({ where: { id: fixtures.primary.id } })
  assert.deepEqual([row.totalSeats, row.availableSeats], [10, 7])
  confirmed = stored
})

scenario('real stale inventory conflict returns 409 and refreshes without a duplicate purchase', async () => {
  await back()
  const target = fixtures.limited
  const detail = await details(target)
  assert.equal(detail.availableSeats, 3)
  await textVisible('3 seats available')
  assert.equal((await book(target.id, 2, adminToken)).status, 201, 'Consume seats outside the browser session')
  const before = await inventorySnapshot()
  await quantity(2)
  const from = marker()
  await evaluate(button('Book tickets') + '.click()')
  const conflict = await exchange(from, bookPath(target.id), 'POST', 409, true)
  assert.equal(conflict.tickets, 2)
  await textVisible('Event availability changed.')
  await textVisible('1 seats available')
  const fresh = await browser.body(await exchange(from, detailPath(target.id), 'GET', 200, false))
  assert.deepEqual([fresh.totalSeats, fresh.availableSeats], [3, 1])
  assert.deepEqual(await inventorySnapshot(), before)
  assert.equal(await db.booking.count({ where: { eventId: target.id, userId: profile.INTEGRATION_USER_ID } }), 0)
  check((await inventorySnapshot()).every(({ totalSeats, availableSeats }) => availableSeats >= 0 && availableSeats <= totalSeats), 'Event inventory out of bounds')
})

scenario('a nonexistent event shows the public 404 empty state without booking controls', async () => {
  const from = marker()
  await browser.open(eventHref(missing), 'Event details')
  await exchange(from, detailPath(missing), 'GET', 404, false)
  await textVisible('Event not found')
  check(await evaluate('!document.querySelector("input[name=tickets]")'), 'Missing detail exposes booking input')
})
