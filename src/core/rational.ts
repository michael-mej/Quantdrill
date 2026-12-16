function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  while (b) [a, b] = [b, a % b]
  return a
}

export class Rational {
  readonly n: bigint
  readonly d: bigint

  constructor(n: bigint | number, d: bigint | number = 1n) {
    const numerator = BigInt(n)
    const denominator = BigInt(d)
    if (!denominator) throw new RangeError('Denominator cannot be zero')
    const divisor = gcd(numerator, denominator) * (denominator < 0n ? -1n : 1n)
    this.n = numerator / divisor
    this.d = denominator / divisor
  }

  static parse(input: string): Rational | undefined {
    const value = input.trim().replaceAll('−', '-')
    if (value.length > 100) return
    const fraction = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(value)
    if (fraction) {
      const denominator = BigInt(fraction[2])
      return denominator === 0n ? undefined : new Rational(BigInt(fraction[1]), denominator)
    }
    const decimal = /^([+-]?)(\d*)(?:\.(\d*))?(\s*%)?$/.exec(value)
    if (!decimal || !(decimal[2] || decimal[3])) return
    const digits = decimal[3] ?? ''
    const numerator = BigInt((decimal[2] || '0') + digits) * (decimal[1] === '-' ? -1n : 1n)
    return new Rational(numerator, 10n ** BigInt(digits.length + (decimal[4] ? 2 : 0)))
  }

  add(other: Rational): Rational { return new Rational(this.n * other.d + other.n * this.d, this.d * other.d) }
  sub(other: Rational): Rational { return this.add(new Rational(-other.n, other.d)) }
  mul(other: Rational): Rational { return new Rational(this.n * other.n, this.d * other.d) }
  div(other: Rational): Rational { return new Rational(this.n * other.d, this.d * other.n) }
  abs(): Rational { return new Rational(this.n < 0n ? -this.n : this.n, this.d) }
  compare(other: Rational): bigint { return this.n * other.d - other.n * this.d }
  toString(): string { return this.d === 1n ? String(this.n) : `${this.n}/${this.d}` }
}

export const ZERO = new Rational(0)
export const ONE = new Rational(1)
