import { integer, pick, shuffle, type Random } from '../../core/random'
import { ONE, Rational } from '../../core/rational'
import type { GenerationContext, Trainer } from '../../core/trainer'

const operations = [
  { symbol: '+', category: 'Addition', calculate: (a: Rational, b: Rational) => a.add(b) },
  { symbol: '−', category: 'Subtraction', calculate: (a: Rational, b: Rational) => a.sub(b) },
  { symbol: '×', category: 'Multiplication', calculate: (a: Rational, b: Rational) => a.mul(b) },
  { symbol: '÷', category: 'Division', calculate: (a: Rational, b: Rational) => a.div(b) },
] as const
const formats = ['Integers', 'Decimals', 'Fractions'] as const
type Operation = typeof operations[number]['symbol']
const commonDenominators = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 16]

function signed(value: number, random: Random): number {
  return random() < 0.05 ? -value : value
}

function avoidRoundTens(value: number): number {
  return value % 10 === 0 ? value + 1 : value
}

function integerOperands(operation: Operation, random: Random): [Rational, Rational] {
  if (operation === '×') {
    const mix = random()
    const left = integer(random, 24, 89)
    const right = mix < 0.13 ? integer(random, 23, 79) : mix < 0.64 ? integer(random, 12, 19) : integer(random, 6, 9)
    return [new Rational(signed(avoidRoundTens(left), random)), new Rational(signed(avoidRoundTens(right), random))]
  }
  if (operation === '÷') {
    const quotient = signed(integer(random, 8, 49), random)
    const divisor = signed(integer(random, 6, 24), random)
    return [new Rational(quotient * divisor), new Rational(divisor)]
  }
  const [maxA, maxB] = pick(random, [[99, 99], [199, 99], [999, 99], [999, 499]])
  return [new Rational(signed(integer(random, 24, maxA), random)), new Rational(signed(integer(random, 17, maxB), random))]
}

function fractionalValues(denominator: number, allowUnit: boolean): Rational[] {
  const values: Rational[] = []
  for (let n = allowUnit ? 1 : 2; n <= denominator + 3; n++) {
    const value = new Rational(n, denominator)
    if (value.d === BigInt(denominator)) values.push(value)
  }
  return values
}

function fractionOperands(operation: Operation, random: Random): [Rational, Rational] {
  const additive = operation === '+' || operation === '−'
  const leftDenominator = pick(random, commonDenominators)
  const different = commonDenominators.filter(d => d !== leftDenominator)
  const related = different.filter(d => d % leftDenominator === 0 || leftDenominator % d === 0)
  const rightDenominator = pick(random, additive && related.length && random() < 0.28 ? related : different)
  const unit = random() < 0.22 ? pick(random, ['left', 'right']) : undefined
  const a = pick(random, fractionalValues(leftDenominator, unit === 'left'))
  const candidates = fractionalValues(rightDenominator, unit === 'right').filter(b =>
    (operation !== '÷' || a.n !== b.n) && (operation !== '×' || a.mul(b).compare(ONE) !== 0n))
  const b = pick(random, candidates)
  return [new Rational(signed(Number(a.n), random), a.d), new Rational(signed(Number(b.n), random), b.d)]
}

function decimalOperands(operation: Operation, random: Random): [Rational, Rational] {
  const operand = (min: number, max: number, scale: number) => new Rational(signed(integer(random, min, max), random), scale)
  if (operation === '÷') {
    if (random() < 0.22) {
      // Build a small exact quotient from two-digit significands and keep the dividend readable.
      const quotient = new Rational(avoidRoundTens(integer(random, 23, 79)), 1000)
      const divisor = new Rational(avoidRoundTens(integer(random, 11, 29)), 100)
      const negative = random() < 0.48
      return [quotient.mul(divisor), negative ? new Rational(-divisor.n, divisor.d) : divisor]
    }
    const [quotientScale, divisorScale] = pick(random, [[10, 10], [10, 100], [100, 10]])
    const quotient = operand(14, 59, quotientScale)
    const divisor = operand(12, 29, divisorScale)
    return [quotient.mul(divisor), divisor]
  }
  if (operation === '×') {
    const [leftScale, rightScale] = pick(random, [[10, 10], [10, 100], [100, 10], [100, 10], [100, 100]])
    const coefficient = (min: number, max: number) => signed(avoidRoundTens(integer(random, min, max)), random)
    return [new Rational(coefficient(13, 52), leftScale), new Rational(coefficient(12, 28), rightScale)]
  }
  const [leftScale, rightScale] = pick(random, [[10, 100], [100, 10], [100, 100], [100, 1000]])
  return [operand(24, 299, leftScale), operand(13, 199, rightScale)]
}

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

function fraction(value: Rational, factor = 1n): string {
  if (factor === 1n) return value.toString().replace('-', '−')
  return `${value.n * factor}/${value.d * factor}`.replace('-', '−')
}

function multipleChoice(
  answer: Rational, format: typeof formats[number], operation: Operation,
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
  // Practice weights favor whole numbers and fractions. Candidate reports vary by cohort.
  const mix = random()
  const format = mix < 0.45 ? 'Integers' : mix < 0.80 ? 'Fractions' : 'Decimals'
  const large = operation.symbol === '+' || operation.symbol === '−'
  const [a, b] = format === 'Integers' ? integerOperands(operation.symbol, random)
    : format === 'Fractions' ? fractionOperands(operation.symbol, random)
      : decimalOperands(operation.symbol, random)

  const result = operation.calculate(a, b)
  const blank = random()
  const extendedDivision = format === 'Decimals' && operation.symbol === '÷' && decimalPlaces(a) > 3
  const blankChance = extendedDivision ? 0 : format === 'Decimals' ? 0.12 : 0.25
  const missing = blank >= blankChance ? 'result' : blank < blankChance / 2 ? 'left' : 'right'
  const answer = missing === 'left' ? a : missing === 'right' ? b : result
  const display = format === 'Decimals' ? decimal : fraction
  const unreduced = format === 'Fractions' && random() < 0.18
    ? missing === 'left' ? 'right' : missing === 'right' ? 'left' : pick(random, ['left', 'right'])
    : undefined
  const left = unreduced === 'left' ? fraction(a, 2n) : display(a)
  const rightValue = unreduced === 'right' ? fraction(b, 2n) : display(b)
  const right = b.n < 0n ? `(${rightValue})` : rightValue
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
