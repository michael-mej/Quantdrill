export type Random = () => number

export function integer(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1))
}

export function pick<T>(random: Random, options: readonly T[]): T {
  return options[integer(random, 0, options.length - 1)]
}

export function shuffle<T>(random: Random, options: readonly T[]): T[] {
  const copy = [...options]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = integer(random, 0, i)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export function seeded(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}
