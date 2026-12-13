// pnpm --filter api exec node --test test/integration/security-inventory.real.cjs
// Use an idle integration stack with a clear login rate-limit window.
const assert = require('node:assert/strict')
const { createHmac, randomBytes } = require('node:crypto')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { openBrowser, BrowserTestError } = require('./chrome.cjs')
const { apiDirectory, apiOrigin, webOrigin, check, openIntegrationDatabase, readProfile, request, verifiedWrite } = require('./target.cjs')

process.env.TS_NODE_PROJECT = path.resolve(apiDirectory, 'tsconfig.json')
require('ts-node/register/transpile-only')
const { observeEventContention } = require('../helpers/booking-postgres.ts')

const profile = readProfile('.env.integration-auth.local')
const settings = readProfile('.env.integration.local')
const ownerId = profile.INTEGRATION_USER_ID
const adminId = profile.INTEGRATION_ADMIN_ID
const prefix = 'INT-SAFETY-' + randomBytes(5).toString('hex') + '-'
const syntheticPassword = randomBytes(24).toString('hex')
const unknownEmail = prefix.toLowerCase() + '@example.invalid'
const detailPath = id => '/api/v1/events/' + id
const bookPath = id => '/api/events/' + id + '/book'
const cancelPath = id => '/api/bookings/' + id + '/cancel'
const seatsPath = id => '/api/events/' + id + '/add-seats'
let db, locker, browser, original, ownerToken, adminToken, uncertain

function scenario(name, run) {
  void test(name, { timeout: 45_000 }, async () => {
    try { await run() } catch (error) {
      if (error?.code === 'ERR_ASSERTION' || error instanceof BrowserTestError) throw error
      throw Error('Integration scenario did not complete: ' + name)
    }
  })
}

async function snapshot() {
  const [users, events, bookings] = await Promise.all([
    db.user.findMany({ select: { id: true, role: true }, orderBy: { id: 'asc' } }),
    db.event.findMany({ orderBy: { id: 'asc' } }),
    db.booking.findMany({ orderBy: { id: 'asc' } }),
  ])
  return { users, events, bookings }
}

async function seed(key, totalSeats, name = 'Synthetic safety fixture ' + key) {
  const response = await request('/api/events', 'POST', {
    eventCode: prefix + key, name, venue: 'Integration Hall', category: 'Music', description: '',
    eventDate: new Date(Date.now() + 30 * 86_400_000).toISOString(), ticketPrice: 19.99, totalSeats,
  }, adminToken)
  assert.equal(response.status, 201, 'Create isolated event')
  const event = await response.json()
  check(event.eventCode === prefix + key, 'Wrong fixture event')
  return event
}
function book(event, tickets, token = ownerToken) { return request(bookPath(event.id), 'POST', { tickets }, token) }
function cancel(id, token = ownerToken) { return request(cancelPath(id), 'POST', undefined, token) }
function event(id) { return db.event.findUniqueOrThrow({ where: { id } }) }
function rows(id) { return db.booking.findMany({ where: { eventId: id } }) }

async function inventory(target, total, available) {
  const current = await event(target.id)
  const bookings = await rows(target.id)
  const occupied = bookings.filter(row => row.status === 'CONFIRMED').reduce((sum, row) => sum + row.quantity, 0)
  assert.deepEqual([current.totalSeats, current.availableSeats, occupied], [total, available, total - available])
  return bookings
}

async function compete(target, start, expected) {
  const { results, waitingPids } = await observeEventContention(db, locker, target.id, start)
  check(new Set(waitingPids).size === 2, 'Two independent PostgreSQL waiters were not observed')
  assert.deepEqual(results.map(item => item.status).sort((a, b) => a - b), expected)
  return results
}

function clientVisible(text) {
  return browser.until(() => browser.evaluate('document.querySelector("main")?.innerText.includes(' +
    JSON.stringify(text) + ')'), 'Expected browser state: ' + text)
}

function browserButton(label, root = 'main') {
  return '[...document.querySelectorAll(' + JSON.stringify(root + ' button') +
    ')].find(node=>node.textContent.trim()===' + JSON.stringify(label) + ')'
}

function clickButton(label, root) { return browser.evaluate(browserButton(label, root) + '.click()') }

function move(path) {
  return browser.evaluate('history.pushState(history.state,"",' + JSON.stringify(path) +
    ');dispatchEvent(new PopStateEvent("popstate",{state:history.state}))')
}

function matching(from, path, verb) {
  return browser.network.slice(from).filter(item => new URL(item.url).pathname === path && item.verb === verb)
}

