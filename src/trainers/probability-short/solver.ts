import { integer, type Random } from '../../core/random'
import { Rational } from '../../core/rational'
import { evaluate, measure, type Event, type Metric } from './events'
import { stopped, type Atom, type Experiment } from './experiment'

export type Query = { kind: 'probability' | 'count'; event: Event } | { kind: 'expectation'; metric: Metric }

export interface Spec {
  experiment: Experiment
  query: Query
  given?: Event
}

export interface Solution {
  answer: Rational
  weight: bigint
  eligible: bigint
  weightedValue: bigint
  outcomes: number
  redundant: boolean
}

function payoff(query: Query, path: readonly Atom[]): number {
  return query.kind === 'expectation' ? measure(query.metric, path) : Number(evaluate(query.event, path))
}

export function enumerate(spec: Spec, limit = 6000): Solution | undefined {
  const e = spec.experiment
  const inventory = e.atoms.map(atom => atom.weight)
  const mass = inventory.reduce((a, b) => a + b, 0)
  if (!e.replace && mass < e.length) return
  const suffix = Array<bigint>(e.length + 1).fill(1n)
  for (let i = e.length - 1; i >= 0; i--) {
    suffix[i] = suffix[i + 1] * BigInt(e.replace ? mass : mass - i)
  }

  const path: Atom[] = []
  let eligible = 0n
  let weightedValue = 0n
  let outcomes = 0
  const event = spec.query.kind === 'expectation' ? undefined : spec.query.event
  const combined = event?.kind === 'not' ? event.part : event
  const parts = combined?.kind === 'and' || combined?.kind === 'or' ? combined.parts : []
  const partWeights = parts.map(() => 0n)
  let combinedWeight = 0n
  const visit = (weight: bigint): void => {
    if (outcomes > limit) return
    const depth = path.length
    if (depth === e.length || stopped(e, path)) {
      outcomes++
      if (spec.given && !evaluate(spec.given, path)) return
      // Every terminal path uses the same denominator. Unplayed trials
      // contribute all possible continuations to the mass of a stopped path.
      const padded = weight * suffix[depth]
      eligible += padded
      weightedValue += padded * BigInt(payoff(spec.query, path))
      if (parts.length && combined) {
        if (evaluate(combined, path)) combinedWeight += padded
        parts.forEach((part, i) => {
          if (evaluate(part, path)) partWeights[i] += padded
        })
      }
      return
    }
    for (let i = 0; i < inventory.length && outcomes <= limit; i++) {
      if (!inventory[i]) continue
      const available = BigInt(inventory[i])
      path.push(e.atoms[i])
      if (!e.replace) inventory[i]--
      visit(weight * available)
      if (!e.replace) inventory[i]++
      path.pop()
    }
  }
  visit(1n)
  if (outcomes > limit || !eligible) return
  return {
    answer: spec.query.kind === 'count' ? new Rational(weightedValue) : new Rational(weightedValue, eligible),
    weight: suffix[0], eligible, weightedValue, outcomes,
    redundant: partWeights.some(weight => weight === combinedWeight),
  }
}

export function simulate(spec: Spec, random: Random, acceptedTrials: number) {
  const e = spec.experiment
  let eligible = 0
  let sum = 0
  let squares = 0
  let mass = 0
  const population = e.atoms.flatMap(atom => Array<Atom>(atom.weight).fill(atom))
  for (let total = 0; eligible < acceptedTrials && total < acceptedTrials * 100; total++) {
    const available = e.replace ? population : [...population]
    const path: Atom[] = []
    for (let i = 0; i < e.length; i++) {
      const index = integer(random, 0, available.length - 1)
      path.push(available[index])
      if (!e.replace) available.splice(index, 1)
      if (stopped(e, path)) break
    }
    if (spec.given && !evaluate(spec.given, path)) continue
    const value = payoff(spec.query, path)
    eligible++
    sum += value
    squares += value * value
  }
  if (spec.query.kind === 'count') {
    mass = 1
    for (let i = 0; i < e.length; i++) mass *= population.length - (e.replace ? 0 : i)
  } else {
    mass = 1
  }
  const mean = sum / eligible
  return {
    estimate: mean * mass,
    standardError: Math.sqrt(Math.max(0, squares / eligible - mean * mean) / eligible) * mass,
    scale: mass,
    eligible,
  }
}
