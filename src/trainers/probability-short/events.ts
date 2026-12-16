import { integer, pick, shuffle, type Random } from '../../core/random'
import type { PromptCondition } from '../../core/trainer'
import { colors, people, suits, type Atom, type Experiment } from './experiment'

type Axis = 'value' | 'group'
type Compare = 'eq' | 'ge' | 'le' | 'even' | 'div'
export type Metric =
  | { kind: 'sum' | 'product' | 'max' | 'min' | 'length' | 'fixed' | 'peak' | 'floor' }
  | { kind: 'distinct'; axis: Axis }
  | { kind: 'count' | 'run'; axis: Axis; value: number }
  | { kind: 'position'; axis: Axis; index: number }

export type Event =
  | { kind: 'test'; metric: Metric; compare: Compare; value: number }
  | { kind: 'ascending'; axis: Axis }
  | { kind: 'before' | 'adjacent'; axis: Axis; a: number; b: number }
  | { kind: 'match'; axis: Axis; first: number; second: number }
  | { kind: 'halves'; axis: Axis; value?: number; compare: 'equal' | 'greater' | 'one-apart' }
  | { kind: 'winner'; value: number }
  | { kind: 'and' | 'or'; parts: Event[] }
  | { kind: 'not'; part: Event }

export function measure(metric: Metric, path: readonly Atom[]): number {
  switch (metric.kind) {
    case 'length': return path.length
    case 'distinct': return new Set(path.map(atom => atom[metric.axis])).size
    case 'count': return path.filter(atom => atom[metric.axis] === metric.value).length
    case 'position': return path[metric.index]?.[metric.axis] ?? Number.NaN
    case 'fixed': return path.filter((atom, index) => atom.value === index).length
    case 'sum': return path.reduce((sum, atom) => sum + atom.value, 0)
    case 'product': return path.reduce((product, atom) => product * atom.value, 1)
    case 'max': return Math.max(...path.map(atom => atom.value))
    case 'min': return Math.min(...path.map(atom => atom.value))
    case 'peak':
    case 'floor': {
      let location = 0
      let extreme = 0
      for (const atom of path) {
        location += atom.value
        extreme = metric.kind === 'peak' ? Math.max(extreme, location) : Math.min(extreme, location)
      }
      return extreme
    }
    case 'run': {
      let run = 0
      let longest = 0
      for (const atom of path) {
        run = atom[metric.axis] === metric.value ? run + 1 : 0
        longest = Math.max(longest, run)
      }
      return longest
    }
  }
}

export function evaluate(event: Event, path: readonly Atom[]): boolean {
  switch (event.kind) {
    case 'test': {
      const actual = measure(event.metric, path)
      switch (event.compare) {
        case 'eq': return actual === event.value
        case 'ge': return actual >= event.value
        case 'le': return actual <= event.value
        case 'even': return actual % 2 === 0
        case 'div': return actual % event.value === 0
      }
    }
    case 'ascending': return path.every((atom, i) => i === 0 || atom[event.axis] > path[i - 1][event.axis])
    case 'winner': return path.at(-1)?.value === event.value
    case 'match': return Boolean(path[event.second] && path[event.first][event.axis] === path[event.second][event.axis])
    case 'halves': {
      const length = Math.floor(path.length / 2)
      const score = (sum: number, atom: Atom) => sum + (event.value === undefined
        ? atom[event.axis] : Number(atom[event.axis] === event.value))
      const difference = path.slice(0, length).reduce(score, 0) - path.slice(-length).reduce(score, 0)
      if (event.compare === 'equal') return difference === 0
      if (event.compare === 'greater') return difference > 0
      return Math.abs(difference) === 1
    }
    case 'before': {
      const a = path.findIndex(atom => atom[event.axis] === event.a)
      const b = path.findIndex(atom => atom[event.axis] === event.b)
      return a >= 0 && (b < 0 || a < b)
    }
    case 'adjacent': {
      const a = path.findIndex(atom => atom[event.axis] === event.a)
      const b = path.findIndex(atom => atom[event.axis] === event.b)
      return a >= 0 && b >= 0 && Math.abs(a - b) === 1
    }
    case 'and': return event.parts.every(part => evaluate(part, path))
    case 'or': return event.parts.some(part => evaluate(part, path))
    case 'not': return !evaluate(event.part, path)
  }
}

export function axisValues(experiment: Experiment, axis: Axis): number[] {
  return [...new Set(experiment.atoms.map(atom => atom[axis]))].sort((a, b) => a - b)
}

