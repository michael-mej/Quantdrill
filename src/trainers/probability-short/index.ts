import { integer, pick, seeded, type Random } from '../../core/random'
import { ONE, Rational, ZERO } from '../../core/rational'
import type { GenerationContext, PromptCondition, Trainer } from '../../core/trainer'
import { difficulties, isDifficulty, probabilityTimes, type Difficulty } from '../../core/rating'
import { describeMetric, eventKey, formatEvent, sampleAtom, sampleMetric, type Event } from './events'
import { describeExperiment, kinds, makeExperiment, type Kind } from './experiment'
import { enumerate, simulate, type Query, type Solution, type Spec } from './solver'

const experimentTags: Record<Kind, string> = {
  dice: 'Dice', coins: 'Coins', cards: 'Cards', urn: 'Urns',
  seating: 'Permutations', integers: 'Random integers', walk: 'Random walks', game: 'Sequential games',
}
const concepts = [
  'Conditional probability', 'Complement', 'Inclusion–exclusion', 'Without replacement',
  'Symmetry', 'Stopping rules', 'Expectation', 'Counting', 'Order and runs', 'Parity and divisibility',
]

function tagsFor(spec: Spec, symmetry: boolean): string[] {
  const tags = new Set([experimentTags[spec.experiment.kind]])
  if (spec.given) tags.add('Conditional probability')
  if (symmetry) tags.add('Symmetry')
  if (spec.experiment.stop) tags.add('Stopping rules')
  if (!spec.experiment.replace && spec.experiment.kind !== 'seating') tags.add('Without replacement')
  const visit = (event: Event) => {
    switch (event.kind) {
      case 'not': tags.add('Complement'); visit(event.part); break
      case 'or': tags.add('Inclusion–exclusion'); event.parts.forEach(visit); break
      case 'and': event.parts.forEach(visit); break
      case 'before':
      case 'ascending':
      case 'adjacent':
      case 'halves':
      case 'match': tags.add('Order and runs'); break
      case 'test':
        if (event.compare === 'even' || event.compare === 'div') tags.add('Parity and divisibility')
        if (event.metric.kind === 'run' || event.metric.kind === 'position') tags.add('Order and runs')
        break
    }
  }
  if (spec.query.kind === 'expectation') tags.add('Expectation')
  else {
    if (spec.query.kind === 'count') tags.add('Counting')
    visit(spec.query.event)
  }
  if (spec.given) visit(spec.given)
  return [...tags]
}

function compose(random: Random, target?: string): { spec: Spec; symmetry: boolean } {
  const targetedKind = kinds.find(kind => experimentTags[kind] === target)
  const symmetry = target === 'Symmetry' || (!target && random() < 0.08)
  const kind = targetedKind ?? (symmetry ? 'seating' : target === 'Counting' ?
    pick(random, ['dice', 'integers', 'seating'] as const) : target === 'Without replacement' ?
    pick(random, ['urn', 'cards', 'integers'] as const) : target === 'Parity and divisibility' ?
    pick(random, ['dice', 'cards', 'integers'] as const) : target === 'Stopping rules' ?
    pick(random, ['coins', 'dice', 'game'] as const) : pick(random, kinds))
  const experiment = makeExperiment(random, kind, target === 'Without replacement' ? false : undefined)
  if (target === 'Counting') experiment.atoms.forEach(atom => { atom.weight = 1 })

  const stopRoll = !experiment.stop && (kind === 'coins' || kind === 'dice') && experiment.length >= 3 &&
    (target === 'Stopping rules' || (target !== 'Counting' && random() < 0.12))
  if (stopRoll) experiment.stop = { value: pick(random, experiment.atoms).value, hits: 1 }
  const switchedReplacement = !experiment.replace && kind !== 'seating'
  let twistBudget = 2 - Number(stopRoll) - Number(symmetry) - Number(switchedReplacement)
  const canCount = !experiment.stop && experiment.atoms.every(atom => atom.weight === 1)
  const queryKind = target === 'Expectation' || (!target && twistBudget > 0 && random() < 0.12) ? 'expectation'
    : canCount && (target === 'Counting' || (!target && twistBudget > 0 && random() < 0.09)) ? 'count' : 'probability'
  if (queryKind !== 'probability') twistBudget--

  const atom = () => sampleAtom(experiment, random)
  const composition = (depth: number): Event => {
    if (depth === 0 || random() > (depth === 1 ? 0.42 : 0.58)) return atom()
    return {
      kind: pick(random, ['and', 'or']),
      parts: [composition(depth - 1), composition(depth - 1)],
    }
  }
  let event = composition(2)
  if (symmetry) {
    const [a, b] = experiment.atoms.map(x => x.value)
    const c = integer(random, 2, experiment.length - 1)
    const before: Event = { kind: 'before', axis: 'value', a, b }
    event = pick(random, [before, { kind: 'and', parts: [before, { kind: 'adjacent', axis: 'value', a: b, b: c }] }])
  }
  if (target === 'Inclusion–exclusion') event = { kind: 'or', parts: [atom(), composition(1)] }
  if (twistBudget > 0 && (target === 'Complement' || !target && random() < 0.14)) {
    event = { kind: 'not', part: event }
    twistBudget--
  }

  const query: Query = queryKind === 'expectation' ? { kind: 'expectation', metric: sampleMetric(experiment, random) }
    : { kind: queryKind, event }
  const given: Event | undefined = queryKind !== 'count' && twistBudget > 0 &&
    (target === 'Conditional probability' || !target && !symmetry && random() < 0.27)
    ? random() < 0.35
      ? { kind: 'test', metric: { kind: 'count', axis: 'value', value: pick(random, experiment.atoms).value }, compare: 'ge', value: 1 }
      : composition(1)
    : undefined

  return { spec: { experiment, query, given }, symmetry }
}

