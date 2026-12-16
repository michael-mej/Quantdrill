export type Outcome = 'correct' | 'wrong' | 'skip'

export interface Attempt {
  id: string
  trainer: string
  mode: string
  at: number
  elapsedMs: number
  outcome: Outcome
  categories: string[]
}

export interface Run {
  id: string
  trainer: string
  mode: string
  at: number
  score: number
  correct: number
  wrong: number
  skipped: number
}

export type RecordEntry =
  | { id: string; type: 'attempt'; data: Omit<Attempt, 'id'> }
  | { id: string; type: 'run'; data: Omit<Run, 'id'> }
  | { id: string; type: 'seen' }

export interface History {
  attempts: Attempt[]
  runs: Run[]
  seen: Set<string>
}

const base = 'qd:'
export const guest = 'guest'
const outcomes: Outcome[] = ['wrong', 'correct', 'skip']
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const hash = /^[0-9a-f]{32}$/

export function encode(record: RecordEntry): string {
  if (record.type === 'seen') return 's'
  const d = record.data
  const common = [d.trainer, d.mode, d.at.toString(36)]
  return record.type === 'attempt'
    ? 'a' + JSON.stringify([...common, record.data.elapsedMs.toString(36), outcomes.indexOf(record.data.outcome), record.data.categories])
    : 'r' + JSON.stringify([...common, record.data.score, record.data.correct, record.data.wrong, record.data.skipped])
}

export function decode(id: string, value: string): RecordEntry {
  if (value === 's') return { id, type: 'seen' }
  const [trainer, mode, date, a, b, c, d] = JSON.parse(value.slice(1))
  const at = parseInt(date, 36)
  if (value[0] === 'a') return {
    id, type: 'attempt', data: { trainer, mode, at, elapsedMs: parseInt(a, 36), outcome: outcomes[b], categories: c },
  }
  if (value[0] === 'r') return { id, type: 'run', data: { trainer, mode, at, score: a, correct: b, wrong: c, skipped: d } }
  throw new Error('Unknown QuantDrill history record')
}

function compactId(id: string): string {
  const hex = uuid.test(id) ? id.replaceAll('-', '') : id
  if (!hash.test(hex)) return id
  const bytes = hex.match(/../g)!.map(byte => String.fromCharCode(parseInt(byte, 16))).join('')
  return '~' + btoa(bytes).slice(0, -2)
}

function expandId(compact: string, seen: boolean): string {
  if (!compact.startsWith('~')) return compact
  const hex = [...atob(compact.slice(1))].map(byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  return seen ? hex : hex.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
}

function prefix(scope: string): string {
  return base + compactId(scope) + ':'
}

export class Journal {
  private entries = new Map<string, { value: string; pending: boolean }>()
  private listeners = new Set<() => void>()
  private history: History = { attempts: [], runs: [], seen: new Set() }
  private snapshot?: History
  private readonly starts: string

  constructor(readonly scope: string, private readonly storage: Storage = localStorage) {
    this.starts = prefix(scope)
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(this.starts)) this.readKey(key)
    }
  }

  private append(record: RecordEntry) {
    if (record.type === 'seen') this.history.seen.add(record.id)
    else if (record.type === 'run') this.history.runs.push({ ...record.data, id: record.id })
    else this.history.attempts.push({ ...record.data, id: record.id })
  }

  private readKey(key: string): boolean {
    const raw = this.storage.getItem(key)
    if (!raw) return false
    try {
      const value = raw.slice(1)
      const id = expandId(key.slice(this.starts.length), value === 's')
      const old = this.entries.get(id)
      if (!old) this.append(decode(id, value))
      this.entries.set(id, { value, pending: raw[0] === '+' })
      return !old
    } catch {
      return false
    }
  }

  private notify() {
    this.snapshot = undefined
    for (const listener of this.listeners) listener()
  }

  reflect(key: string | null) {
    if (key?.startsWith(this.starts) && this.readKey(key)) this.notify()
  }

  store(record: RecordEntry) {
    if (this.entries.has(record.id)) return
    const value = encode(record)
    const key = this.starts + compactId(record.id)
    if (!this.storage.getItem(key)) this.storage.setItem(key, '+' + value)
    if (this.readKey(key)) this.notify()
  }

  importGuest(from: Journal) {
    for (const [id, { value }] of from.entries) {
      const key = from.starts + compactId(id)
      if (!from.storage.getItem(key)) continue
      this.store(decode(id, value))
      from.storage.removeItem(key)
    }
  }

  pending() {
    return [...this.entries].filter(([, entry]) => entry.pending).map(([id, { value }]) => ({ id, value }))
  }

  pushed(ids: string[]) {
    for (const id of ids) {
      const entry = this.entries.get(id)
      if (!entry?.pending) continue
      this.storage.setItem(this.starts + compactId(id), '=' + entry.value)
      entry.pending = false
    }
  }

  merge(rows: { id: string; value: string }[]) {
    let changed = false
    try {
      for (const { id, value } of rows) {
        if (this.entries.has(id)) continue
        decode(id, value)
        const key = this.starts + compactId(id)
        if (!this.storage.getItem(key)) this.storage.setItem(key, '=' + value)
        changed = this.readKey(key) || changed
      }
    } finally {
      if (changed) this.notify()
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getHistory = () => this.snapshot ??= {
    attempts: [...this.history.attempts], runs: [...this.history.runs], seen: this.history.seen,
  }
}
