import { useState } from 'react'
import { categoryStats } from '../core/stats'
import type { History, Journal, Run } from '../core/storage'
import type { Trainer } from '../core/trainer'
import { secondsLabel } from './Practice'
import { DeleteSetButton } from './DeleteSetButton'
import { difficulties, isDifficulty, timedAverages } from '../core/rating'

const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Chart({ runs }: { runs: Run[] }) {
  if (!runs.length) return <p className="empty">Finish a set in this mode to see your score history.</p>
  const sorted = [...runs].sort((a, b) => a.at - b.at)
  const width = 700
  const height = 186
  const inset = 32
  const min = Math.min(0, ...sorted.map(run => run.score))
  const max = Math.max(min + 1, ...sorted.map(run => run.score))
  const timeRange = sorted.at(-1)!.at - sorted[0].at
  const points = sorted.map((run, i) => ({
    x: inset + (width - 2 * inset) * (timeRange ? (run.at - sorted[0].at) / timeRange : sorted.length === 1 ? 0.5 : i / (sorted.length - 1)),
    y: height - inset - (height - 2 * inset) * (run.score - min) / (max - min),
    run,
  }))
  return <>
    <div className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Score history from ${dateLabel.format(sorted[0].at)} to ${dateLabel.format(sorted.at(-1)!.at)}`}>
        {[inset, (height - inset) / 2 + inset / 2, height - inset].map(y =>
          <line key={y} x1={inset} y1={y} x2={width - inset} y2={y} />)}
        <text x="8" y={inset + 4}>{max}</text>
        <text x="8" y={height - inset + 4}>{min}</text>
        <polyline points={points.map(point => `${point.x},${point.y}`).join(' ')} />
        {points.map(({ x, y, run }) => <circle key={run.id} cx={x} cy={y} r="4"><title>{fullDate.format(run.at)} · {run.score}</title></circle>)}
        <text x={inset} y={height - 8}>{dateLabel.format(sorted[0].at)}</text>
        {timeRange > 0 && <text x={width - inset} y={height - 8} textAnchor="end">{dateLabel.format(sorted.at(-1)!.at)}</text>}
      </svg>
    </div>
  </>
}

function PracticeHistory({ runs, journal, trainer, history }: {
  runs: Run[]; journal: Journal; trainer: Trainer; history: History
}) {
  const [limit, setLimit] = useState(12)
  const adjusted = new Map(history.runs.map(run => [run.id, run]))
  return <section className="panel practice-history">
    <h2>Practice history</h2>
    {runs.length === 0 && <p className="muted">Completed sets will appear here.</p>}
    {runs.slice(0, limit).map(original => {
      const run = adjusted.get(original.id) ?? original
      const time = trainer.modes.find(mode => mode.id === run.mode)?.label
      const level = difficulties.find(item => item.id === run.difficulty)?.label
      const summary = trainer.rated || run.interrupted ? `${run.correct + run.wrong} answered · ${run.correct} correct` : `Score ${run.score}`
      const status = run.interrupted ? 'Incomplete' : trainer.rated && time && !run.timedOut ? 'Ended early' : undefined
      const details = [time ?? 'Earlier set', level, summary, status]
      return <div className="history-item" key={run.id}>
        <div>
          <strong>{fullDate.format(run.at)}</strong>
          <p className="muted">{details.filter(Boolean).join(' · ')}</p>
        </div>
        <DeleteSetButton journal={journal} id={run.id} />
      </div>
    })}
    {runs.length > limit && <button className="ghost" onClick={() => setLimit(limit + 12)}>Show more sets</button>}
  </section>
}

export function Recommendations({ rows, rated }: { rows: ReturnType<typeof categoryStats>; rated?: boolean }) {
  const ranked = rated
    ? rows.filter(row => row.rating !== undefined).sort((a, b) => a.rating! - b.rating!).slice(0, 5)
    : rows.filter(row => row.seen).slice(0, 5)
  return <section className="panel recommendations">
    <h2>Recommended to train</h2>
    {ranked.length ? <ol>{ranked.map(row => <li key={row.category}>
      <span>{row.category}</span><span className="muted">{rated ? `${row.rating}/100` : row.accuracy === undefined ? 'Skipped' : `${Math.round(row.accuracy * 100)}% correct`}</span>
    </li>)}</ol> : <p className="muted">Answer a few questions to see which categories need practice.</p>}
  </section>
}

export function Stats({ trainer, history, journal, initialMode }: { trainer: Trainer; history: History; journal: Journal; initialMode?: string }) {
  const [mode, setMode] = useState(initialMode ?? trainer.modes[0].id)
  const [difficulty, setDifficulty] = useState('all')
  const selectedDifficulty = isDifficulty(difficulty) ? difficulty : undefined
  const attempts = history.attempts.filter(a => a.trainer === trainer.id)
  const rows = categoryStats(attempts, trainer.categories)
  const runs = history.runs.filter(run => run.trainer === trainer.id)
  const allRuns = history.allRuns.filter(run => run.trainer === trainer.id).sort((a, b) => b.at - a.at)
  const chartRuns = runs.filter(run => run.mode === mode && (!selectedDifficulty || run.difficulty === selectedDifficulty))
  return <section className="screen">
    <div className="screen-title"><div><p className="eyebrow">{trainer.name}</p><h1>Statistics</h1></div></div>
    {trainer.rated && <section className="panel scoreboards">
      <div className="section-heading">
        <div><h2>Timed scoreboards</h2><p className="muted">Averages from sets that ran for the full time.</p></div>
        <div className="field"><label htmlFor="stats-difficulty">Difficulty</label>
          <select id="stats-difficulty" value={difficulty} onChange={event => setDifficulty(event.target.value)}>
            <option value="all">All difficulties</option>
            {difficulties.map(level => <option key={level.id} value={level.id}>{level.label}</option>)}
          </select>
        </div>
      </div>
      <div className="scoreboard-grid">
        {timedAverages(runs, selectedDifficulty).map(item => <article className="scoreboard" key={item.id}>
          <h3>{item.label}</h3>
          <strong>{item.answered?.toFixed(1) ?? '—'}</strong>
          <span>Average answered</span>
          <p className="muted">{item.correct === undefined ? 'No completed timed sets' : `${item.correct.toFixed(1)} average correct · ${item.count} ${item.count === 1 ? 'set' : 'sets'}`}</p>
        </article>)}
      </div>
    </section>}
    <section className="panel">
      <div className="section-heading"><h2>{trainer.rated ? 'Correct answers by set' : 'Score history'}</h2>
        {trainer.modes.length > 1 && <div className="field"><label htmlFor="stats-mode">{trainer.modeLabel ?? 'Mode'}</label>
          <select id="stats-mode" value={mode} onChange={event => setMode(event.target.value)}>
            {trainer.modes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </div>}
      </div>
      <Chart runs={chartRuns} />
    </section>
    <div className="dashboard-grid">
      <section className="panel"><h2>Performance by category</h2>
        <div className="table-wrap"><table className="category-table">
          <thead><tr><th>Category</th>{trainer.rated && <th aria-label="Skill / 100">Skill</th>}<th>Accuracy</th><th>Avg. time</th><th aria-label="Questions">Seen</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.category}>
            <td>{row.category}</td>{trainer.rated && <td className="category-rating">{row.rating ?? '—'}</td>}
            <td>{row.accuracy === undefined ? '—' : `${Math.round(row.accuracy * 100)}%`}</td>
            <td>{row.averageMs === undefined ? '—' : secondsLabel(row.averageMs)}</td><td>{row.seen}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <Recommendations rows={rows} rated={trainer.rated} />
    </div>
    <PracticeHistory history={history} journal={journal} trainer={trainer} runs={allRuns} />
  </section>
}
