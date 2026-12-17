import { integer, pick, shuffle, type Random } from '../../core/random'
import { ONE, Rational } from '../../core/rational'
import type { GenerationContext, Trainer } from '../../core/trainer'

const operations = [
  { symbol: '+', category: 'Addition', calculate: (a: Rational, b: Rational) => a.add(b) },
  { symbol: '−', category: 'Subtraction', calculate: (a: Rational, b: Rational) => a.sub(b) },
  { symbol: '×', category: 'Multiplication', calculate: (a: Rational, b: Rational) => a.mul(b) },
  { symbol: '÷', category: 'Division', calculate: (a: Rational, b: Rational) => a.div(b) },
]
const formats = ['Integers', 'Decimals', 'Fractions'] as const
const commonDenominators = [2, 3, 4, 5, 6, 8, 10, 12]

function decimalPlaces(value: Rational): number {
  for (let places = 0; places <= 8; places++) {
    if (10n ** BigInt(places) % value.d === 0n) return places
  }
  throw new RangeError('Expected a terminating decimal')
}

function decimal(value: Rational, places = decimalPlaces(value)): string {
  const scale = 10n ** BigInt(places)
  const magnitude = String(value.abs().n * (scale / value.d)).padStart(places + 1, '0')
  const sign = value.n < 0n ? '−' : ''
  return places ? `${sign}${magnitude.slice(0, -places)}.${magnitude.slice(-places)}` : sign + magnitude
}

function fraction(value: Rational): string {
  return value.toString().replace('-', '−')
}

function multipleChoice(
  answer: Rational, format: typeof formats[number], operation: string,
  operands: readonly [Rational, Rational], random: Random,
): string[] {
  const places = format === 'Decimals' ? decimalPlaces(answer) : 0
  const fractional = format === 'Fractions' && answer.d !== 1n
  const scale = fractional ? answer.d * (answer.abs().n < 20n ? 8n : 1n) : 10n ** BigInt(places)
  const step = new Rational(1n, scale)
  const nearby = shuffle(random, [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5])
    .map(offset => answer.add(step.mul(new Rational(offset))))
  const [a, b] = operands
  const slips = operation === '×' ? [a.abs(), b.abs()]
    : operation === '÷' ? [ONE, step.mul(new Rational(10))]
      : [step.mul(new Rational(9)), step.mul(new Rational(10)), step.mul(new Rational(11))]
  const candidates = shuffle(random, slips.flatMap(slip => [answer.add(slip), answer.sub(slip)]))
  const relativeLimit = answer.abs().div(new Rational(8))
  const nearbyLimit = step.mul(new Rational(5))
  const limit = relativeLimit.compare(nearbyLimit) >= 0n ? relativeLimit : nearbyLimit
  const display = format === 'Decimals' ? (value: Rational) => decimal(value, places) : fraction

  const options = new Set([display(answer)])
  const plausible = (value: Rational) => scale % value.d === 0n
    && (!fractional || value.d !== 1n)
    && (answer.n === 0n || (answer.n > 0n ? value.n > 0n : value.n < 0n))
    && value.sub(answer).abs().compare(limit) <= 0n
  const close = nearby.filter(plausible)
  for (const value of [...close.slice(0, 2), ...candidates.filter(plausible), ...close.slice(2)]) {
    options.add(display(value))
    if (options.size === 5) break
  }
  return shuffle(random, [...options])
}

function generate({ random, settings }: GenerationContext) {
  const operation = pick(random, operations)
  const format = pick(random, formats)
  const large = operation.symbol === '+' || operation.symbol === '−'
  const signed = (value: number) => value * (random() < 0.05 ? -1 : 1)
  const operand = (max: number) => {
    const magnitude = signed(integer(random, 2, max))
    if (format === 'Decimals') return new Rational(magnitude, pick(random, [10, 100, 100, 1000]))
    return new Rational(magnitude)
  }
  const fractionOperand = (denominator: number) => {
    const numerator = integer(random, 1, Math.min(denominator + 3, 13))
    return new Rational(signed(numerator === denominator ? numerator + 1 : numerator), denominator)
  }
  const [maxA, maxB] = large
    ? pick(random, [[99, 99], [199, 99], [999, 99], [999, 499]])
    : operation.symbol === '×' ? pick(random, [[36, 12], [72, 9], [48, 29]]) : [52, 20]

  let a: Rational
  let b: Rational
  if (format === 'Fractions') {
    const denominator = pick(random, commonDenominators)
    const related = commonDenominators.filter(value => value % denominator === 0 || denominator % value === 0)
    a = fractionOperand(denominator)
    b = fractionOperand(pick(random, large && random() < 0.7 ? related : commonDenominators))
  } else {
    a = operand(maxA)
    b = operand(maxB)
    if (operation.symbol === '÷') a = a.mul(b)
  }

  const result = operation.calculate(a, b)
  const missing = pick(random, ['result', 'result', 'result', 'result', 'result', 'result', 'left', 'right'])
  const answer = missing === 'left' ? a : missing === 'right' ? b : result
  const display = format === 'Decimals' ? decimal : fraction
  const left = display(a)
  const right = b.n < 0n ? `(${display(b)})` : display(b)
  const expression = `${left} ${operation.symbol} ${right}`
  const prompt = missing === 'result' ? expression
    : `${missing === 'left' ? '?' : left} ${operation.symbol} ${missing === 'right' ? '?' : right} = ${display(result)}`
  return {
    prompt, answer, presentation: 'equation' as const, explanation: `${expression} = ${display(result)}.`,
    choices: settings.answerMode === 'choice' ? multipleChoice(answer, format, operation.symbol, [a, b], random) : undefined,
    categories: [operation.category, format],
    difficulty: Number(!large) + Number(format !== 'Integers') + Number(format === 'Fractions')
      + Number(answer.abs().compare(ONE) > 0n) + Number(missing !== 'result'),
  }
}

export const arithmetic: Trainer = {
  id: 'arithmetic',
  name: 'Optiver 80-in-1',
  description: 'Mental arithmetic with integers, decimals and fractions.',
  categories: [...operations.map(operation => operation.category), ...formats],
  modes: [{ id: 'set', label: 'Timed set' }],
  settings: () => [
    { key: 'count', label: 'Questions', default: 80, min: 1, max: 300 },
    { key: 'minutes', label: 'Minutes', default: 8, min: 1, max: 120 },
    { key: 'answerMode', label: 'Answer mode', default: 'typed', options: [
      { id: 'typed', label: 'Typed answer' }, { id: 'choice', label: 'Multiple choice' },
    ] },
    { key: 'penalty', label: 'Scoring', default: 'subtract', options: [
      { id: 'subtract', label: 'Correct − wrong' }, { id: 'none', label: 'Correct only' },
    ] },
  ],
  rules: (_mode, settings) => ({
    count: Number(settings.count), seconds: Number(settings.minutes) * 60,
    penalize: settings.penalty === 'subtract', feedback: false,
  }),
  generate,
  check: (question, input) => {
    const value = Rational.parse(input)
    return value && question.answer.compare(value) === 0n
  },
}
