import type { Random } from './random'
import type { Attempt } from './storage'
import { recentRating } from './rating'

const week = 7 * 24 * 60 * 60 * 1000

export function categoryStats(attempts: Attempt[], categories: readonly string[], now = Date.now()) {
  const answered = attempts.filter(a => a.outcome !== 'skip')
  const sum = answered.reduce((total, attempt) => total + attempt.elapsedMs, 0)
  const baseline = answered.length ? sum / answered.length : 0
  const rows = new Map(categories.map(category => [category, {
    category, answered: 0, correct: 0, skipped: 0, time: 0, seen: 0, weightedCorrect: 0, weightedTime: 0, weight: 0,
    attempts: [] as Attempt[],
  }]))
  for (const a of attempts) {
    const weight = 2 ** (-Math.max(0, now - a.at) / (4 * week))
    for (const category of a.categories) {
      const row = rows.get(category)
      if (!row) continue
      row.seen++
      if (a.difficulty) row.attempts.push(a)
      row.time += a.elapsedMs
      if (a.outcome === 'skip') {
        row.skipped++
        continue
      }
      row.answered++
      row.correct += Number(a.outcome === 'correct')
      row.weightedCorrect += Number(a.outcome === 'correct') * weight
      row.weightedTime += a.elapsedMs * weight
      row.weight += weight
    }
  }
  return [...rows.values()].map(row => {
    const accuracy = row.answered ? row.correct / row.answered : undefined
    const averageMs = row.seen ? row.time / row.seen : undefined
    const recentAccuracy = (row.weightedCorrect + 1.5) / (row.weight + 2)
    const recentTime = (row.weightedTime + 2 * baseline) / (row.weight + 2)
    const relativeTime = baseline > 0 ? recentTime / baseline : 1
    const weakness = (1 - recentAccuracy) * 0.7 + Math.min(2, Math.max(0, relativeTime - 1)) * 0.2
      + (row.seen ? row.skipped / row.seen : 0) * 0.15
    const { attempts, ...counts } = row
    return { ...counts, accuracy, averageMs, weakness, rating: recentRating(attempts) }
  }).sort((a, b) => b.weakness - a.weakness)
}

export function adaptiveTarget(rows: ReturnType<typeof categoryStats>, random: Random): string | undefined {
  if (!rows.length || random() < 0.2) return
  const weights = rows.map(row => (0.15 + (100 - (row.rating ?? 60)) / 100) ** 2)
  let roll = random() * weights.reduce((a, b) => a + b, 0)
  for (const [i, row] of rows.entries()) {
    roll -= weights[i]
    if (roll <= 0) return row.category
  }
  return rows.at(-1)?.category
}