export function sampleMetric(e: Experiment, r: Random): Metric {
  const axis: Axis = e.kind === 'cards' && r() < 0.45 ? 'group' : 'value'
  const value = pick(r, axisValues(e, axis))
  const options: Metric[] = [{ kind: 'count', value, axis }, { kind: 'distinct', axis }]
  if (e.kind === 'seating') return { kind: 'fixed' }
  if (e.stop) options.push({ kind: 'length' })
  if (e.kind === 'walk') options.push({ kind: 'sum' }, { kind: 'peak' }, { kind: 'floor' })
  if (['dice', 'integers', 'cards'].includes(e.kind)) options.push({ kind: 'sum' }, { kind: 'max' }, { kind: 'min' })
  return pick(r, options)
}

export function sampleAtom(e: Experiment, r: Random): Event {
  const axis: Axis = e.kind === 'cards' && r() < 0.4 ? 'group' : 'value'
  const values = axisValues(e, axis)
  const [a, b] = shuffle(r, values)
  const n = e.length
  const test = (metric: Metric, value: number, compare?: Compare): Event => ({
    kind: 'test', metric, value, compare: compare ?? pick(r, ['eq', 'ge', 'le']),
  })
  const options: Event[] = [
    test({ kind: 'position', axis, index: integer(r, 0, n - 1) }, a, 'eq'),
    test({ kind: 'count', axis, value: a }, integer(r, 1, Math.max(1, n - 1)), pick(r, ['eq', 'ge'])),
    { kind: 'before', axis, a, b },
  ]
  if (e.replace || e.kind === 'cards' || e.kind === 'urn') {
    options.push(test({ kind: 'distinct', axis }, integer(r, 2, Math.max(2, Math.min(n, values.length))), 'ge'))
    options.push(test({ kind: 'run', axis, value: a }, integer(r, 2, Math.max(2, Math.min(3, n))), 'ge'))
    if (n >= 2) {
      const first = integer(r, 0, n - 2)
      options.push({ kind: 'match', axis, first, second: integer(r, first + 1, n - 1) })
    }
  }
  if (['dice', 'integers', 'cards'].includes(e.kind)) {
    const threshold = integer(r, e.atoms[0].value * n, e.atoms.at(-1)!.value * n)
    options.push(test({ kind: 'sum' }, threshold))
    options.push(test({ kind: 'sum' }, 0, 'even'))
    options.push(test({ kind: 'product' }, integer(r, 2, 7), 'div'))
    options.push(test({ kind: pick(r, ['min', 'max']) }, pick(r, axisValues(e, 'value'))))
    if (n > 1) options.push({ kind: 'ascending', axis })
  }
  if (e.kind === 'walk') {
    options.push(test({ kind: 'sum' }, integer(r, -n, n)))
    options.push(test({ kind: 'peak' }, integer(r, 1, 4), 'ge'))
    options.push(test({ kind: 'floor' }, -integer(r, 1, 4), 'le'))
  }
  if (!e.stop && n >= 4 && e.kind !== 'seating') {
    const compare = pick(r, ['equal', 'greater', 'one-apart'] as const)
    const value = ['dice', 'integers', 'walk'].includes(e.kind) && r() < 0.5 ? undefined : a
    options.push({ kind: 'halves', axis, value, compare })
  }
  if (e.kind === 'seating') {
    options.push(test({ kind: 'fixed' }, integer(r, 1, n - 1)))
    options.push({ kind: 'adjacent', axis, a: Math.min(a, b), b: Math.max(a, b) })
  }
  if (e.stop) options.push(test({ kind: 'length' }, integer(r, 2, n)))
  if (e.kind === 'game') options.push({ kind: 'winner', value: a }, { kind: 'winner', value: b })
  return pick(r, options)
}

export function eventKey(event: Event): string {
  if (event.kind !== 'and' && event.kind !== 'or') {
    if (event.kind === 'test' && event.compare === 'div' && event.value === 2) {
      return JSON.stringify({ ...event, compare: 'even', value: 0 })
    }
    return event.kind === 'not' ? JSON.stringify(['not', eventKey(event.part)]) : JSON.stringify(event)
  }
  const flatten = (part: Event): string[] => part.kind === event.kind ? part.parts.flatMap(flatten) : [eventKey(part)]
  const keys = [...new Set(event.parts.flatMap(flatten))].sort()
  return keys.length === 1 ? keys[0] : JSON.stringify([event.kind, ...keys])
}

function displayValue(e: Experiment, axis: Axis, value: number): string {
  switch (e.kind) {
    case 'cards': return axis === 'group' ? suits[value] : `rank ${value}`
    case 'urn': return colors[value]
    case 'coins': return value ? 'heads' : 'tails'
    case 'walk': return value > 0 ? 'a right step' : 'a left step'
    case 'game': return value ? 'an A win' : 'a B win'
    case 'seating': return people[value]
    default: return String(value)
  }
}

const ordinal = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth']