async function exchange(from, path, verb, status, bearer) {
  let record
  await browser.until(async () => {
    record = matching(from, path, verb).find(item => item.finished)
    return Boolean(record)
  }, 'No completed browser response for ' + path)
  assert.equal(record.status, status)
  assert.equal(record.bearer, bearer)
  return record
}

async function browserDetail(target) {
  const from = browser.network.length
  await move('/events/' + target.id)
  await exchange(from, detailPath(target.id), 'GET', 200, false)
  await clientVisible(target.name)
  await clientVisible('Book tickets')
}

function expired() {
  const now = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ sub: ownerId, iat: now - 120, exp: now - 60 })
  return unsigned + '.' + createHmac('sha256', settings.JWT_SECRET).update(unsigned).digest('base64url')
}

before(async () => {
  db = await openIntegrationDatabase()
  locker = await openIntegrationDatabase()
  original = await snapshot()
  assert.deepEqual([original.users.length, original.events.length, original.bookings.length], [2, 2, 2])
  check(original.users.some(user => user.id === ownerId && user.role === 'USER') &&
    original.users.some(user => user.id === adminId && user.role === 'ADMIN'), 'Unexpected retained accounts')
  const admin = await request('/api/auth/login', 'POST', {
    email: profile.INTEGRATION_ADMIN_EMAIL, password: profile.INTEGRATION_ADMIN_PASSWORD,
  })
  assert.equal(admin.status, 200)
  const result = await admin.json()
  check(result.id === adminId && result.role === 'ADMIN' && typeof result.accessToken === 'string', 'Unexpected ADMIN identity')
  adminToken = result.accessToken
  browser = await openBrowser()
  await browser.open('/events', 'Customer Login')
  const from = browser.network.length
  const credentials = { email: profile.INTEGRATION_USER_EMAIL, password: profile.INTEGRATION_USER_PASSWORD }
  await browser.evaluate('Object.entries(' + JSON.stringify(credentials) + ').forEach(([key,value])=>{document.querySelector("input[name="+key+"]").value=value});document.querySelector("main form").requestSubmit()')
  const user = await browser.body(await exchange(from, '/api/auth/login', 'POST', 200, false))
  check(user.id === ownerId && user.role === 'USER' && typeof user.accessToken === 'string', 'Unexpected USER identity')
  ownerToken = user.accessToken
  await exchange(from, '/api/events', 'GET', 200, true)
}, { timeout: 35_000 })

after(async () => {
  try {
    if (db && original) {
      const temporary = { eventCode: { startsWith: prefix } }
      await verifiedWrite(db, async tx => {
        await tx.booking.deleteMany({ where: { event: temporary } })
        await tx.event.deleteMany({ where: temporary })
      })
      assert.deepEqual(await snapshot(), original, 'Retained records changed during safety checks')
    }
  } finally {
    await browser?.close()
    await locker?.$disconnect()
    await db?.$disconnect()
  }
})

scenario('live authentication and DTO boundaries reject invalid identity, roles, and protected fields', async () => {
  const [header, payload, signature] = ownerToken.split('.')
  check(signature === createHmac('sha256', settings.JWT_SECRET).update(header + '.' + payload).digest('base64url'), 'Fixture signing key does not match the live API')
  const tampered = header + '.' + payload + '.' + (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1)
  for (const token of [undefined, 'invalid-token', expired(), tampered]) {
    assert.equal((await request('/api/v1/auth/me', 'GET', undefined, token)).status, 401)
  }
  const target = await seed('dto', 3)
  const before = await snapshot()
  assert.equal((await request('/api/events', 'POST', {}, ownerToken)).status, 403)
  const foreign = await cancel(profile.INTEGRATION_CONFIRMED_BOOKING_ID, adminToken)
  assert.equal(foreign.status, 404)
  const registration = await request('/api/auth/register', 'POST', { name: 'Synthetic role test', email: unknownEmail, password: syntheticPassword, role: 'ADMIN' })
  assert.equal(registration.status, 400)
  for (const [key, value] of Object.entries({ userId: adminId, ticketPrice: 0, totalAmount: 0, status: 'CANCELLED', availableSeats: 99 })) {
    const response = await request(bookPath(target.id), 'POST', { tickets: 1, [key]: value }, ownerToken)
    assert.equal(response.status, 400)
    const body = await response.json()
    check(Array.isArray(body.message) && body.message.some(message => message.includes(key)), 'Unknown booking field was not rejected by validation')
  }
  assert.equal((await request(seatsPath(target.id), 'POST', { seats: 1, availableSeats: 99 }, adminToken)).status, 400)
  assert.deepEqual(await snapshot(), before)
})