export function structuralHash(spec: Spec): string {
  const { experiment, query, given } = spec
  const key = JSON.stringify([
    experiment, query.kind, query.kind === 'expectation' ? query.metric : eventKey(query.event),
    given && eventKey(given),
  ])
  // Two independently updated 64-bit halves keep collision risk negligible across devices.
  let a = 0xcbf29ce484222325n
  let b = 0x84222325cbf29ce4n
  for (let i = 0; i < key.length; i++) {
    a = BigInt.asUintN(64, (a ^ BigInt(key.charCodeAt(i))) * 0x100000001b3n)
    b = BigInt.asUintN(64, (b ^ BigInt(key.charCodeAt(key.length - 1 - i))) * 0x100000001b3n)
  }
  return a.toString(16).padStart(16, '0') + b.toString(16).padStart(16, '0')
}

export function generateSpec({ random, settings, seen, target }: GenerationContext) {
  const denominator = BigInt(Number(settings.denominator ?? 1000))
  const difficulty = isDifficulty(settings.difficulty) ? drawDifficulty(settings.difficulty, random) : undefined
  for (let trial = 0; trial < 1200; trial++) {
    const preferred = trial < 100 ? target : undefined
    const { spec, symmetry } = compose(random, preferred)
    const categories = tagsFor(spec, symmetry)
    if (preferred && !categories.includes(preferred)) continue
    if (spec.given && spec.query.kind !== 'expectation' && complexity(spec.query.event) + complexity(spec.given) > 5) continue
    const solution = enumerate(spec)
    if (!solution) continue
    const { answer, weight, eligible, redundant } = solution
    if (answer.compare(ZERO) === 0n || answer.compare(ONE) === 0n || answer.d > denominator || redundant) continue
    if (spec.given && (eligible === weight || eligible * 25n < weight)) continue
    const level = assessDifficulty(spec, solution)
    if (difficulty && trial < 1100 && level !== difficulty) continue
    const structure = structuralHash(spec)
    if (!seen.has(structure)) return { spec, solution, categories, structure, level }
  }
  throw new Error('Could not find a new question for these settings. Try a higher denominator limit.')
}

function complexity(event: Event): number {
  if (event.kind === 'and' || event.kind === 'or') return event.parts.reduce((sum, part) => sum + complexity(part), 0)
  if (event.kind === 'not') return 0.5 + complexity(event.part)
  if (event.kind === 'halves' || event.kind === 'ascending' || event.kind === 'winner') return 1.7
  if (event.kind === 'test' && ['run', 'fixed', 'peak', 'floor', 'product'].includes(event.metric.kind)) return 1.7
  return 1
}

function assessDifficulty({ experiment, query, given }: Spec, solution: Solution): Difficulty {
  const main = query.kind === 'expectation' ? 2.4 : complexity(query.event)
  const condition = given ? 1.2 + complexity(given) : 0
  const size = Math.log2(solution.outcomes) * 0.22
  const score = main + condition + size + (experiment.stop ? 0.8 : 0)
  if (score < 2.65) return 'easy'
  if (score < 4.05) return 'medium'
  if (score < 5.75) return 'hard'
  return 'very-hard'
}

