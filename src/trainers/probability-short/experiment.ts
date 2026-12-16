import { integer, pick, type Random } from '../../core/random'

export const kinds = ['dice', 'coins', 'cards', 'urn', 'seating', 'integers', 'walk', 'game'] as const
export type Kind = typeof kinds[number]
export type Atom = { value: number; group: number; weight: number }
export interface Experiment {
  kind: Kind
  atoms: Atom[]
  length: number
  replace: boolean
  stop?: { value: number; hits: number }
}

export const colors = ['red', 'blue', 'green', 'gold']
export const people = ['A', 'B', 'C', 'D', 'E', 'F']
export const suits = ['clubs', 'diamonds', 'hearts', 'spades']

const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)
const atoms = (values: number[], weights?: number[]) => values.map((value, i) => ({
  value, group: value, weight: weights?.[i] ?? 1,
}))

export function makeExperiment(random: Random, kind: Kind, replacement?: boolean): Experiment {
  const replace = replacement ?? random() < 0.5
  switch (kind) {
    case 'dice': {
      const sides = pick(random, [4, 5, 6, 7, 8, 10, 12])
      const values = range(1, sides)
      const weights = values.map(() => 1)
      if (random() < 0.27) weights[integer(random, 0, sides - 1)] = integer(random, 2, 4)
      return { kind, atoms: atoms(values, weights), length: integer(random, 1, sides > 8 ? 3 : 4), replace: true }
    }
    case 'coins':
    case 'walk':
    case 'game': {
      const weights = pick(random, [[1, 1], [1, 1], [1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2]])
      const values = kind === 'walk' ? [-1, 1] : [0, 1]
      const experiment: Experiment = { kind, atoms: atoms(values, weights), length: integer(random, 3, 9), replace: true }
      if (kind === 'game') {
        const hits = integer(random, 2, 4)
        experiment.length = 2 * hits - 1
        experiment.stop = { value: -1, hits }
      }
      return experiment
    }
    case 'cards': {
      const full = random() < 0.28
      const ranks = full ? range(1, 13) : range(1, integer(random, 3, 9))
      const groups = range(0, full ? 3 : integer(random, 1, 3))
      const deck = groups.flatMap(group => ranks.map(value => ({ value, group, weight: 1 })))
      return { kind, atoms: deck, length: full || deck.length > 16 ? 2 : integer(random, 2, 3), replace }
    }
    case 'urn': {
      const values = range(0, integer(random, 1, 3))
      return { kind, atoms: atoms(values, values.map(() => integer(random, 1, 6))), length: integer(random, 2, 4), replace }
    }
    case 'seating': {
      const length = integer(random, 4, 6)
      return { kind, atoms: atoms(range(0, length - 1)), length, replace: false }
    }
    case 'integers': {
      const min = integer(random, -6, 8)
      const values = range(min, min + integer(random, 3, 11))
      return { kind, atoms: atoms(values), length: integer(random, 2, values.length > 8 ? 3 : 4), replace }
    }
  }
}

export function stopped(experiment: Experiment, path: readonly Atom[]): boolean {
  const stop = experiment.stop
  if (!stop) return false
  if (experiment.kind === 'game') {
    let a = 0
    for (const atom of path) a += atom.value
    return a >= stop.hits || path.length - a >= stop.hits
  }
  return path[path.length - 1]?.value === stop.value
}

export function describeExperiment(e: Experiment, random: Random): string {
  const n = e.length
  const weights = e.atoms.map(atom => atom.weight)
  const fair = weights.every(weight => weight === weights[0])
  const total = weights.reduce((a, b) => a + b, 0)
  const positive = `${weights[1]}/${total}`
  const replacement = e.replace ? 'with replacement' : 'without replacement'
  const max = e.atoms.at(-1)!.value
  switch (e.kind) {
    case 'dice': {
      const setup = fair ? pick(random, [
        `Roll a fair ${max}-sided die ${n} ${n === 1 ? 'time' : 'times'}.`,
        `You roll ${n} fair ${max}-sided ${n === 1 ? 'die' : 'dice'} in order, with faces numbered 1 to ${max}.`,
      ]) : `Roll a loaded ${max}-sided die ${e.stop ? `up to ${n} times` : `${n} ${n === 1 ? 'time' : 'times'}`}. Faces 1 through ${max} have probability weights ${weights.join(', ')} respectively.`
      return e.stop
        ? `Roll a ${fair ? 'fair' : 'loaded'} ${max}-sided die until the first ${e.stop.value} or until ${n} rolls, whichever comes first.${fair ? '' : ` The weights for faces 1 through ${max} are ${weights.join(', ')}.`}`
        : setup
    }
    case 'coins':
      return e.stop
        ? `Flip a coin with P(heads) = ${positive}. Stop at the first ${e.stop.value ? 'head' : 'tail'} or after ${n} flips, whichever comes first.`
        : pick(random, [`Flip a ${fair ? 'fair coin' : `coin with P(heads) = ${positive}`} ${n} times.`, `Observe ${n} independent coin flips. Each lands heads with probability ${positive}.`])
    case 'cards': {
      const groups = [...new Set(e.atoms.map(atom => atom.group))].map(i => suits[i])
      const deck = e.atoms.length === 52 ? 'a standard 52-card deck' : `a deck with ranks 1 through ${max} in each of ${groups.join(', ')}`
      return pick(random, [`Draw ${n} cards in order from ${deck}, ${replacement}.`, `From ${deck}, deal ${n} cards one at a time, ${replacement}.`]) + (e.atoms.length === 52 ? ' Use ace = 1, jack = 11, queen = 12, king = 13.' : '')
    }
    case 'urn': {
      const contents = e.atoms.map(atom => `${atom.weight} ${colors[atom.value]}`).join(', ')
      return pick(random, [`An urn contains balls of these colors: ${contents}. Draw ${n} in order, ${replacement}.`, `Draw ${n} balls one by one (${replacement}) from a bag containing ${contents} balls by color.`])
    }
    case 'seating':
      return pick(random, [`Seat ${people.slice(0, n).join(', ')} in a row in uniformly random order.`, `Shuffle ${people.slice(0, n).join(', ')} into ${n} numbered positions, uniformly at random.`])
    case 'integers': {
      const interval = `${e.atoms[0].value} through ${max} inclusive`
      return pick(random, [`Draw ${n} integers in order, ${replacement}, from ${interval}.`, `Choose uniformly from the integers ${interval} for each of ${n} draws (${replacement}).`])
    }
    case 'walk':
      return pick(random, [`Start at 0 and take ${n} independent steps. Each step is +1 with probability ${positive}, and −1 otherwise.`, `A walker at 0 moves one unit at a time for ${n} steps. The chance of moving right each time is ${positive}, independently.`])
    case 'game':
      return pick(random, [`A and B play independent rounds until one wins ${e.stop!.hits} rounds. A wins each round with probability ${positive}.`, `In a first-to-${e.stop!.hits} match, A takes each round with probability ${positive}; B takes it otherwise. The rounds are independent.`])
  }
}
