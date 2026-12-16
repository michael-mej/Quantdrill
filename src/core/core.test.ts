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

test('arithmetic choice questions have one correct answer and four distinct choices', () => {
  const random = seeded(752)
  for (let i = 0; i < 500; i++) {
    const question = arithmetic.generate({ random, settings: { answerMode: 'choice' }, seen: new Set() })
    assert.equal(new Set(question.choices).size, 5)
    assert.equal(question.choices?.filter(choice => arithmetic.check(question, choice)).length, 1)
  }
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