function drawDifficulty(preset: Difficulty, random: Random): Difficulty {
  const weights = {
    easy: [82, 16, 2, 0],
    medium: [14, 69, 15, 2],
    hard: [2, 16, 69, 13],
    'very-hard': [0, 3, 17, 80],
  }
  let roll = random() * 100
  for (const [index, weight] of weights[preset].entries()) {
    roll -= weight
    if (roll < 0) return difficulties[index].id
  }
  return preset
}

function explain(spec: Spec, result: Solution): string {
  const { experiment: e, query, given } = spec
  const { answer, eligible, weightedValue } = result
  if (query.kind === 'count') return `Exactly ${answer} of the ${eligible} ordered outcomes satisfy the event.`
  if (query.kind === 'expectation') return `Multiply each possible value by its probability${given ? ' within the given event' : ''} and add: ${weightedValue}/${eligible} = ${answer}.`
  if (!given && query.event.kind === 'before' && e.kind === 'seating') return 'The two people are equally likely to appear in either relative order, so the probability is 1/2.'
  if (query.event.kind === 'not') return `Subtract the chance that the condition holds from 1. That gives 1 − ${eligible - weightedValue}/${eligible} = ${answer}.`
  if (query.event.kind === 'or') return `Count outcomes that satisfy either condition once, including the overlap: ${weightedValue}/${eligible} = ${answer}.`
  if (given) return `Restrict to outcomes satisfying the condition, then divide the joint weight by the condition’s weight: ${weightedValue}/${eligible} = ${answer}.`
  if (!e.stop && (!e.replace || e.atoms.every(a => a.weight === 1))) {
    return `Divide the ${weightedValue} favorable ordered outcomes by the ${eligible} equally likely outcomes to get ${answer}.`
  }
  return `Add the probability weights of the favorable paths: ${weightedValue} of ${eligible}, giving ${answer}.`
}

function generate(context: GenerationContext) {
  const { spec, solution, categories, structure, level } = generateSpec(context)
  const { random } = context
  const { experiment, given, query } = spec
  const condition = given && formatEvent(given, experiment, random)
  const event = query.kind === 'expectation' ? undefined : formatEvent(query.event, experiment, random)
  const setup = describeExperiment(experiment, random)
  const ask = query.kind === 'expectation'
    ? `What is the expected value of ${describeMetric(query.metric, experiment, random)}?`
    : query.kind === 'count'
      ? 'How many ordered outcomes satisfy this event?'
      : pick(random, ['What is the probability of this event?', 'What is the chance of this event?'])
  const asText = (node: PromptCondition): string => [node.text, ...(node.items?.map(asText) ?? [])].join('\n')
  if (import.meta.env?.DEV) {
    const sample = simulate(spec, seeded(parseInt(structure.slice(0, 8), 16)), 800)
    const exact = Number(solution.answer.n) / Number(solution.answer.d)
    if (Math.abs(sample.estimate - exact) > 7 * sample.standardError + 0.025 * sample.scale) {
      console.warn('Probability simulation differs from enumeration', { structure, exact, estimate: sample.estimate })
    }
  }
  return {
    prompt: [setup, condition && `Given\n${asText(condition)}`, ask, event && asText(event)].filter(Boolean).join('\n'),
    layout: { setup, given: condition, ask, event },
    answer: solution.answer,
    explanation: explain(spec, solution),
    categories, structure, level,
    difficulty: difficulties.findIndex(item => item.id === level) + 1,
  }
}

export const probabilityShort: Trainer = {
  id: 'probability-short',
  name: 'Short-term probability',
  description: 'Practice probability, counting and expected value.',
  categories: [...Object.values(experimentTags), ...concepts],
  modes: probabilityTimes,
  modeLabel: 'Time',
  rated: true,
  settings: () => [
    { key: 'difficulty', label: 'Difficulty', default: 'medium', options: [...difficulties] },
    { key: 'targeting', label: 'Question selection', default: 'mixed', options: [
      { id: 'mixed', label: 'Mixed topics' }, { id: 'adaptive', label: 'Adaptive' },
    ] },
    { key: 'denominator', label: 'Maximum denominator', default: 1000, min: 2, max: 10000 },
  ],
  rules: (mode, settings) => ({
    seconds: (mode === '10' ? 10 : 7) * 60,
    penalize: false, feedback: true, adaptive: settings.targeting === 'adaptive',
  }),
  check: (question, input) => {
    const value = Rational.parse(input)
    return value && value.sub(question.answer).abs().mul(new Rational(200)).compare(question.answer.abs()) <= 0n
  },
  generate,
}
