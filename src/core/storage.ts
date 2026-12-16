import { difficulties, type Difficulty } from './rating'

export type Outcome = 'correct' | 'wrong' | 'skip'

export interface Attempt {
  id: string
  trainer: string
  mode: string
  at: number
  elapsedMs: number
  outcome: Outcome
  categories: string[]
  runId?: string
  questionNumber?: number
  difficulty?: Difficulty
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
  penalize?: boolean
  questionLimit?: number
  difficulty?: Difficulty
  timedOut?: boolean
  interrupted?: boolean
}

interface HistoryChange {
  target: string
  included: boolean
  at: number
}

export type RecordEntry =
  | { id: string; type: 'attempt'; data: Omit<Attempt, 'id'> }
  | { id: string; type: 'run'; data: Omit<Run, 'id'> }
  | { id: string; type: 'seen' }
  | { id: string; type: 'visibility'; data: HistoryChange }
  | { id: string; type: 'deletion'; runId: string }

export interface History {
  attempts: Attempt[]
  runs: Run[]
  seen: Set<string>
  allRuns: Run[]
}

const base = 'qd:'
export const guest = 'guest'
const outcomes: Outcome[] = ['wrong', 'correct', 'skip']
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const hash = /^[0-9a-f]{32}$/

function difficultyCode(difficulty?: Difficulty): number | undefined {
  return difficulty ? difficulties.findIndex(level => level.id === difficulty) : undefined
}

export function encode(record: RecordEntry): string {
  if (record.type === 'seen') return 's'
  if (record.type === 'deletion') return 'r' + JSON.stringify(['', 'delete', '', compactId(record.runId), record.runId])
  if (record.type === 'visibility') {
    const { target, included, at } = record.data
    // Older clients ignore this history event because it has an empty trainer ID.
    return 'r' + JSON.stringify(['', '', at.toString(36), compactId(target), included])
  }
  const d = record.data
  const common = [d.trainer, d.mode, d.at.toString(36)]
  if (record.type === 'attempt') {
    const { elapsedMs, outcome, categories, runId, questionNumber } = record.data
    const association = runId || record.data.difficulty ? [runId && compactId(runId), questionNumber, difficultyCode(record.data.difficulty)] : []
    return 'a' + JSON.stringify([...common, elapsedMs.toString(36), outcomes.indexOf(outcome), categories, ...association])
  }
  const { score, correct, wrong, skipped, penalize, questionLimit, difficulty, timedOut } = record.data
  return 'r' + JSON.stringify([...common, score, correct, wrong, skipped, penalize, questionLimit, difficultyCode(difficulty), timedOut])
}

