const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { parseEnv } = require('node:util')

const apiDirectory = resolve(__dirname, '../..')
// Match the IPv4 process verified below, even when a development server also listens on ::1.
const apiOrigin = 'http://127.0.0.1:3000'
const webOrigin = 'http://127.0.0.1:5173'
const database = 'event_ticket_booking_integration'
const owner = 'event_ticket_booking_integration_app'

function check(condition, message) {
  assert.equal(Boolean(condition), true, message)
}

function readProfile(name) {
  return parseEnv(readFileSync(resolve(apiDirectory, name), 'utf8'))
}

async function identify(client) {
  const [identity] = await client.$queryRawUnsafe(
    "SELECT current_database() AS db, current_schema() AS schema, host(inet_server_addr()) AS host, inet_server_port() AS port, current_user AS role, current_user=pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()",
  )
  check(identity?.db === database && identity.schema === 'public' && identity.host === '127.0.0.1' &&
    identity.port === 5433 && identity.role === owner && identity.owner, 'Connected integration database identity mismatch')
}

async function verifyRunningTarget(db) {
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

async function openIntegrationDatabase() {
  const settings = readProfile('.env.integration.local')
  check(URL.canParse(settings.DATABASE_URL), 'Malformed isolated database setting')
  const url = new URL(settings.DATABASE_URL)
  check(settings.NODE_ENV === 'development' && url.protocol === 'postgresql:' &&
    url.hostname === '127.0.0.1' && url.port === '5433' && url.pathname === '/' + database &&
    url.search === '?schema=public' && url.username === owner && url.password && !url.hash,
  'Invalid dedicated integration profile')
  process.env.DEBUG = ''
  process.env.RUST_LOG = 'off'
  const { PrismaClient } = require('@prisma/client')
  const db = new PrismaClient({ datasourceUrl: url.href, log: [] })
  try {
    await verifyRunningTarget(db)
  } catch (error) {
    await db.$disconnect()
    if (error?.code === 'ERR_ASSERTION') throw error
    throw Error('Could not verify the live integration database and API binding')
  }
  return db
}

function verifiedWrite(db, write) {
  return db.$transaction(async (tx) => {
    await identify(tx)
    return write(tx)
  })
}

function request(path, method = 'GET', body, token) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = 'Bearer ' + token
  return fetch(apiOrigin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error' })
}

module.exports = { apiDirectory, apiOrigin, webOrigin, check, openIntegrationDatabase, readProfile, request, verifiedWrite }
