import { useState } from 'react'
import type { Journal } from '../core/storage'

export function HistoryButton({ journal, id, excluded, label }: {
  journal: Journal; id: string; excluded: boolean; label: string
}) {
  const [error, setError] = useState(false)
  return <div className="history-action">
    <button className="secondary" type="button" onClick={() => {
      try {
        journal.setIncluded(id, excluded)
        setError(false)
      } catch {
        setError(true)
      }
    }}>{excluded ? `Restore ${label}` : `Exclude ${label}`}</button>
    {error && <small role="alert" className="urgent">Could not save the change on this device.</small>}
  </div>
}
