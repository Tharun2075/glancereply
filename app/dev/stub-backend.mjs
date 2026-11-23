// Dev stub for the GlanceReply backend: fixed card, in-memory sends. 127.0.0.1:18787 only.
import http from 'node:http'
import net from 'node:net'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.STUB_PORT || 18787)
const HOST = '127.0.0.1'

const free = await new Promise((res) => {
  const s = net.createServer()
  s.once('error', () => res(false))
  s.listen(PORT, HOST, () => s.close(() => res(true)))
})
if (!free) {
  console.log(`[stub] port ${PORT} busy, not starting`)
  process.exit(3)
}

const card = {
  chatId: '1001',
  msgId: 42,
  sender: 'Niteesh',
  gist: 'Wants you to call at 4',
  reasons: ['asks question', 'time today'],
  drafts: [
    { text: 'Yes, 4 works', check: true, ai: true },
    { text: 'Make it 5', check: true, ai: true },
    { text: 'Not today', check: false, ai: true },
  ],
}
const sends = new Map()
let n = 0
const pub = (s) => ({ sendId: s.sendId, chatId: s.chatId, state: s.state, msgId: s.msgId ?? null, sendAt: s.sendAt, takebackUntil: s.takebackUntil })
const wss = new WebSocketServer({ noServer: true })
const push = (o) => wss.clients.forEach((c) => c.readyState === 1 && c.send(JSON.stringify(o)))

const json = (res, code, o) => {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' })
  res.end(JSON.stringify(o))
}
const body = (req) =>
  new Promise((r) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      try { r(JSON.parse(b || '{}')) } catch { r({}) }
    })
  })

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}`)
  if (req.method === 'OPTIONS') return json(res, 204, {})
  if (url.pathname === '/health') return json(res, 200, { ok: true, stub: true })
  if (url.pathname === '/card') return json(res, 200, { card })
  if (url.pathname === '/privacy')
    return json(res, 200, { optInChats: ['1001', '1002'], onlyOptInTextLeavesDevice: true, sentToClaude: 'gist only', models: ['stub'], storesMessageBodies: false, logs: 'no bodies', draftsLabel: 'AI draft', takebackWindowSec: 60, cancelWindowSec: 5 })
  if (req.method === 'POST' && url.pathname === '/send') {
    const b = await body(req)
    const s = { sendId: `s${++n}`, chatId: b.chatId, state: 'queued', sendAt: Date.now() + 5000, takebackUntil: null, msgId: null }
    sends.set(s.sendId, s)
    setTimeout(() => {
      if (s.state !== 'queued') return
      s.state = 'sent'; s.msgId = 99; s.takebackUntil = Date.now() + 60000
      push({ type: 'send', ...pub(s) })
    }, 5000)
    return json(res, 200, pub(s))
  }
  if (req.method === 'POST' && url.pathname === '/cancel') {
    const s = sends.get((await body(req)).sendId)
    if (s?.state === 'queued') { s.state = 'cancelled'; return json(res, 200, { ok: true }) }
    return json(res, 200, { ok: false, state: s?.state })
  }
  if (req.method === 'POST' && url.pathname === '/takeback') {
    const s = sends.get((await body(req)).sendId)
    if (s?.state === 'sent') { s.state = 'taken_back'; return json(res, 200, { ok: true }) }
    return json(res, 200, { ok: false, reason: s ? 'not_sent' : 'unknown', also: [], hint: '' })
  }
  if (url.pathname.startsWith('/send/')) {
    const s = sends.get(url.pathname.slice(6))
    return s ? json(res, 200, pub(s)) : json(res, 404, { error: 'unknown' })
  }
  if (req.method === 'POST' && url.pathname === '/mute') {
    const b = await body(req)
    return json(res, 200, { ok: true, chatId: b.chatId, mutedUntil: Date.now() + 3600000 })
  }
  if (req.method === 'POST' && url.pathname === '/tidy') {
    const b = await body(req)
    return json(res, 200, { text: String(b.text ?? '').replace(/^\w/, (c) => c.toUpperCase()), check: false })
  }
  json(res, 404, { error: 'not_found' })
})

const stt = new WebSocketServer({ noServer: true })
stt.on('connection', (ws) => {
  let bytes = 0
  ws.on('message', (d, isBinary) => {
    if (isBinary) bytes += d.length
    else if (String(d) === 'end') ws.send(JSON.stringify({ type: 'final', bytes, text: bytes > 6400 ? 'yes four works for me' : '' }))
  })
})
server.on('upgrade', (req, sock, head) => {
  const p = new URL(req.url, `http://${HOST}`).pathname
  const w = p === '/stt' ? stt : p === '/ws' ? wss : null
  if (!w) return sock.destroy()
  w.handleUpgrade(req, sock, head, (ws) => w.emit('connection', ws, req))
})
server.listen(PORT, HOST, () => console.log(`[stub] listening on ${HOST}:${PORT}`))
