// From the repo root: pnpm --filter api exec node --test test/integration/auth.real.cjs
// Run without other auth traffic and allow the configured rate-limit window to clear before rerunning.
// Set INTEGRATION_KEEP_AUTH_FIXTURES=1 to retain one USER and one ADMIN for Phase 7.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHmac, randomBytes } = require('node:crypto')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { after, before, test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')
const { parseEnv } = require('node:util')
const { openBrowser, BrowserTestError } = require('./chrome.cjs')

const apiDirectory = resolve(__dirname, '../..')
process.env.TS_NODE_PROJECT = resolve(apiDirectory, 'tsconfig.json')
process.env.DEBUG = ''
process.env.RUST_LOG = 'off'
require('ts-node/register/transpile-only')
const { PrismaClient } = require('@prisma/client')
const { hashPassword, verifyPassword } = require('../../src/users/password.ts')

const apiOrigin = 'http://localhost:3000'
const database = 'event_ticket_booking_integration'
const owner = 'event_ticket_booking_integration_app'
const settings = parseEnv(readFileSync(resolve(apiDirectory, '.env.integration.local'), 'utf8'))
const keep = process.env.INTEGRATION_KEEP_AUTH_FIXTURES === '1'
const localFixtureFile = resolve(apiDirectory, '.env.integration-auth.local')
const suffix = randomBytes(6).toString('hex')
const fixture = (label) => ({
  name: 'Integration ' + label,
  email: 'phase7-' + label.toLowerCase() + '-' + suffix + '@example.invalid',
  password: randomBytes(24).toString('hex'),
})
const user = fixture('User')
const admin = fixture('Admin')
const temporary = fixture('Revoked')
const missing = fixture('Missing')
const invalid = fixture('Invalid')
const escalation = fixture('Role')
const wrongPassword = randomBytes(24).toString('hex')
const sensitive = [user, admin, temporary, missing, invalid, escalation].map(entry => entry.password).concat(wrongPassword)
const tokens = []
let browser, db, connected, userToken, adminToken, userId, adminId, failed, firstRegistration

function check(condition, message) {
  assert.equal(Boolean(condition), true, message)
}

function scenario(name, verify) {
  test(name, { timeout: 90_000 }, async () => {
    try {
      await verify()
    } catch (error) {
      failed = true
      if (error?.code === 'ERR_ASSERTION' || error instanceof BrowserTestError) throw error
      throw Error('Integration scenario did not complete: ' + name)
    }
  })
}

async function identify(client) {
  const [identity] = await client.$queryRawUnsafe(
    "SELECT current_database() AS db, current_schema() AS schema, host(inet_server_addr()) AS host, inet_server_port() AS port, current_user AS role, current_user=pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()",
  )
  check(identity?.db === database && identity.schema === 'public' && identity.host === '127.0.0.1' &&
    identity.port === 5433 && identity.role === owner && identity.owner, 'Connected integration database identity mismatch')
}

async function verifyRunningTarget() {
  await identify(db)
  const sockets = execFileSync('netstat.exe', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true })
  const listener = sockets.match(/^\s*TCP\s+0\.0\.0\.0:3000\s+\S+\s+LISTENING\s+(\d+)/m)
  check(listener, 'Could not identify the local NestJS listener')
  const ports = new Set([...sockets.matchAll(/^\s*TCP\s+127\.0\.0\.1:(\d+)\s+127\.0\.0\.1:5433\s+ESTABLISHED\s+(\d+)/gm)]
    .filter((match) => match[2] === listener[1]).map((match) => Number(match[1])))
  const clients = await db.$queryRawUnsafe(
    "SELECT client_port AS port FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND client_addr='127.0.0.1'::inet AND pid<>pg_backend_pid()",
  )
  check(ports.size > 0 && [...ports].every((port) => clients.some((client) => client.port === port)), 'API listener is not connected exclusively to the verified integration target on port 5433')
}

function verifiedWrite(write) {
  return db.$transaction(async (tx) => {
    await identify(tx)
    return write(tx)
  })
}

async function provision(entry, role) {
  const password = await hashPassword(entry.password)
  sensitive.push(password)
  return verifiedWrite((tx) => tx.user.create({ data: { name: entry.name, email: entry.email, password, role }, select: { id: true } }))
}

async function response(path, method = 'GET', body, token) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = 'Bearer ' + token
  return fetch(apiOrigin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error' })
}

