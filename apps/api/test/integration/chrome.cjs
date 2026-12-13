const { spawn } = require('node:child_process')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { apiOrigin, webOrigin } = require('./target.cjs')

class BrowserTestError extends Error {}

async function openBrowser() {
  const profile = await mkdtemp(join(tmpdir(), 'incubyte-auth-integration-'))
  const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  const exit = new Promise(resolve => {
    chrome.once('error', resolve)
    chrome.once('close', resolve)
  })
  const messages = []
  const network = []
  let socket

  async function close() {
    socket?.close()
    chrome.kill()
    await Promise.race([exit, delay(2000)])
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }

  try {
    let port
    for (let attempt = 0; attempt < 80 && !port; attempt++) {
      port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then(value => value.split('\n')[0], () => undefined)
      if (!port) await delay(100)
    }
    if (!/^\d+$/.test(port ?? '')) throw Error('Chrome DevTools did not start')
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', () => reject(Error('Chrome DevTools websocket failed')), { once: true })
    })
    let nextId = 0
    let onPaused
    const pending = new Map()
    const seen = new Map()
    socket.addEventListener('message', ({ data }) => {
      const { id, method, params, result, error } = JSON.parse(data)
      if (pending.has(id)) {
        const settle = pending.get(id)
        pending.delete(id)
        settle(error ? new Error('Chrome DevTools command failed') : null, result)
      } else if (method === 'Runtime.consoleAPICalled' || method === 'Runtime.exceptionThrown' || method === 'Log.entryAdded') {
        messages.push({ method, params })
      } else if (method === 'Network.requestWillBeSent' && params.request.url.startsWith(apiOrigin + '/')) {
        const { url, method: verb, headers } = params.request
        const bearer = Object.entries(headers).some(([key, value]) => key.toLowerCase() === 'authorization' && /^Bearer \S+$/.test(value))
        const record = { id: params.requestId, url, verb, bearer, hasBody: params.request.hasPostData === true || Boolean(params.request.postData) }
        if (verb === 'POST' && url.endsWith('/book') && params.request.postData) {
          try { record.tickets = JSON.parse(params.request.postData).tickets } catch { /* A malformed body fails the ticket assertion. */ }
        }
        network.push(record)
        seen.set(record.id, record)
      } else if (method === 'Network.responseReceived' && seen.has(params.requestId)) {
        seen.get(params.requestId).status = params.response.status
      } else if (method === 'Network.loadingFinished' && seen.has(params.requestId)) {
        seen.get(params.requestId).finished = true
      } else if (method === 'Network.loadingFailed' && seen.has(params.requestId)) {
        seen.get(params.requestId).failed = true
      } else if (method === 'Fetch.requestPaused') {
        onPaused?.(params)
      }
    })

    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(Error('Chrome DevTools command timed out'))
        }, 5000)
        pending.set(id, (error, value) => {
          clearTimeout(timer)
          if (error) reject(error)
          else resolve(value)
        })
        socket.send(JSON.stringify({ id, method, params }))
      })
    }

    async function evaluate(expression) {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (result.exceptionDetails) throw Error('Browser expression failed')
      return result.result.value
    }

    async function until(check, label) {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await check().catch(() => false)) return
        await delay(50)
      }
      throw new BrowserTestError(label)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Network.enable')
    await send('Log.enable')
    return {
      close, messages, network, evaluate, until,
      setTimezone: timezoneId => send('Emulation.setTimezoneOverride', { timezoneId }),
      setViewport: (width, height) => send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
      }),
      async screenshot() {
        const { data } = await send('Page.captureScreenshot', { format: 'png' })
        return Buffer.from(data, 'base64')
      },
      async open(path, heading, state) {
        await evaluate('window.integrationOldDocument = true')
        await send('Page.navigate', { url: webOrigin + path })
        const ready = '!window.integrationOldDocument && document.querySelector("main h1")?.textContent === ' + JSON.stringify(heading)
        await until(() => evaluate(ready), 'Expected page heading did not render: ' + heading)
        if (state) {
          await evaluate('history.replaceState({...history.state,usr:' + JSON.stringify(state) + '}, ""); window.integrationOldDocument = true')
          await send('Page.reload')
          await until(() => evaluate(ready), 'Expected page heading did not render after reload')
        }
      },
      async reload(heading) {
        await evaluate('window.integrationOldDocument = true')
        await send('Page.reload')
        const ready = '!window.integrationOldDocument && document.querySelector("main h1")?.textContent === ' + JSON.stringify(heading)
        await until(() => evaluate(ready), 'Expected page heading did not render after reload: ' + heading)
      },
      async body(record) {
        const result = await send('Network.getResponseBody', { requestId: record.id })
        return JSON.parse(result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body)
      },
      async holdResponse(path, verb) {
        let paused
        onPaused = (event) => {
          if (event.request.method === verb && !paused) paused = event.requestId
          else void send('Fetch.continueResponse', { requestId: event.requestId }).catch(() => {})
        }
        await send('Fetch.enable', { patterns: [{ urlPattern: apiOrigin + path, requestStage: 'Response' }] })
        return {
          wait: () => until(async () => Boolean(paused), 'Expected real HTTP response was not held'),
          async release({ disconnect = false } = {}) {
            try {
              if (paused) {
                if (disconnect) await send('Fetch.failRequest', { requestId: paused, errorReason: 'ConnectionClosed' })
                else await send('Fetch.continueResponse', { requestId: paused })
              }
            } finally {
              await send('Fetch.disable')
              onPaused = undefined
            }
          },
        }
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}

module.exports = { openBrowser, BrowserTestError }