scenario('SQL-like text remains literal search data and the live CORS allowlist controls browser origins', async () => {
  const name = "O'Brien (synthetic) -- " + prefix
  const target = await seed('literal', 3, name)
  const before = await snapshot()
  const path = '/api/events/search?' + new URLSearchParams({ name })
  const response = await request(path, 'GET', undefined, ownerToken)
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).data.map(({ id }) => id), [target.id])
  assert.deepEqual(await snapshot(), before)
  const allowed = webOrigin
  for (const origin of [allowed, 'http://unapproved.example.invalid']) {
    const response = await fetch(apiOrigin + '/api/events', { method: 'OPTIONS', headers: {
      Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,content-type',
    } })
    assert.equal(response.headers.get('access-control-allow-origin'), origin === allowed ? allowed : null)
    assert.equal(response.headers.get('access-control-allow-credentials'), null)
    if (origin === allowed) {
      assert.equal(response.status, 204)
      assert.deepEqual(response.headers.get('access-control-allow-headers').toLowerCase().split(/,\s*/), ['content-type', 'authorization'])
    } else assert.equal(response.headers.get('access-control-allow-headers'), null)
  }
})

scenario('two synchronized buyers cannot oversell and the winner persists the exact total', async () => {
  const target = await seed('buyers', 3)
  const results = await compete(target, () => [book(target, 2), book(target, 2, adminToken)], [201, 409])
  const [row] = await inventory(target, 3, 1)
  assert.equal((await rows(target.id)).length, 1)
  assert.deepEqual([row.userId, row.quantity, row.status, row.ticketPrice.toFixed(2), row.totalAmount.toFixed(2)],
    [results[0].status === 201 ? ownerId : adminId, 2, 'CONFIRMED', '19.99', '39.98'])
})

scenario('two synchronized cancellations restore seats once', async () => {
  const target = await seed('cancellations', 4)
  const purchase = await book(target, 2)
  assert.equal(purchase.status, 201)
  const { id } = await purchase.json()
  await compete(target, () => [cancel(id), cancel(id)], [200, 409])
  const changes = await inventory(target, 4, 4)
  assert.deepEqual(changes.map(row => [row.id, row.status, row.quantity]), [[id, 'CANCELLED', 2]])
})

scenario('synchronized booking and seat addition preserve both writes', async () => {
  const target = await seed('seat-addition', 4)
  await compete(target, () => [book(target, 2), request(seatsPath(target.id), 'POST', { seats: 3 }, adminToken)], [200, 201])
  assert.deepEqual((await inventory(target, 7, 5)).map(row => [row.userId, row.quantity, row.status]), [[ownerId, 2, 'CONFIRMED']])
})

scenario('synchronized purchase and cancellation preserve occupied-seat calculations', async () => {
  const target = await seed('booking-cancellation', 5)
  const purchase = await book(target, 2)
  assert.equal(purchase.status, 201)
  const { id } = await purchase.json()
  await compete(target, () => [book(target, 2, adminToken), cancel(id)], [200, 201])
  const persisted = await inventory(target, 5, 3)
  assert.equal(persisted.length, 2)
  check(persisted.every(row => row.quantity === 2 && row.totalAmount.toFixed(2) === '39.98'), 'Incorrect monetary or quantity state')
  assert.equal(persisted.find(row => row.userId === ownerId)?.status, 'CANCELLED')
  assert.equal(persisted.find(row => row.userId === adminId)?.status, 'CONFIRMED')
})

scenario('real read failure recovers and a committed booking with a lost response requires history verification', async () => {
  const target = await seed('lost-booking', 3)
  const read = await browser.holdResponse(detailPath(target.id), 'GET')
  try {
    await move('/events/' + target.id)
    await read.wait()
  } finally {
    await read.release({ disconnect: true })
  }
  await clientVisible('Could not load event details.')
  const retry = browser.network.length
  await clickButton('Try again')
  await exchange(retry, detailPath(target.id), 'GET', 200, false)
  await clientVisible('3 seats available')
  const from = browser.network.length
  const purchase = await browser.holdResponse(bookPath(target.id), 'POST')
  try {
    await clickButton('Book tickets')
    await purchase.wait()
    const persisted = await inventory(target, 3, 2)
    assert.equal(persisted.length, 1)
    uncertain = { target, booking: persisted[0] }
  } finally {
    await purchase.release({ disconnect: true })
  }
  await clientVisible('Could not confirm the booking outcome. Check My Bookings before trying again.')
  check(await browser.evaluate(browserButton('Book tickets') + '.disabled'), 'An uncertain purchase could be repeated in the active form')
  check(!await browser.evaluate('document.querySelector("main").innerText.includes("Booking confirmed")'), 'Browser showed false confirmation')
  assert.equal(matching(from, bookPath(target.id), 'POST').length, 1)
})

