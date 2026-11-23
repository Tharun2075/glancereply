// Backend-unreachable handling: setup text on the glasses, 5 s retry, setup remembered.
export const RETRY_MS = 5000
export const SETUP_KEY = 'glancereply.setupDone'

export interface KV {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

function store(): KV | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function isSetupDone(kv: KV | null = store()): boolean {
  try {
    return kv?.getItem(SETUP_KEY) === '1'
  } catch {
    return false
  }
}

export function markSetupDone(kv: KV | null = store()): void {
  try {
    kv?.setItem(SETUP_KEY, '1')
  } catch {
    /* storage blocked: we just show the long text again next time */
  }
}

/** Screen text while the Mac backend cannot be reached. */
export function offlineLines(setupDone: boolean): string[] {
  return setupDone
    ? ['Mac backend offline', 'Start it: cd backend; npm start', 'Retrying every 5s…']
    : ['Setup: start GlanceReply on your Mac', 'cd backend; npm start', 'Retrying every 5s…']
}
