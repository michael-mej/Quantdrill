import { integer, pick, shuffle } from '../../core/random'
import { ONE, Rational } from '../../core/rational'
import type { GenerationContext, Trainer } from '../../core/trainer'

const operations = [
  { symbol: '+', category: 'Addition', calculate: (a: Rational, b: Rational) => a.add(b) },
  { symbol: '−', category: 'Subtraction', calculate: (a: Rational, b: Rational) => a.sub(b) },
  { symbol: '×', category: 'Multiplication', calculate: (a: Rational, b: Rational) => a.mul(b) },
  { symbol: '÷', category: 'Division', calculate: (a: Rational, b: Rational) => a.div(b) },
]
const formats = ['Integers', 'Decimals', 'Fractions']

function decimal(value: Rational): string {
  for (const scale of [1n, 10n, 100n, 1000n, 10000n]) {
    if (scale % value.d !== 0n) continue
    const places = String(scale).length - 1
    const magnitude = String(value.abs().n * (scale / value.d)).padStart(places + 1, '0')
    const sign = value.n < 0n ? '−' : ''
    return places ? `${sign}${magnitude.slice(0, -places)}.${magnitude.slice(-places)}` : sign + magnitude
  }
  return value.toString()
}

function generate({ random, settings }: GenerationContext) {
  const operation = pick(random, operations)
  const format = pick(random, formats)
  const large = operation.symbol === '+' || operation.symbol === '−'
  const signed = (value: number) => value * (random() < 0.12 ? -1 : 1)
  const operand = (max: number) => {
    const magnitude = signed(integer(random, 2, max))
    if (format === 'Decimals') {
      const denominator = pick(random, [10, 100])
      return new Rational(magnitude % 10 === 0 ? magnitude + 1 : magnitude, denominator)
    }
    if (format === 'Fractions') {
      const denominator = pick(random, [2, 3, 4, 5, 6, 8, 9, 12])
      const numerator = signed(integer(random, 1, 2 * denominator - 1))
      return new Rational(Math.abs(numerator) === denominator ? numerator + 1 : numerator, denominator)
    }
    return new Rational(magnitude)
  }
  const b = operand(large ? 499 : 24)
  let a = operand(large ? 999 : 72)
  if (operation.symbol === '÷' && format !== 'Fractions') a = a.mul(b)
  const answer = operation.calculate(a, b)
  const display = format === 'Decimals' ? decimal : (value: Rational) => value.toString().replace('-', '−')
  const prompt = `${display(a)} ${operation.symbol} ${b.n < 0n ? `(${display(b)})` : display(b)}`
  let choices: string[] | undefined
  if (settings.answerMode === 'choice') {
    const ten = new Rational(10)
    const step = new Rational(1, answer.d)
    const near = [answer.add(step), answer.sub(step), answer.add(step.mul(new Rational(2))), answer.sub(step.mul(new Rational(2)))]
    const errors = [answer.mul(ten), answer.div(ten), answer.mul(new Rational(-1)), ...near]
    const distractors = [...new Set(errors.map(display))].filter(value => value !== display(answer))
    choices = shuffle(random, [display(answer), ...distractors.slice(0, 4)])
  }
  return {
    prompt, answer, choices, presentation: 'equation' as const, explanation: `${prompt} = ${display(answer)}.`,
    categories: [operation.category, format],
    difficulty: Number(!large) + Number(format !== 'Integers') + Number(format === 'Fractions') + Number(answer.abs().compare(ONE) > 0n),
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
