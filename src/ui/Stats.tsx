import { useState } from 'react'
import { categoryStats } from '../core/stats'
import type { History, Run } from '../core/storage'
import type { Trainer } from '../core/trainer'
import { secondsLabel } from './Practice'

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
    <details className="past-sets"><summary>View set scores</summary><div className="table-wrap"><table>
      <thead><tr><th>Completed</th><th>Score</th><th>Correct</th><th>Wrong</th><th>Skipped</th></tr></thead>
      <tbody>{sorted.reverse().map(run => <tr key={run.id}><td>{fullDate.format(run.at)}</td><td>{run.score}</td><td>{run.correct}</td><td>{run.wrong}</td><td>{run.skipped}</td></tr>)}</tbody>
    </table></div></details>
  </>
}

export function Recommendations({ rows }: { rows: ReturnType<typeof categoryStats> }) {
  const ranked = rows.filter(row => row.seen).slice(0, 5)
  return <section className="panel recommendations">
    <h2>Recommended to train</h2>
    {ranked.length ? <ol>{ranked.map(row => <li key={row.category}>
      <span>{row.category}</span><span className="muted">{row.accuracy === undefined ? 'Skipped' : `${Math.round(row.accuracy * 100)}% correct`}</span>
    </li>)}</ol> : <p className="muted">Answer a few questions to see which categories need practice.</p>}
  </section>
}

export function Stats({ trainer, history }: { trainer: Trainer; history: History }) {
  const [mode, setMode] = useState(trainer.modes[0].id)
  const attempts = history.attempts.filter(a => a.trainer === trainer.id)
  const rows = categoryStats(attempts.filter(a => a.mode === mode), trainer.categories)
  const ranked = categoryStats(attempts, trainer.categories)
  return <section className="screen">
    <div className="screen-title"><div><p className="eyebrow">{trainer.name}</p><h1>Statistics</h1></div>
      <div className="field"><label htmlFor="stats-mode">Mode</label><select id="stats-mode" value={mode} onChange={e => setMode(e.target.value)}>
        {trainer.modes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
      </select></div>
    </div>
    <section className="panel"><h2>Score history</h2><Chart runs={history.runs.filter(run => run.trainer === trainer.id && run.mode === mode)} /></section>
    <div className="dashboard-grid">
      <section className="panel"><h2>Performance by category</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Category</th><th>Accuracy</th><th>Avg. time</th><th>Questions</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.category}>
            <td>{row.category}</td><td>{row.accuracy === undefined ? '—' : `${Math.round(row.accuracy * 100)}%`}</td>
            <td>{row.averageMs === undefined ? '—' : secondsLabel(row.averageMs)}</td><td>{row.seen}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <Recommendations rows={ranked} />
    </div>
  </section>
}