export function decode(id: string, value: string): RecordEntry {
  if (value === 's') return { id, type: 'seen' }
  const [trainer, mode, date, a, b, c, d, e, f, g, h] = JSON.parse(value.slice(1))
  const at = parseInt(date, 36)
  if (value[0] === 'a') return {
    id, type: 'attempt', data: {
      trainer, mode, at, elapsedMs: parseInt(a, 36), outcome: outcomes[b], categories: c,
      runId: d ? expandId(d, false) : undefined, questionNumber: e ?? undefined,
      difficulty: typeof f === 'number' ? difficulties[f]?.id : undefined,
    },
  }
  if (value[0] === 'r' && trainer === '') {
    if (mode === 'delete' && typeof b === 'string' && uuid.test(b) && a === compactId(b)) return { id, type: 'deletion', runId: b }
    return { id, type: 'visibility', data: { target: expandId(a, false), included: b, at } }
  }
  if (value[0] === 'r') return {
    id, type: 'run', data: {
      trainer, mode, at, score: a, correct: b, wrong: c, skipped: d, penalize: e ?? undefined,
      questionLimit: f ?? undefined, difficulty: typeof g === 'number' ? difficulties[g]?.id : undefined, timedOut: h ?? undefined,
    },
  }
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
  private history = { attempts: [] as Attempt[], runs: [] as Run[], seen: new Set<string>() }
  private changes = new Map<string, HistoryChange & { id: string }>()
  private deleted = new Set<string>()
  private snapshot?: History
  private readonly starts: string

  constructor(readonly scope: string, private readonly storage: Storage = localStorage) {
    this.starts = prefix(scope)
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
    for (const key of keys) {
      if (key?.startsWith(this.starts)) this.readKey(key)
    }
  }

  private append(record: RecordEntry) {
    if (record.type === 'seen') this.history.seen.add(record.id)
    else if (record.type === 'run') this.history.runs.push({ ...record.data, id: record.id })
    else if (record.type === 'attempt') this.history.attempts.push({ ...record.data, id: record.id })
    else if (record.type === 'deletion') {
      this.deleted.add(record.runId)
      this.purgeSet(record.runId)
    } else {
      const previous = this.changes.get(record.data.target)
      if (!previous || previous.at < record.data.at || (previous.at === record.data.at && previous.id < record.id)) {
        this.changes.set(record.data.target, { ...record.data, id: record.id })
      }
    }
  }

  private purgeSet(runId: string) {
    const ids = new Set([runId])
    this.history.runs = this.history.runs.filter(run => run.id !== runId)
    this.history.attempts = this.history.attempts.filter(attempt => {
      if (attempt.runId !== runId) return true
      ids.add(attempt.id)
      return false
    })
    for (const id of ids) {
      this.entries.delete(id)
      this.storage.removeItem(this.starts + compactId(id))
    }
  }

  private wasDeleted(record: RecordEntry): boolean {
    if (record.type === 'run') return this.deleted.has(record.id)
    return record.type === 'attempt' && Boolean(record.data.runId && this.deleted.has(record.data.runId))
  }

  private readKey(key: string): boolean {
    const raw = this.storage.getItem(key)
    if (!raw) return false
    try {
      const value = raw.slice(1)
      const id = expandId(key.slice(this.starts.length), value === 's')
      const old = this.entries.get(id)
      if (!old) {
        const record = decode(id, value)
        if (this.wasDeleted(record)) {
          this.storage.removeItem(key)
          return false
        }
        this.append(record)
      }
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
    if (this.entries.has(record.id) || this.wasDeleted(record)) return
    const value = encode(record)
    const key = this.starts + compactId(record.id)
    if (!this.storage.getItem(key)) this.storage.setItem(key, '+' + value)
    if (this.readKey(key)) this.notify()
  }

  deleteSet(runId: string) {
    if (this.deleted.has(runId)) return
    this.store({ id: crypto.randomUUID(), type: 'deletion', runId })
  }

  hasDeletedSets() {
    return this.deleted.size > 0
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
        if (this.wasDeleted(decode(id, value))) continue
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

  getHistory = (): History => {
    if (this.snapshot) return this.snapshot
    const excluded = new Set([...this.changes.values()].filter(change => !change.included).map(change => change.target))
    const attempts: Attempt[] = []
    const deductions = new Map<string, Record<Outcome, number>>()
    const completed = new Set(this.history.runs.map(run => run.id))
    const interrupted = new Map<string, Run>()
    for (const attempt of this.history.attempts) {
      if (attempt.runId && !completed.has(attempt.runId)) {
        const run = interrupted.get(attempt.runId) ?? {
          id: attempt.runId, trainer: attempt.trainer, mode: attempt.mode, at: attempt.at,
          correct: 0, wrong: 0, skipped: 0, score: 0, interrupted: true,
        }
        run.at = Math.max(run.at, attempt.at)
        run.correct += Number(attempt.outcome === 'correct')
        run.wrong += Number(attempt.outcome === 'wrong')
        run.skipped += Number(attempt.outcome === 'skip')
        interrupted.set(run.id, run)
      }
      if (attempt.runId && excluded.has(attempt.runId)) continue
      if (!excluded.has(attempt.id)) {
        attempts.push(attempt)
      } else if (attempt.runId) {
        const counts = deductions.get(attempt.runId) ?? { correct: 0, wrong: 0, skip: 0 }
        counts[attempt.outcome]++
        deductions.set(attempt.runId, counts)
      }
    }
    const runs = this.history.runs.filter(run => !excluded.has(run.id)).map(run => {
      const counts = deductions.get(run.id)
      if (!counts) return run
      const correct = Math.max(0, run.correct - counts.correct)
      const wrong = Math.max(0, run.wrong - counts.wrong)
      const skipped = Math.max(0, run.skipped - counts.skip)
      return { ...run, correct, wrong, skipped, score: correct - (run.penalize ? wrong : 0) }
    })
    return this.snapshot = {
      attempts, runs, seen: this.history.seen,
      allRuns: [...this.history.runs, ...interrupted.values()],
    }
  }
}
