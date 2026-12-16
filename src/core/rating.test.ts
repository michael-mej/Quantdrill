import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arithmeticAverage, probabilityRating, recentRating, timedAverages } from './rating'
import type { Attempt, Run } from './storage'

const answer: Attempt = {
  id: 'answer', trainer: 'probability-short', mode: '7', difficulty: 'medium',
  elapsedMs: 26_000, at: 1, outcome: 'correct', categories: ['Dice'],
}

test('probability score rewards difficulty and speed and rates the latest 30 answers', () => {
  const medium = probabilityRating(answer)!
  assert.ok(probabilityRating({ ...answer, difficulty: 'hard' })! > medium)
  assert.ok(probabilityRating({ ...answer, elapsedMs: 75_000 })! < medium)
  assert.equal(probabilityRating({ ...answer, outcome: 'wrong' }), 0)
  assert.equal(probabilityRating({ ...answer, outcome: 'skip' }), undefined)
  assert.equal(probabilityRating({ ...answer, difficulty: undefined }), undefined)
  const attempts = Array.from({ length: 30 }, (_, i) => ({ ...answer, at: i + 1 }))
  attempts.push({ ...answer, at: 0, outcome: 'wrong' }, { ...answer, at: 50, outcome: 'skip' })
  assert.equal(recentRating(attempts), medium)
  attempts.push({ ...answer, at: 60, outcome: 'wrong' })
  assert.equal(recentRating(attempts), Math.round(medium * 29 / 30))
})

test('timed averages count only full presets and Optiver uses the latest 10 scores', () => {
  const run: Run = {
    id: 'run', trainer: 'probability-short', mode: '7', at: 1,
    score: 6, correct: 6, wrong: 3, skipped: 4, difficulty: 'medium', timedOut: true,
  }
  const [seven, ten] = timedAverages([
    run, { ...run, correct: 2, wrong: 2 }, { ...run, mode: '10' },
    { ...run, mode: '7', timedOut: false }, { ...run, mode: 'timed' },
  ])
  assert.equal(seven.answered, 6.5)
  assert.equal(seven.correct, 4)
  assert.equal(ten.answered, 9)
  assert.equal(timedAverages([run], 'hard')[0].answered, undefined)
  const arithmetic = Array.from({ length: 10 }, (_, i) => ({ ...run, trainer: 'arithmetic', at: i + 1, score: 15, questionLimit: 40 }))
  assert.equal(arithmeticAverage([...arithmetic, { ...run, at: 0, score: 0 }]), 30)
})
