import { useState } from 'react'
import type { Journal } from '../core/storage'

export function DeleteSetButton({ journal, id, onDeleted }: {
  journal: Journal; id: string; onDeleted?: () => void
}) {
  const [error, setError] = useState(false)
  return <div className="history-action">
    <button className="secondary delete-set" type="button" onClick={() => {
      if (!window.confirm('Permanently delete this practice set and its linked answers?')) return
      try {
        journal.deleteSet(id)
        setError(false)
        onDeleted?.()
      } catch {
        setError(true)
      }
    }}>Delete set</button>
    {error && <small role="alert" className="urgent">Could not save the change on this device.</small>}
  </div>
}
