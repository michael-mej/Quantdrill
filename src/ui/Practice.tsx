import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { guest, type Attempt, type History, type Journal, type Outcome, type Run } from '../core/storage'
import { adaptiveTarget, categoryStats } from '../core/stats'
import type { Question, SessionRules, Settings, Trainer } from '../core/trainer'
import { DeleteSetButton } from './DeleteSetButton'
import { QuestionPrompt } from './QuestionPrompt'
import { difficulties, isDifficulty, probabilityRating } from '../core/rating'

interface Entry {
  attempt: Attempt
  question: Question
  input: string
}

export interface Setup {
  trainer: Trainer
  mode: string
  settings: Settings
  rules: SessionRules
}

export function secondsLabel(ms: number) {
  return `${(ms / 1000).toFixed(1)} s`
}

function timerLabel(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function playAnswerSound(audio: AudioContext, correct: boolean) {
  const now = audio.currentTime
  const duration = correct ? 0.06 : 0.18
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  tone.type = correct ? 'sine' : 'triangle'
  tone.frequency.setValueAtTime(correct ? 1350 : 145, now)
  tone.frequency.exponentialRampToValueAtTime(correct ? 650 : 90, now + duration)
  volume.gain.setValueAtTime(0.001, now)
  volume.gain.linearRampToValueAtTime(correct ? 0.12 : 0.08, now + 0.006)
  volume.gain.exponentialRampToValueAtTime(0.001, now + duration)
  tone.connect(volume).connect(audio.destination)
  tone.start(now)
  tone.stop(now + duration)
}

export function Practice({ setup, journal, history, onClose, onComplete, onStats }: {
  setup: Setup; journal: Journal; history: History; onClose: () => void; onComplete: () => void; onStats: () => void
}) {
  const { trainer, mode, settings, rules } = setup
  const [runId] = useState(() => crypto.randomUUID())
  const [question, setQuestion] = useState<Question>()
  const [entries, setEntries] = useState<Entry[]>([])
  const [answer, setAnswer] = useState('')
  const [feedback, setFeedback] = useState<Entry>()
  const [finished, setFinished] = useState<Run>()
  const [issue, setIssue] = useState('')
  const [wrongFlash, setWrongFlash] = useState<string>()
  const [remaining, setRemaining] = useState(rules.seconds ? rules.seconds * 1000 : undefined)
  const audioRef = useRef<AudioContext>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const finishRef = useRef<HTMLHeadingElement>(null)
  const started = useRef(0)
  const deadline = useRef<number | undefined>(undefined)
  const activeAttempt = useRef<string | undefined>(undefined)
  const initialized = useRef(false)

  function serve() {
    const history = journal.getHistory()
    const target = rules.adaptive
      ? adaptiveTarget(categoryStats(history.attempts.filter(a => a.trainer === trainer.id), trainer.categories), Math.random)
      : undefined
    try {
      const next = trainer.generate({ settings, seen: history.seen, random: Math.random, target })
      if (next.structure) journal.store({ id: next.structure, type: 'seen' })
      started.current = Date.now()
      activeAttempt.current = crypto.randomUUID()
      if (!deadline.current && rules.seconds) deadline.current = started.current + rules.seconds * 1000
      setQuestion(next)
      setAnswer('')
      setFeedback(undefined)
      setIssue('')
    } catch (error) {
      setQuestion(undefined)
      setFeedback(undefined)
      setIssue(error instanceof Error ? error.message : 'Could not load a question.')
    }
  }

  useEffect(() => {
    if (initialized.current) return
    initialized.current = true
    serve()
  }, [])

  useEffect(() => () => {
    const audio = audioRef.current
    audioRef.current = null
    if (audio) void audio.close().catch(() => {})
  }, [])

  async function playArithmeticFeedback(correct: boolean) {
    try {
      const audio = audioRef.current ??= new AudioContext()
      if (audio.state !== 'running') await audio.resume()
      if (audioRef.current === audio) playAnswerSound(audio, correct)
    } catch {
      // Audio availability should never interrupt a drill.
    }
  }

  useLayoutEffect(() => {
    if (finished) finishRef.current?.focus()
    else inputRef.current?.focus()
  }, [question, feedback, finished])

  function save(outcome: Outcome, value: string, timeout = false): Entry | undefined {
    if (!question || !activeAttempt.current) return
    const current = activeAttempt.current
    const now = Date.now()
    const elapsedMs = Math.min(7 * 24 * 3600 * 1000, Math.max(0, (timeout ? deadline.current ?? now : now) - started.current))
    const attempt: Attempt = {
      id: current, trainer: trainer.id, mode, at: now, elapsedMs, outcome, categories: question.categories,
      runId, questionNumber: entries.length + 1, difficulty: question.level,
    }
    try {
      const { id, ...data } = attempt
      journal.store({ id, type: 'attempt', data })
    } catch {
      setIssue('History could not be saved. Free some browser storage and try again.')
      return
    }
    activeAttempt.current = undefined
    setIssue('')
    return { attempt, question, input: value }
  }

  function finish(all: Entry[], timedOut = false) {
    if (finished) return
    if (!started.current) {
      onClose()
      return
    }
    const correct = all.filter(e => e.attempt.outcome === 'correct').length
    const wrong = all.filter(e => e.attempt.outcome === 'wrong').length
    const run: Run = {
      id: runId, trainer: trainer.id, mode, at: Date.now(),
      score: correct - (rules.penalize ? wrong : 0), correct, wrong, skipped: all.length - correct - wrong, penalize: rules.penalize,
      questionLimit: rules.count, difficulty: isDifficulty(settings.difficulty) ? settings.difficulty : undefined, timedOut,
    }
    const { id, ...data } = run
    try {
      journal.store({ id, type: 'run', data })
      setFinished(run)
      setIssue('')
      onComplete()
    } catch {
      setIssue('The set summary could not be saved. Free some browser storage and try again.')
    }
  }

  function advance(all: Entry[]) {
    if (rules.count !== undefined && all.length >= rules.count) finish(all)
    else serve()
  }

  function endTimed() {
    if (finished) return
    if (activeAttempt.current) {
      const missed = save('skip', '', true)
      if (!missed) return
      const all = [...entries, missed]
      setEntries(all)
      finish(all, true)
    } else {
      finish(entries, true)
    }
  }

  function submit(skip = false, choiceIndex?: number) {
    if (finished || !question) return
    if (deadline.current && Date.now() >= deadline.current) {
      endTimed()
      return
    }
    if (feedback) {
      advance(entries)
      return
    }
    if (!skip && !activeAttempt.current) {
      if (rules.count !== undefined && entries.length >= rules.count) finish(entries)
      return
    }
    const index = choiceIndex ?? (/^[1-5]$/.test(answer.trim()) ? Number(answer.trim()) - 1 : -1)
    const selected = question.choices ? question.choices[index] : answer
    const correct = skip || selected === undefined ? undefined : trainer.check(question, selected)
    if (!skip && correct === undefined) {
      setIssue(question.choices ? 'Choose an answer by entering its number.' : 'Enter a number, fraction or percentage.')
      inputRef.current?.focus()
      return
    }
    const entry = save(skip ? 'skip' : correct ? 'correct' : 'wrong', skip ? '' : selected ?? '')
    if (!entry) return
    if (trainer.id === 'arithmetic' && correct !== undefined) {
      if (!correct) setWrongFlash(entry.attempt.id)
      void playArithmeticFeedback(correct)
    }
    const all = [...entries, entry]
    setEntries(all)
    if (rules.count !== undefined && all.length >= rules.count) {
      if (rules.feedback) setFeedback(entry)
      finish(all)
    } else if (rules.feedback) setFeedback(entry)
    else advance(all)
  }

  useEffect(() => {
    if (finished || !deadline.current) return
    const tick = () => {
      const left = Math.max(0, deadline.current! - Date.now())
      setRemaining(left)
      if (!left) endTimed()
    }
    const interval = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [question, entries, finished])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || finished) return
      if (event.key === 'Escape') finish(entries)
      if (event.key.toLowerCase() === 's' && !feedback && activeAttempt.current) {
        event.preventDefault()
        submit(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const modeLabel = trainer.modes.find(item => item.id === mode)?.label
  const presetLabel = difficulties.find(item => item.id === settings.difficulty)?.label
  const sessionLabel = [modeLabel, presetLabel, rules.adaptive ? 'Adaptive' : undefined].filter(Boolean).join(' · ')
  const answerFlash = wrongFlash && <div key={wrongFlash} className="wrong-answer-flash" aria-hidden="true" />
  if (finished) {
    const run = history.runs.find(item => item.id === finished.id) ?? finished
    const avg = entries.reduce((sum, e) => sum + e.attempt.elapsedMs, 0) / entries.length
    const answered = run.correct + run.wrong
    const rows = categoryStats(entries.map(e => e.attempt), trainer.categories).filter(row => row.seen)
    return <section className="screen practice-width">
      {answerFlash}
      <div className="screen-title"><div><p className="eyebrow">{sessionLabel}</p><h1 ref={finishRef} tabIndex={-1}>Set complete</h1></div></div>
      <div className="result-actions">
        <button className="primary" onClick={onClose}>Back to trainer</button>
        <button className="secondary" onClick={onStats}>View statistics</button>
        <DeleteSetButton journal={journal} id={finished.id} onDeleted={onStats} />
      </div>
      <div className="result-grid">
        <div><span>{trainer.rated ? 'Answered' : 'Score'}</span><strong>{trainer.rated ? answered : run.score}</strong></div>
        <div><span>Accuracy</span><strong>{answered ? Math.round(run.correct / answered * 100) + '%' : '—'}</strong></div>
        <div><span>Avg. time</span><strong>{entries.length ? secondsLabel(avg) : '—'}</strong></div>
        <div><span>Skipped</span><strong>{run.skipped}</strong></div>
      </div>
      {rows.length > 0 && <section className="panel"><h2>Time by category</h2><div className="table-wrap"><table><thead><tr><th>Category</th><th>Questions</th><th>Avg. time</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.category}><td>{row.category}</td><td>{row.seen}</td><td>{secondsLabel(row.averageMs!)}</td></tr>)}</tbody>
      </table></div></section>}
      <section className="panel review"><h2>Review questions</h2>
        {entries.map((entry, index) => {
          const outcome = entry.attempt.outcome === 'correct' ? 'Correct' : entry.attempt.outcome === 'wrong' ? 'Incorrect' : 'Skipped'
          const rating = probabilityRating(entry.attempt)
          const finalFeedback = rules.feedback && index === entries.length - 1
          return <details className="review-row" key={entry.attempt.id} open={entry.attempt.outcome !== 'correct' || finalFeedback ? true : undefined}>
            <summary>Question {index + 1} · {outcome}{rating === undefined ? '' : ` · ${rating}/100`}</summary>
            <QuestionPrompt question={entry.question} />
            <p className="muted">{entry.input ? `Your answer: ${entry.input} · ` : ''}<span className="correct-answer">Correct answer: {entry.question.answer.toString()}</span></p>
            <p className="muted">{entry.question.explanation}</p>
          </details>
        })}
      </section>
    </section>
  }

  const number = entries.length + (feedback || !activeAttempt.current ? 0 : 1)
  return <section className="screen practice-width">
    {answerFlash}
    <div className="screen-title"><div><p className="eyebrow">{trainer.name}</p><h1>{sessionLabel}</h1></div><button className="ghost" onClick={() => finish(entries)}>Finish <kbd>Esc</kbd></button></div>
    <div className="practice-meta">
      <span>{number ? `Question ${number}${rules.count ? ` / ${rules.count}` : ''}` : 'Getting question'}</span>
      <span className={remaining !== undefined && remaining <= 15_000 ? 'urgent' : ''}>{remaining === undefined ? `${entries.length} completed` : timerLabel(remaining)}</span>
    </div>
    {rules.count && <progress value={entries.length} max={rules.count} aria-label="Questions completed" />}
    <div className="panel problem">
      {question ? <>
        <QuestionPrompt id="question-prompt" question={question} />
        <form onSubmit={event => { event.preventDefault(); submit() }}>
          {question.choices && <div className="choices" aria-label="Answer choices">{question.choices.map((choice, index) =>
            <button key={choice} type="button" className={answer === String(index + 1) ? 'choice selected' : 'choice'}
              disabled={Boolean(feedback)} onClick={() => submit(false, index)}>
              <kbd>{index + 1}</kbd>{choice}
            </button>)}</div>}
          <label htmlFor="answer">{question.choices ? 'Choice number' : 'Your answer'}</label>
          <div className="answer-row">
            <input id="answer" ref={inputRef} value={answer} onChange={event => { setAnswer(event.target.value); setIssue('') }}
              readOnly={Boolean(feedback)} autoComplete="off" autoCapitalize="off" spellCheck={false}
              inputMode={question.choices ? 'numeric' : 'text'} enterKeyHint={feedback ? 'next' : 'go'}
              placeholder={question.choices ? '1–5' : 'e.g. 3/8'} aria-invalid={Boolean(issue)} aria-describedby="question-prompt" />
            <button className="primary" type="submit">{feedback ? 'Next' : 'Submit'} <kbd>↵</kbd></button>
          </div>
        </form>
        <div className="feedback" aria-live="polite">
          {feedback && <><strong className={feedback.attempt.outcome === 'wrong' ? 'urgent' : 'correct-answer'}>
            {feedback.attempt.outcome === 'correct' ? 'Correct' : feedback.attempt.outcome === 'skip' ? 'Skipped' : 'Incorrect'} · {question.answer.toString()}
          </strong>
          <QuestionRating attempt={feedback.attempt} />
          <p>{question.explanation}</p></>}
          {issue && <p className="urgent">{issue}</p>}
        </div>
        {!feedback && activeAttempt.current && <button className="ghost skip" onClick={() => submit(true)}>Skip <kbd>S</kbd></button>}
      </> : <><p className="muted" role="status">{issue || 'Loading question…'}</p>{issue && <button className="secondary" onClick={serve}>Try again</button>}</>}
    </div>
    {journal.scope === guest && <p className="device-note">Progress is saved on this device.</p>}
  </section>
}

function QuestionRating({ attempt }: { attempt: Attempt }) {
  const score = probabilityRating(attempt)
  if (score === undefined) return null
  return <p className="question-rating">
    <strong>{score}<span>/100</span></strong>
    <span>{difficulties.find(item => item.id === attempt.difficulty)?.label}</span>
  </p>
}
