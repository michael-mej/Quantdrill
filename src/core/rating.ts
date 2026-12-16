import type { Attempt, Run } from './storage'

export const difficulties = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
  { id: 'very-hard', label: 'Very hard' },
] as const
export type Difficulty = typeof difficulties[number]['id']

export const probabilityTimes = [
  { id: '7', label: '7 minutes' },
  { id: '10', label: '10 minutes' },
] as const

export function isDifficulty(value: unknown): value is Difficulty {
  return difficulties.some(level => level.id === value)
}

export function probabilityRating(attempt: Pick<Attempt, 'difficulty' | 'elapsedMs' | 'outcome'>): number | undefined {
  const difficulty = attempt.difficulty
  if (!isDifficulty(difficulty) || attempt.outcome === 'skip') return
  if (attempt.outcome === 'wrong') return 0
  const level = difficulties.findIndex(item => item.id === difficulty)
  const pace = [20, 35, 55, 80][level] * 1000
  const time = Math.max(attempt.elapsedMs, 1)
  const speed = 1 / (1 + (time / pace) ** 1.5)
  return Math.round([36, 49, 62, 75][level] + 25 * speed)
}

export function recentRating(attempts: Attempt[]): number | undefined {
  const rated = attempts.filter(attempt => attempt.difficulty && attempt.outcome !== 'skip')
    .sort((a, b) => b.at - a.at || (b.questionNumber ?? 0) - (a.questionNumber ?? 0) || b.id.localeCompare(a.id))
    .slice(0, 30).map(probabilityRating).filter(score => score !== undefined)
  return rated.length ? Math.round(rated.reduce((sum, score) => sum + score, 0) / rated.length) : undefined
}

export function arithmeticAverage(runs: Run[]): number | undefined {
  const recent = [...runs].sort((a, b) => b.at - a.at).slice(0, 10)
  if (!recent.length) return
  return recent.reduce((sum, run) => sum + run.score * 80 / (run.questionLimit || 80), 0) / recent.length
}

export function timedAverages(runs: Run[], difficulty?: Difficulty) {
  return probabilityTimes.map(preset => {
    const sets = runs.filter(run => run.mode === preset.id && run.timedOut && (!difficulty || run.difficulty === difficulty))
    return {
      ...preset, count: sets.length,
      answered: sets.length ? sets.reduce((sum, run) => sum + run.correct + run.wrong, 0) / sets.length : undefined,
      correct: sets.length ? sets.reduce((sum, run) => sum + run.correct, 0) / sets.length : undefined,
    }
  })
}
