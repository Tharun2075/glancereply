import { BACKEND_WS } from './api'

export type SttResult = { ok: true; text: string; bytes: number } | { ok: false; error: string }

/** One utterance over WS /stt: binary PCM frames, then the text "end", then one final/error JSON. */
export class SttSession {
  private ws: WebSocket
  private queue: ArrayBuffer[] = []
  private ended = false
  private result: Promise<SttResult>

  constructor() {
    this.ws = new WebSocket(BACKEND_WS + '/stt')
    this.ws.binaryType = 'arraybuffer'
    this.result = new Promise<SttResult>((resolve) => {
      this.ws.onopen = () => {
        for (const f of this.queue) this.ws.send(f)
        this.queue = []
        if (this.ended) this.ws.send('end')
      }
      this.ws.onmessage = (m) => {
        try {
          const j = JSON.parse(String(m.data)) as { type?: string; text?: string; bytes?: number; error?: string }
          if (j.type === 'final') resolve({ ok: true, text: j.text ?? '', bytes: j.bytes ?? 0 })
          else if (j.type === 'error') resolve({ ok: false, error: j.error ?? 'stt error' })
          else return
          this.ws.close()
        } catch {
          /* ignore */
        }
      }
      this.ws.onerror = () => resolve({ ok: false, error: 'stt offline' })
      this.ws.onclose = () => resolve({ ok: false, error: 'stt closed' })
    })
  }

  push(frame: Uint8Array): void {
    if (this.ended) return
    const copy = frame.slice().buffer as ArrayBuffer
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(copy)
    else this.queue.push(copy)
  }

  /** Close the utterance and wait for the transcript (15 s cap). */
  async finish(): Promise<SttResult> {
    this.ended = true
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send('end')
    const cap = new Promise<SttResult>((r) => setTimeout(() => r({ ok: false, error: 'stt timeout' }), 15000))
    const r = await Promise.race([this.result, cap])
    this.abort()
    return r
  }

  abort(): void {
    this.ended = true
    this.queue = []
    try {
      this.ws.close()
    } catch {
      /* already closed */
    }
  }
}

/** Host JSON may deliver the PCM as Uint8Array, number[] or base64 text. */
export function toBytes(v: unknown): Uint8Array | null {
  if (v instanceof Uint8Array) return v
  if (Array.isArray(v)) return Uint8Array.from(v as number[])
  if (typeof v === 'string') {
    try {
      const bin = atob(v)
      return Uint8Array.from(bin, (c) => c.charCodeAt(0))
    } catch {
      return null
    }
  }
  return null
}
