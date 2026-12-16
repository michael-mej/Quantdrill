import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seeded } from '../../core/random'
import { generateSpec, probabilityShort, structuralHash } from './index'
import { kinds } from './experiment'
import { type Event } from './events'
import { enumerate, simulate, type Spec } from './solver'

function shape(event: Event): unknown {
  switch (event.kind) {
    case 'and':
    case 'or': return [event.kind, ...event.parts.map(part => JSON.stringify(shape(part))).sort()]
    case 'not': return ['not', shape(event.part)]
    case 'test': return [event.kind, event.metric.kind, 'axis' in event.metric ? event.metric.axis : '', event.compare]
    default: return event.kind
  }
}

test('10,000 served questions have distinct structural hashes and varied compositions', () => {
  const seen = new Set<string>()
  const shapes = new Set<string>()
  const byExperiment = new Map<string, number>()
  const categoriesSeen = new Set<string>()
  const random = seeded(0x937b61)
  for (let i = 0; i < 10_000; i++) {
    const { structure, spec, solution, categories } = generateSpec({ random, settings: {}, seen })
    assert.ok(!seen.has(structure), structure)
    assert.ok(solution.answer.d <= 1000n)
    assert.ok(solution.outcomes <= 6000)
    seen.add(structure)
    categories.forEach(category => categoriesSeen.add(category))
    const { experiment, query, given } = spec
    byExperiment.set(experiment.kind, (byExperiment.get(experiment.kind) ?? 0) + 1)
    shapes.add(JSON.stringify([
      experiment.kind, experiment.replace, Boolean(experiment.stop), query.kind,
      query.kind === 'expectation' ? query.metric.kind : shape(query.event), given ? shape(given) : null,
    ]))
  }
  assert.equal(seen.size, 10_000)
  assert.ok(shapes.size >= 1000, `Found ${shapes.size} compositions ignoring numeric parameters`)
  for (const kind of kinds) assert.ok((byExperiment.get(kind) ?? 0) >= 400, `Too few ${kind} questions`)
  assert.deepEqual(categoriesSeen, new Set(probabilityShort.categories))
})

test('Monte Carlo agrees with exact enumeration for 500 randomly generated questions', () => {
  const random = seeded(0xd127ba87)
  const seen = new Set<string>()
  const queries = new Set<string>()
  for (let i = 0; i < 500; i++) {
    const { spec, solution, structure } = generateSpec({ random, settings: {}, seen })
    seen.add(structure)
    queries.add(spec.query.kind)
    const exact = Number(solution.answer.n) / Number(solution.answer.d)
    const sample = simulate(spec, seeded(0xd03a4f + i * 17), 3500)
    const tolerance = 6 * sample.standardError + 0.0025 * sample.scale
    assert.equal(sample.eligible, 3500)
    assert.ok(Math.abs(sample.estimate - exact) <= tolerance,
      `${spec.experiment.kind} ${spec.query.kind} ${structure}: ${sample.estimate} vs ${exact} (±${tolerance})`)
  }
  assert.deepEqual(queries, new Set(['probability', 'count', 'expectation']))
})

test('adaptive requests produce questions in each requested category', () => {
  const seen = new Set<string>()
  const random = seeded(123456)
  for (const target of probabilityShort.categories) {
    for (let i = 0; i < 5; i++) {
      const question = generateSpec({ random, seen, settings: {}, target })
      assert.ok(question.categories.includes(target), target)
      seen.add(question.structure)
    }
  }
})

test('exact enumeration handles weighted early stops and urns without replacement', () => {
  const ones: Event = { kind: 'test', metric: { kind: 'count', axis: 'value', value: 1 }, compare: 'ge', value: 1 }
  const short: Event = { kind: 'test', metric: { kind: 'length' }, compare: 'eq', value: 1 }
  const spec: Spec = {
    experiment: {
      kind: 'coins', atoms: [{ value: 0, group: 0, weight: 2 }, { value: 1, group: 1, weight: 1 }],
      length: 3, replace: true, stop: { value: 1, hits: 1 },
    },
    query: { kind: 'probability', event: short },
    given: ones,
  }
  assert.equal(enumerate(spec)?.answer.toString(), '9/19')
  const urn: Spec = {
    experiment: { ...spec.experiment, kind: 'urn', length: 2, replace: false, stop: undefined },
    query: { kind: 'probability', event: ones },
  }
  assert.equal(enumerate(urn)?.answer.toString(), '2/3')
  const all: Event = { kind: 'and', parts: [ones, short] }
  assert.equal(structuralHash({ ...spec, query: { kind: 'probability', event: all } }),
    structuralHash({ ...spec, query: { kind: 'probability', event: { ...all, parts: [short, ones] } } }))
})

test('question layout preserves mixed Boolean nesting without bracket notation', async () => {
  const { formatEvent } = await import('./events')
  const experiment: Spec['experiment'] = {
    kind: 'dice', atoms: [{ value: 1, group: 1, weight: 1 }, { value: 2, group: 2, weight: 1 }], length: 2, replace: true,
  }
  const leaf: Event = { kind: 'test', metric: { kind: 'sum' }, compare: 'even', value: 0 }
  const different: Event = { kind: 'test', metric: { kind: 'sum' }, compare: 'eq', value: 3 }
  const event: Event = { kind: 'not', part: { kind: 'or', parts: [leaf, { kind: 'and', parts: [different, leaf] }] } }
  const layout = formatEvent(event, experiment, seeded(31337))
  assert.equal(layout.items?.[0].text, 'At least one of the following holds')
  assert.equal(layout.items?.[0].items?.[1].text, 'All of the following hold')
  assert.equal(layout.items?.[0].items?.[1].items?.length, 2)
  assert.doesNotMatch(layout.text, /\[|\]/)
})

test('difficulty presets mostly serve their selected level and preserve a mix', () => {
  const presets = ['easy', 'medium', 'hard', 'very-hard'] as const
  for (const [index, preset] of presets.entries()) {
    const random = seeded(72943 + index)
    const seen = new Set<string>()
    const counts = new Map<string, number>()
    for (let i = 0; i < 300; i++) {
      const result = generateSpec({ random, seen, settings: { difficulty: preset } })
      seen.add(result.structure)
      counts.set(result.level, (counts.get(result.level) ?? 0) + 1)
    }
    assert.ok((counts.get(preset) ?? 0) > 175, JSON.stringify([...counts]))
    assert.ok(counts.size >= 3, JSON.stringify([...counts]))
    if (preset === 'medium') {
      assert.ok((counts.get('very-hard') ?? 0) < 20)
      assert.ok((counts.get('easy') ?? 0) > 15)
      assert.ok((counts.get('hard') ?? 0) > 15)
    }
  }
})
