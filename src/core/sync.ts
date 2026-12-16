import { createClient } from '@supabase/supabase-js'
import type { Journal } from './storage'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = url && key ? createClient(url, key) : undefined

export function authRedirect(): string {
  return new URL(import.meta.env.BASE_URL, window.location.origin).href
}

export async function githubSignInEnabled(signal?: AbortSignal): Promise<boolean> {
  if (!url || !key) return false
  const endpoint = new URL('auth/v1/settings', url.endsWith('/') ? url : url + '/')
  const response = await fetch(endpoint, { headers: { apikey: key }, signal })
  if (!response.ok) throw new Error('Could not check sign-in availability')
  const settings = await response.json()
  return settings.external?.github === true
}

export type SyncStatus = 'Local only' | 'Offline' | 'Syncing' | 'Synced' | 'Sync failed' | 'Cloud deletion setup needed'

export function syncJournal(journal: Journal, changed: (status: SyncStatus) => void) {
  const client = supabase
  if (!client) return () => {}
  let disposed = false
  let running = false
  let pushAgain = false
  let pullAgain = false
  let queue: ReturnType<typeof setTimeout> | undefined
  let deletionReady = false
  const pageSize = 500

  async function sync(pull = false) {
    if (!client || disposed) return
    if (!navigator.onLine) {
      changed('Offline')
      return
    }
    if (running) {
      pushAgain = true
      pullAgain ||= pull
      return
    }
    running = true
    changed('Syncing')
    try {
      const pending = journal.pending()
      for (let start = 0; start < pending.length && !disposed; start += pageSize) {
        const batch = pending.slice(start, start + pageSize)
        const { error } = await client.from('drill_records').upsert(
          batch.map(row => ({ ...row, user_id: journal.scope })),
          { onConflict: 'user_id,id', ignoreDuplicates: true },
        )
        if (error) throw error
        journal.pushed(batch.map(row => row.id))
      }
      if (pull) {
        let cursor = ''
        while (!disposed) {
          const { data, error } = await client.from('drill_records').select('id,value')
            .eq('user_id', journal.scope).gt('id', cursor).order('id').limit(pageSize)
          if (error) throw error
          if (disposed || !data.length) break
          journal.merge(data)
          if (data.length < pageSize) break
          cursor = data[data.length - 1].id
        }
      }
      if (!disposed && journal.hasDeletedSets() && !deletionReady) {
        const { data } = await client.rpc('drill_deletion_ready')
        deletionReady = data === true
      }
      if (!disposed) changed(journal.hasDeletedSets() && !deletionReady ? 'Cloud deletion setup needed' : 'Synced')
    } catch {
      if (!disposed) changed(navigator.onLine ? 'Sync failed' : 'Offline')
    } finally {
      running = false
      if (pushAgain && !disposed) {
        const pullNext = pullAgain
        pushAgain = false
        pullAgain = false
        void sync(pullNext)
      }
    }
  }

  const pull = () => { void sync(true) }
  const offline = () => changed('Offline')
  const unsubscribe = journal.subscribe(() => {
    if (queue) clearTimeout(queue)
    queue = setTimeout(() => { if (journal.pending().length) void sync() }, 300)
  })
  const interval = setInterval(pull, 60_000)
  window.addEventListener('online', pull)
  window.addEventListener('offline', offline)
  window.addEventListener('focus', pull)
  pull()
  return () => {
    disposed = true
    unsubscribe()
    clearTimeout(queue)
    clearInterval(interval)
    window.removeEventListener('online', pull)
    window.removeEventListener('offline', offline)
    window.removeEventListener('focus', pull)
  }
}
