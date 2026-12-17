import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arithmetic } from '../trainers/arithmetic'
import { probabilityShort } from '../trainers/probability-short'
import { Rational } from './rational'
import { seeded } from './random'
import { guest, Journal, type RecordEntry } from './storage'

function memoryStorage(): Storage {
  const contents = new Map<string, string>()
  return {
    get length() { return contents.size },
    clear: () => contents.clear(),
    getItem: key => contents.get(key) ?? null,
    key: index => [...contents.keys()][index] ?? null,
    removeItem: key => { contents.delete(key) },
    setItem: (key, value) => { contents.set(key, value) },
  }
}

test('grading uses exact arithmetic and handles signed fractions and percentages', () => {
  assert.equal(Rational.parse('−1/-2')?.toString(), '1/2')
  assert.equal(Rational.parse('37.5 %')?.toString(), '3/8')
  assert.equal(Rational.parse('1/0'), undefined)
  const question = { prompt: '', answer: new Rational(1, 2), explanation: '', categories: [], difficulty: 1 }
  assert.equal(arithmetic.check(question, '.499'), false)
  assert.equal(probabilityShort.check(question, '.4975'), true)
  assert.equal(probabilityShort.check(question, '49.7499%'), false)
  assert.equal(probabilityShort.check(question, ''), undefined)
})

test('arithmetic choices are comparable in sign, size, and format, with one correct answer', () => {
  const random = seeded(752)
  const missing = new Set<string>()
  for (let i = 0; i < 4000; i++) {
    const question = arithmetic.generate({ random, settings: { answerMode: 'choice' }, seen: new Set() })
    const { answer, choices } = question
    assert.ok(choices)
    assert.equal(new Set(choices.map(choice => Rational.parse(choice)?.toString())).size, 5)
    const correct = choices.filter(choice => arithmetic.check(question, choice))
    assert.equal(correct.length, 1)
    const expectedFormat = (choice: string) => [choice.includes('/'), choice.split('.')[1]?.length ?? 0] as const
    const increment = new Rational(1n, 10n ** BigInt(expectedFormat(correct[0])[1]))
    const relative = answer.abs().div(new Rational(8))
    const floor = question.categories[1] === 'Fractions' && answer.d !== 1n
      ? new Rational(5n, answer.d) : increment.mul(new Rational(5))
    const limit = relative.compare(floor) > 0n ? relative : floor
    for (const choice of choices) {
      const value = Rational.parse(choice)!
      assert.deepEqual(expectedFormat(choice), expectedFormat(correct[0]))
      if (answer.n !== 0n) assert.equal(value.n > 0n ? 1 : value.n < 0n ? -1 : 0, answer.n > 0n ? 1 : -1)
      assert.ok(value.sub(answer).abs().compare(limit) <= 0n)
    }
    if (question.prompt.includes('?')) {
      const [left, operation, right, equals, result] = question.prompt.split(' ')
      assert.equal(equals, '=')
      const parse = (operand: string) => operand === '?' ? answer : Rational.parse(operand.replace(/[()]/g, ''))!
      const a = parse(left)
      const b = parse(right)
      const evaluated = operation === '+' ? a.add(b) : operation === '−' ? a.sub(b) : operation === '×' ? a.mul(b) : a.div(b)
      assert.equal(evaluated.compare(parse(result)), 0n)
      missing.add(question.categories.join(' / '))
    }
  }
  assert.equal(missing.size, 12)
})

test('journal imports guest records, deduplicates server rows and keeps accounts separate', () => {
  const storage = memoryStorage()
  const local = new Journal(guest, storage)
  const item: RecordEntry = {
    id: 'e3056610-6915-4f12-8bd2-7b6dd3697fa0', type: 'attempt',
    data: { trainer: 'arithmetic', mode: 'set', at: 1234, elapsedMs: 100, outcome: 'correct', categories: ['Addition'] },
  }
  local.store(item)
  const scope = '2fac3d14-ba95-4f1c-b660-c5e938e8c67e'
  const seen = '33449327d8d6816f22bc5f7a9f0f2eb9'
  local.store({ id: seen, type: 'seen' })
  const account = new Journal(scope, storage)
  account.importGuest(local)
  assert.equal(new Journal(guest, storage).getHistory().attempts.length, 0)
  assert.equal(new Journal('bob', storage).getHistory().attempts.length, 0)
  assert.equal(account.getHistory().attempts.length, 1)
  const pending = account.pending()
  assert.equal(pending.length, 2)
  account.merge(pending)
  account.pushed([item.id, seen])
  const reloaded = new Journal(scope, storage)
  assert.equal(reloaded.pending().length, 0)
  assert.equal(reloaded.getHistory().attempts.length, 1)
  assert.equal(reloaded.getHistory().attempts[0].id, item.id)
  assert.equal(reloaded.getHistory().attempts[0].at, 1234)
  assert.ok(reloaded.getHistory().seen.has(seen))
})

test('permanent set deletion purges linked records and blocks stale uploads in either order', () => {
  const storage = memoryStorage()
  const journal = new Journal(guest, storage)
  const runId = crypto.randomUUID()
  const attemptId = crypto.randomUUID()
  const legacyId = crypto.randomUUID()
  const runData = { trainer: 'probability-short', mode: '7', at: 4000, score: 1, correct: 1, wrong: 0, skipped: 0, difficulty: 'hard', timedOut: true } as const
  journal.store({ id: runId, type: 'run', data: runData })
  const attemptData = {
    trainer: runData.trainer, mode: runData.mode, at: 1000, elapsedMs: 800, outcome: 'correct',
    categories: ['Dice'], runId, questionNumber: 1, difficulty: 'medium',
  } as const
  journal.store({ id: attemptId, type: 'attempt', data: { ...attemptData, categories: ['Dice'] } })
  journal.store({ id: legacyId, type: 'attempt', data: {
    trainer: 'probability-short', mode: 'free', at: 900, elapsedMs: 800, outcome: 'skip', categories: ['Dice'],
  } })
  const beforeDeletion = journal.pending()
  assert.equal(journal.getHistory().attempts[0].difficulty, 'medium')
  assert.equal(journal.getHistory().runs[0].difficulty, 'hard')
  journal.deleteSet(runId)
  assert.equal(journal.getHistory().runs.length, 0)
  assert.deepEqual(journal.getHistory().attempts.map(attempt => attempt.id), [legacyId])
  assert.equal(storage.length, 2)
  const deleted = journal.pending().find(row => row.value.startsWith('r["","delete",'))!
  for (const incoming of [[...beforeDeletion, deleted], [deleted, ...beforeDeletion]]) {
    const deviceStorage = memoryStorage()
    new Journal('another-device', deviceStorage).merge(incoming)
    const device = new Journal('another-device', deviceStorage)
    device.merge(beforeDeletion)
    assert.equal(device.getHistory().allRuns.length, 0)
    assert.deepEqual(device.getHistory().attempts.map(attempt => attempt.id), [legacyId])
    assert.equal(deviceStorage.length, 2)
  }
})