scenario('uncertain cancellation shows no false success and refresh reconciles the committed row without retry', async () => {
  const { target, booking } = uncertain
  const fromHistory = browser.network.length
  await browser.evaluate('document.querySelector("main a[href=\\"/bookings\\"]").click()')
  await exchange(fromHistory, '/api/bookings/me', 'GET', 200, true)
  await clientVisible(booking.bookingCode)
  const selector = '[...document.querySelectorAll("main article")].find(card=>card.innerText.includes(' + JSON.stringify(booking.bookingCode) + '))'
  await browser.evaluate(selector + '.querySelector("button").click()')
  const fromCancel = browser.network.length
  const operation = await browser.holdResponse(cancelPath(booking.id), 'POST')
  try {
    await clickButton('Confirm cancellation', 'dialog')
    await operation.wait()
    const [row] = await inventory(target, 3, 3)
    assert.equal(row.status, 'CANCELLED')
  } finally {
    await operation.release({ disconnect: true })
  }
  await clientVisible('Could not confirm cancellation. Refresh booking history before trying again.')
  check(!await browser.evaluate('document.querySelector("main").innerText.includes("Booking cancelled.")'), 'Browser showed false cancellation success')
  check(await browser.evaluate(selector + '.querySelector("button").disabled'), 'Uncertain cancellation remained enabled')
  const fromRefresh = browser.network.length
  await clickButton('Refresh history')
  await exchange(fromRefresh, '/api/bookings/me', 'GET', 200, true)
  await browser.until(() => browser.evaluate(selector + '?.innerText.includes("Cancelled")'), 'Refreshed history did not reconcile cancellation')
  assert.equal(matching(fromCancel, cancelPath(booking.id), 'POST').length, 1)
})

scenario('successful purchase remains confirmed when its inventory refresh fails', async () => {
  const target = await seed('failed-refresh', 3)
  await browserDetail(target)
  const from = browser.network.length
  const refresh = await browser.holdResponse(detailPath(target.id), 'GET')
  let result
  try {
    await clickButton('Book tickets')
    await refresh.wait()
    result = await browser.body(await exchange(from, bookPath(target.id), 'POST', 201, true))
  } finally {
    await refresh.release({ disconnect: true })
  }
  await clientVisible('Booking confirmed')
  await clientVisible(result.bookingCode)
  await clientVisible('Could not refresh seat availability.')
  const retry = browser.network.length
  await clickButton('Refresh availability')
  await exchange(retry, detailPath(target.id), 'GET', 200, false)
  await clientVisible('2 seats available')
  assert.equal(matching(from, bookPath(target.id), 'POST').length, 1)
  assert.equal((await inventory(target, 3, 2)).length, 1)
})

scenario('live authentication throttles the sixth login and stores only the tab token', async () => {
  assert.equal(settings.AUTH_LOGIN_RATE_LIMIT, '5')
  const before = await snapshot()
  for (const status of [401, 401, 401, 429]) {
    const response = await request('/api/auth/login', 'POST', { email: unknownEmail, password: syntheticPassword })
    assert.equal(response.status, status, 'Run with a clear rate-limit window and no other authentication traffic')
    const body = await response.json()
    assert.equal(body.message, status === 429 ? 'Too many requests' : 'Invalid email or password')
    if (status === 429) assert.match(response.headers.get('retry-after') ?? '', /^[1-9]\d*$/)
  }
  const secrets = [ownerToken, adminToken, settings.JWT_SECRET, settings.DATABASE_URL,
    profile.INTEGRATION_USER_PASSWORD, profile.INTEGRATION_ADMIN_PASSWORD, syntheticPassword]
  const logs = JSON.stringify(browser.messages)
  check(!secrets.some(secret => logs.includes(secret)) && !/\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}/.test(logs), 'Browser diagnostics exposed sensitive data')
  check(await browser.evaluate('localStorage.length===0 && sessionStorage.length===1 && Boolean(sessionStorage.getItem("incubyte.accessToken")) && document.cookie===""'), 'Unexpected browser credential storage')
  assert.deepEqual(await snapshot(), before)
})
