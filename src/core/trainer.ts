import type { Random } from './random'
import type { Rational } from './rational'
import type { Difficulty } from './rating'

export interface PromptCondition {
  text: string
  items?: PromptCondition[]
}

export interface Question {
  prompt: string
  layout?: { setup: string; given?: PromptCondition; ask: string; event?: PromptCondition }
  answer: Rational
  explanation: string
  categories: string[]
  difficulty: number
  level?: Difficulty
  presentation?: 'equation'
  choices?: string[]
  structure?: string
}

export interface Mode {
  id: string
  label: string
}

export type Settings = Record<string, string | number>
export type Setting =
  | { key: string; label: string; default: number; min: number; max: number }
  | { key: string; label: string; default: string; options: Mode[] }

export interface GenerationContext {
  random: Random
  settings: Settings
  seen: ReadonlySet<string>
  target?: string
}

export interface SessionRules {
  count?: number
  seconds?: number
  penalize: boolean
  feedback: boolean
  adaptive?: boolean
}

export interface Trainer {
  id: string
  name: string
  description: string
  categories: readonly string[]
  modes: readonly Mode[]
  modeLabel?: string
  rated?: boolean
  settings(mode: string): readonly Setting[]
  rules(mode: string, settings: Settings): SessionRules
  generate(context: GenerationContext): Question
  check(question: Question, input: string): boolean | undefined
}