async function submit(values, path) {
  const marker = browser.network.length
  await browser.evaluate('Object.entries(' + JSON.stringify(values) + ').forEach(([key,value])=>{document.querySelector("input[name="+key+"]").value=value});document.querySelector("main form").requestSubmit()')
  let record
  await browser.until(async () => {
    record = browser.network.slice(marker).find((item) => item.verb === 'POST' && item.url === apiOrigin + path && item.finished)
    return Boolean(record)
  }, 'Browser POST did not finish: ' + path)
  return record
}

function heading(value) {
  return browser.until(() => browser.evaluate('document.querySelector("main h1")?.textContent === ' + JSON.stringify(value)), 'Expected heading: ' + value)
}

function feedback(value) {
  return browser.until(() => browser.evaluate('document.querySelector("[role=alert]")?.textContent.includes(' + JSON.stringify(value) + ')'), 'Expected safe form feedback')
}

function click(selector) {
  return browser.evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
}

async function waitForAuthRead(marker, path, status) {
  await browser.until(async () => browser.network.slice(marker).some((entry) => entry.url === apiOrigin + path && entry.verb === 'GET' && entry.status === status && entry.bearer),
    'Expected authenticated GET ' + path + ' with HTTP ' + status)
}

function noPassword(body) {
  check(body && !Object.keys(body).some((key) => /password|hash/i.test(key)), 'Authentication response contains a password field')
  const json = JSON.stringify(body)
  check(!sensitive.some((value) => json.includes(value)), 'Authentication response contains sensitive text')
}

async function login(entry) {
  const { email, password } = entry
  const record = await submit({ email, password }, '/api/auth/login')
  assert.equal(record.status, 200, 'Browser login status')
  const body = await browser.body(record)
  noPassword(body)
  check(body.email === email && typeof body.id === 'string' && typeof body.name === 'string' &&
    typeof body.createdAt === 'string' && typeof body.accessToken === 'string' && body.accessToken.split('.').length === 3,
  'Unexpected flat login response contract')
  tokens.push(body.accessToken)
  return body
}

function expiredToken(id) {
  const now = Math.floor(Date.now() / 1000)
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ sub: id, iat: now - 120, exp: now - 60 })
  return unsigned + '.' + createHmac('sha256', settings.JWT_SECRET).update(unsigned).digest('base64url')
}

before(async () => {
  check(URL.canParse(settings.DATABASE_URL), 'Malformed isolated database setting')
  const url = new URL(settings.DATABASE_URL)
  check(settings.NODE_ENV === 'development' && url.protocol === 'postgresql:' &&
    url.hostname === '127.0.0.1' && url.port === '5433' && url.pathname === '/' + database &&
    url.search === '?schema=public' && url.username === owner && url.password && !url.hash,
  'Invalid dedicated integration profile')
  check(Buffer.byteLength(settings.JWT_SECRET ?? '', 'utf8') >= 32, 'Missing integration signing configuration')
  sensitive.push(settings.DATABASE_URL, decodeURIComponent(url.password), settings.JWT_SECRET)
  if (keep) {
    check(!existsSync(localFixtureFile), 'Retained fixture profile already exists. Rerun without retention.')
    execFileSync('git', ['check-ignore', '-q', '.env.integration-auth.local'], { cwd: apiDirectory, windowsHide: true })
  }
  db = new PrismaClient({ datasourceUrl: url.href, log: [] })
  try {
    await verifyRunningTarget()
  } catch (error) {
    if (error?.code === 'ERR_ASSERTION') throw error
    throw Error('Could not verify the live integration database and API binding')
  }
  connected = true
  browser = await openBrowser()
}, { timeout: 30_000 })