export function describeMetric(metric: Metric, e: Experiment, r: Random): string {
  const axisName = (axis: Axis) => e.kind === 'cards' ? (axis === 'group' ? 'suits' : 'ranks') :
    e.kind === 'urn' ? 'colors' : 'results'
  switch (metric.kind) {
    case 'sum': return e.kind === 'walk' ? 'the final position' : pick(r, ['the sum', 'the total of the values'])
    case 'product': return 'the product of the values'
    case 'min': return pick(r, ['the minimum value', 'the smallest value'])
    case 'max': return pick(r, ['the maximum value', 'the largest value'])
    case 'length': return 'the number of trials before and including the final trial'
    case 'fixed': return pick(r, ['the number of people in their alphabetical positions', 'the count of people in their alphabetical seats (A in seat 1, B in seat 2, and so on)'])
    case 'peak': return 'the rightmost position visited'
    case 'floor': return 'the leftmost position visited'
    case 'distinct': return `the number of distinct ${axisName(metric.axis)}`
    case 'count': return `the number of occurrences of ${displayValue(e, metric.axis, metric.value)}`
    case 'run': return `the longest consecutive run of ${displayValue(e, metric.axis, metric.value)}`
    case 'position': {
      const position = ordinal[metric.index]
      if (e.kind === 'seating') return `the person in the ${position} seat`
      return e.kind === 'cards' ? `the ${position} card’s ${metric.axis === 'group' ? 'suit' : 'rank'}` : `the ${position} result`
    }
  }
}

function describeEvent(event: Exclude<Event, { kind: 'and' | 'or' | 'not' }>, e: Experiment, r: Random): string {
  switch (event.kind) {
    case 'test': {
      const metric = describeMetric(event.metric, e, r)
      if (event.compare === 'even') return `${metric} is even`
      if (event.compare === 'div') return `${metric} is divisible by ${event.value}`
      if (event.metric.kind === 'position' && event.compare === 'eq') {
        const value = displayValue(e, event.metric.axis, event.value)
        return `${metric} is ${e.kind === 'cards' && event.metric.axis === 'value' ? event.value : value}`
      }
      if (event.metric.kind === 'count' && event.value === 1 && event.compare === 'ge') {
        return pick(r, [`${metric} is at least one`, `${displayValue(e, event.metric.axis, event.metric.value)} appears at least once`])
      }
      return `${metric} is ${event.compare === 'eq' ? pick(r, ['exactly', 'equal to']) : event.compare === 'ge' ? pick(r, ['at least', 'no less than']) : pick(r, ['at most', 'no more than'])} ${event.value}`
    }
    case 'ascending': return `the ${e.kind === 'cards' ? (event.axis === 'group' ? 'suits in alphabetical order' : 'ranks') : 'values'} strictly increase`.replace('suits in alphabetical order strictly increase', 'suits occur in strictly increasing alphabetical order')
    case 'winner': return `${event.value ? 'A' : 'B'} wins the match`
    case 'match': {
      const same = e.kind === 'cards' ? (event.axis === 'group' ? 'suit' : 'rank') : e.kind === 'urn' ? 'color' : 'result'
      const first = ordinal[event.first]
      const second = ordinal[event.second]
      return pick(r, [`the ${first} and ${second} trials have the same ${same}`, `the ${same} on trial ${event.first + 1} matches trial ${event.second + 1}`])
    }
    case 'halves': {
      const length = Math.floor(e.length / 2)
      const noun = e.kind === 'walk' ? 'steps' : 'trials'
      const metric = event.value === undefined ? (e.kind === 'walk' ? 'the net displacement' : 'the sum of the values')
        : `the count of ${displayValue(e, event.axis, event.value)}`
      const left = `${metric} in the first ${length} ${noun}`
      const right = `the corresponding ${event.value === undefined ? (e.kind === 'walk' ? 'displacement' : 'sum') : 'count'} in the last ${length}`
      return `${left} ${event.compare === 'equal' ? 'equals' : event.compare === 'greater' ? 'exceeds' : 'differs by exactly 1 from'} ${right}`
    }
    case 'before': {
      const a = displayValue(e, event.axis, event.a)
      const b = displayValue(e, event.axis, event.b)
      return e.kind === 'seating' ? `${a} is seated before ${b}` :
        `the first result of either type (${a} or ${b}) is ${a}, with at least one of the two types appearing`
    }
    case 'adjacent': return `${people[event.a]} and ${people[event.b]} sit next to each other`
  }
}

export function formatEvent(event: Event, experiment: Experiment, random: Random): PromptCondition {
  if (event.kind === 'not') {
    return { text: 'The condition below does not hold', items: [formatEvent(event.part, experiment, random)] }
  }
  if ('parts' in event) {
    const collect = (part: Event): Event[] => part.kind === event.kind ? part.parts.flatMap(collect) : [part]
    return {
      text: event.kind === 'and' ? 'All of the following hold' : 'At least one of the following holds',
      items: event.parts.flatMap(collect).map(part => formatEvent(part, experiment, random)),
    }
  }
  const description = describeEvent(event, experiment, random)
  return { text: description[0].toUpperCase() + description.slice(1) }
}
