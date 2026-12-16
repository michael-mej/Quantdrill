import { useState } from 'react'
import { categoryStats } from '../core/stats'
import type { History } from '../core/storage'
import type { Settings, Trainer } from '../core/trainer'
import type { Setup as DrillSetup } from './Practice'
import { Recommendations } from './Stats'

function savedSetup(key: string): { mode?: string; overrides?: Settings } {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export function Setup({ trainer, history, start }: { trainer: Trainer; history: History; start: (setup: DrillSetup) => void }) {
  const key = `qd-settings:${trainer.id}`
  const [saved] = useState(() => savedSetup(key))
  const [mode, setMode] = useState(() => trainer.modes.find(item => item.id === saved.mode)?.id ?? trainer.modes[0].id)
  const [overrides, setOverrides] = useState<Settings>(() => ({
    ...(saved.mode === 'adaptive' ? { targeting: 'adaptive' } : {}),
    ...saved.overrides,
  }))
  const fields = trainer.settings(mode)
  const settings = Object.fromEntries(fields.map(field => [field.key, overrides[field.key] ?? field.default]))
  const rules = trainer.rules(mode, settings)
  const rows = categoryStats(history.attempts.filter(a => a.trainer === trainer.id), trainer.categories)
  function change(key: string, value: string | number) {
    setOverrides(current => ({ ...current, [key]: value }))
  }

  return <section className="screen">
    <div className="screen-title"><div><h1>{trainer.name}</h1><p className="subtitle">{trainer.description}</p></div></div>
    <div className="dashboard-grid">
      <form className="panel setup" onSubmit={event => {
        event.preventDefault()
        try {
          localStorage.setItem(key, JSON.stringify({ mode, overrides }))
        } catch {
          // Practice can proceed even if these preferences cannot be saved.
        }
        start({ trainer, mode, settings, rules })
      }}>
        <h2>Practice settings</h2>
        {trainer.modes.length > 1 && <fieldset><legend>{trainer.modeLabel ?? 'Mode'}</legend><div className="modes">
          {trainer.modes.map(item => <label key={item.id} className={mode === item.id ? 'mode selected' : 'mode'}>
            <input type="radio" name="mode" value={item.id} checked={mode === item.id} onChange={() => setMode(item.id)} />
            <span>{item.label}</span>
          </label>)}
        </div></fieldset>}
        <div className="settings-grid">{fields.map(field => <div className="field" key={field.key}>
          <label htmlFor={field.key}>{field.label}</label>
          {'options' in field ? <select id={field.key} value={settings[field.key]} onChange={event => change(field.key, event.target.value)}>
            {field.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select> : <input id={field.key} type="number" min={field.min} max={field.max} required value={settings[field.key]}
            onChange={event => change(field.key, event.target.value === '' ? '' : event.target.valueAsNumber)} />}
        </div>)}</div>
        <div className="setup-footer">
          <button className="primary" type="submit">Start practice <span aria-hidden="true">→</span></button>
          <span className="muted">{[rules.count && `${rules.count} questions`, rules.seconds ? `${rules.seconds / 60} min` : 'Untimed practice'].filter(Boolean).join(' · ')}</span>
        </div>
      </form>
      <div className="stack">
        <Recommendations rows={rows} rated={trainer.rated} />
        <section className="panel keys">
          <h2>Keyboard shortcuts</h2>
          <dl><div><dt>Submit or continue</dt><dd><kbd>Enter</kbd></dd></div>
            <div><dt>Skip a question</dt><dd><kbd>S</kbd></dd></div>
            <div><dt>Finish practice</dt><dd><kbd>Esc</kbd></dd></div></dl>
        </section>
      </div>
    </div>
  </section>
}