after(async () => {
  try {
    if (connected) {
      const preserve = keep && !failed && userId && adminId
      await verifiedWrite((tx) => tx.user.deleteMany({
        where: { email: { in: preserve ? [temporary.email] : [user.email, admin.email, temporary.email] } },
      }))
      if (preserve) {
        const saved = [
          'INTEGRATION_USER_EMAIL=' + user.email, 'INTEGRATION_USER_PASSWORD=' + user.password, 'INTEGRATION_USER_ID=' + userId,
          'INTEGRATION_ADMIN_EMAIL=' + admin.email, 'INTEGRATION_ADMIN_PASSWORD=' + admin.password, 'INTEGRATION_ADMIN_ID=' + adminId,
        ]
        writeFileSync(localFixtureFile, saved.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
        console.log('Retained synthetic USER ' + userId + ' and ADMIN ' + adminId + '; credentials are in the ignored local fixture profile.')
      }
    }
  } catch {
    throw Error('Integration fixture cleanup or retention failed')
  } finally {
    await browser?.close()
    await db?.$disconnect()
  }
})

scenario('anonymous API and browser routes require authentication', async () => {
  assert.equal((await response('/api/bookings/me')).status, 401)
  await browser.open('/bookings/?source=integration#history', 'Log in')
  check(await browser.evaluate('Function.prototype.toString.call(fetch).includes("[native code]")'), 'Browser Fetch is not native')
})

scenario('browser registration returns 201, creates a hashed USER, and stays signed out', async () => {
  await browser.open('/register', 'Create account')
  await browser.evaluate('document.querySelector("[name=email]").value="bad";document.querySelector("main form").requestSubmit()')
  await browser.until(() => browser.evaluate('document.querySelector("[name=email]").getAttribute("aria-invalid")==="true"'), 'Invalid registration not blocked in the UI')
  check(!browser.network.some(({ verb, url }) => verb === 'POST' && url.endsWith('/register')), 'Invalid registration was sent')
  const record = await submit(user, '/api/auth/register')
  firstRegistration = Date.now()
  assert.equal(record.status, 201, 'Registration status')
  const stored = await db.user.findUnique({ where: { email: user.email } })
  if (stored?.password) sensitive.push(stored.password)
  const body = await browser.body(record)
  noPassword(body)
  check(stored?.role === 'USER' && stored.name === user.name && body.id === stored.id && body.role === 'USER' && !('accessToken' in body), 'Registered user or response was not a regular user')
  check(stored.password !== user.password && /^\$2[ab]\$12\$/.test(stored.password) && await verifyPassword(user.password, stored.password), 'Registered password was not hashed using the existing convention')
  userId = stored.id
  await heading('Log in')
  check(await browser.evaluate('document.querySelector("[role=status]")?.textContent.includes("Your account is ready")'), 'Registration confirmation was not shown')
})

scenario('duplicate browser registration returns 409 and invalid API input returns 400 without another user', async () => {
  await browser.open('/register', 'Create account')
  const duplicate = await submit(user, '/api/auth/register')
  assert.equal(duplicate.status, 409)
  noPassword(await browser.body(duplicate))
  await feedback('already registered')
  const invalidResult = await response('/api/auth/register', 'POST', { ...invalid, password: 'short' })
  assert.equal(invalidResult.status, 400)
  noPassword(await invalidResult.json())
  assert.equal(await db.user.count({ where: { email: user.email } }), 1)
  assert.equal(await db.user.count({ where: { email: invalid.email } }), 0)
})

scenario('wrong passwords and nonexistent accounts return 401 with the same safe browser feedback', async () => {
  await browser.open('/login', 'Log in')
  const wrong = await submit({ email: user.email, password: wrongPassword }, '/api/auth/login')
  assert.equal(wrong.status, 401)
  noPassword(await browser.body(wrong))
  await feedback('Invalid email or password.')
  await browser.open('/login', 'Log in')
  const unknown = await submit({ email: missing.email, password: missing.password }, '/api/auth/login')
  assert.equal(unknown.status, 401)
  noPassword(await browser.body(unknown))
  await feedback('Invalid email or password.')
  assert.equal(await db.user.count({ where: { email: missing.email } }), 0)
})

scenario('real USER login preserves a trailing slash, query, and fragment and sends a Bearer header', async () => {
  const destination = '/bookings/?source=integration#history'
  await browser.open(destination, 'Log in')
  const marker = browser.network.length
  const body = await login(user)
  userToken = body.accessToken
  check(body.role === 'USER' && body.id === userId, 'Login did not return the registered USER')
  await heading('My bookings')
  check(await browser.evaluate('location.pathname+location.search+location.hash === ' + JSON.stringify(destination)), 'Incorrect return destination after login')
  await waitForAuthRead(marker, '/api/bookings/me', 200)
  const valid = await response('/api/v1/auth/me', 'GET', undefined, userToken)
  assert.equal(valid.status, 200)
  const identity = await valid.json()
  noPassword(identity)
  check(identity.id === userId, 'Valid JWT did not identify the registered user')
})

scenario('invalid and expired JWTs return 401 and USER admin operations return 403 without ending the session', async () => {
  assert.equal((await response('/api/v1/auth/me', 'GET', undefined, 'invalid-token')).status, 401)
  const [header, payload, signature] = userToken.split('.')
  check(signature === createHmac('sha256', settings.JWT_SECRET).update(header + '.' + payload).digest('base64url'),
    'Integration signing configuration did not match the running API')
  assert.equal((await response('/api/v1/auth/me', 'GET', undefined, expiredToken(userId))).status, 401)
  assert.equal((await response('/api/v1/admin/me', 'GET', undefined, userToken)).status, 403)
  const deniedWrite = await browser.evaluate('fetch("http://localhost:3000/api/events", {method:"POST", headers:{"Content-Type":"application/json", Authorization:' +
    JSON.stringify('Bearer ' + userToken) + '}, body:"{}"}).then(r=>r.status)')
  assert.equal(deniedWrite, 403)
  await browser.evaluate('history.pushState(history.state, "", "/admin"); dispatchEvent(new PopStateEvent("popstate", {state:history.state}))')
  await heading('Access denied')
  await click('nav[aria-label="Primary navigation"] a[href="/events"]')
  await heading('Events')
  const marker = browser.network.length
  await click('nav[aria-label="Primary navigation"] a[href="/bookings"]')
  await heading('My bookings')
  await waitForAuthRead(marker, '/api/bookings/me', 200)
  check(await browser.evaluate('!document.querySelector(\'nav[aria-label="Primary navigation"] a[href="/admin"]\')'), 'USER admin navigation is exposed')
  await browser.evaluate('[...document.querySelectorAll(\'nav[aria-label="Primary navigation"] button\')].find(b=>b.textContent==="Log out").click()')
  await heading('Log in')
  await browser.open('/events', 'Log in')
  assert.equal((await response('/api/v1/auth/me')).status, 401)
})

scenario('unsafe return falls back and a real protected 401 clears a revoked USER session', async () => {
  await provision(temporary, 'USER')
  await browser.open('/login', 'Log in', { from: '//unapproved.example.invalid/path' })
  const body = await login(temporary)
  await heading('Events')
  check(await browser.evaluate('location.origin==="http://localhost:5173" && location.pathname==="/events"'), 'Unsafe return escaped the approved destination')
  const marker = browser.network.length
  await verifiedWrite((tx) => tx.user.delete({ where: { id: body.id, email: temporary.email }, select: { id: true } }))
  await click('nav[aria-label="Primary navigation"] a[href="/bookings"]')
  await waitForAuthRead(marker, '/api/bookings/me', 401)
  await heading('Log in')
  check(await browser.evaluate('!document.querySelector(\'nav[aria-label="Primary navigation"] a[href="/bookings"]\')'), 'Revoked session still exposes authenticated navigation')
})

scenario('ADMIN can sign in and access guarded routes while JWT storage stays ephemeral', async () => {
  const result = await provision(admin, 'ADMIN')
  adminId = result.id
  const stored = await db.user.findUnique({ where: { id: adminId } })
  check(stored?.role === 'ADMIN' && /^\$2[ab]\$12\$/.test(stored.password) && await verifyPassword(admin.password, stored.password), 'ADMIN fixture role or hashing is incorrect')
  await browser.open('/admin', 'Log in')
  const body = await login(admin)
  adminToken = body.accessToken
  check(body.role === 'ADMIN' && body.id === adminId, 'Incorrect admin login role')
  await heading('Admin dashboard')
  const identity = await response('/api/v1/admin/me', 'GET', undefined, adminToken)
  assert.equal(identity.status, 200)
  const payload = await identity.json()
  noPassword(payload)
  check(payload.id === adminId && payload.role === 'ADMIN', 'Admin check did not identify the fixture')
  check(await browser.evaluate('Boolean(document.querySelector(\'nav[aria-label="Primary navigation"] a[href="/admin"]\'))'), 'ADMIN link missing')
  await click('main a[href="/admin/events/new"]')
  await heading('Create event')
  check(await browser.evaluate('localStorage.length===0 && sessionStorage.length===0 && document.cookie===""'), 'Unexpected browser credential storage')
  await browser.open('/admin', 'Log in')
})

scenario('public registration cannot assign ADMIN and the browser did not log credentials or tokens', async () => {
  if (firstRegistration) {
    await delay(Math.max(0, firstRegistration + Number(settings.AUTH_RATE_LIMIT_WINDOW_SECONDS) * 1000 + 500 - Date.now()))
  }
  const candidate = await response('/api/auth/register', 'POST', { ...escalation, role: 'ADMIN' })
  assert.equal(candidate.status, 400)
  noPassword(await candidate.json())
  assert.equal(await db.user.count({ where: { email: escalation.email } }), 0)
  assert.equal(await db.user.count({ where: { email: temporary.email } }), 0)
  check(!browser.messages.some((message) => message.method === 'Runtime.exceptionThrown' ||
    (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')), 'Unexpected browser application error')
  const logs = JSON.stringify(browser.messages)
  check(![...sensitive, ...tokens].some((value) => logs.includes(value)), 'Sensitive authentication data appeared in browser diagnostics')
})
