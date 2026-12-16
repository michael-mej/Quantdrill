import { useEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import { guest, Journal } from './core/storage'
import { authRedirect, supabase, syncJournal, type SyncStatus } from './core/sync'
import { trainers } from './trainers'
import { Practice, type Setup as DrillSetup } from './ui/Practice'
import { Setup } from './ui/Setup'
import { Stats } from './ui/Stats'
import './style.css'

type Profile = Pick<User, 'id' | 'email'>
interface Account {
  user: Profile | null
  journal: Journal
  signedIn: boolean
}

const profileKey = 'qd-account:' + (import.meta.env.VITE_SUPABASE_URL ?? '')

function cachedProfile(): Profile | null {
  try {
    const profile = JSON.parse(localStorage.getItem(profileKey) ?? 'null')
    return profile && typeof profile.id === 'string' && /^[0-9a-f-]{36}$/.test(profile.id) ? profile : null
  } catch {
    return null
  }
}

function Auth({ user }: { user: Profile | null }) {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  if (!supabase) return <p className="muted">Cloud sync is available when Supabase is configured.</p>
  const client = supabase

  async function signIn(method: 'email' | 'github') {
    if (busy) return
    setMessage('')
    setBusy(true)
    try {
      const redirect = authRedirect()
      const { error } = method === 'email'
        ? await client.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect } })
        : await client.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: redirect } })
      if (error) throw error
      if (method === 'email') setMessage('Check your inbox for the sign-in link.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  return user ? <div className="auth-panel">
    <p className="muted">{user.email ?? 'Signed in with GitHub'}</p>
    <button className="secondary" onClick={async () => {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) setMessage(error.message)
    }}>Sign out</button>
    {message && <p role="status">{message}</p>}
  </div> : <div className="auth-panel">
    <form onSubmit={event => { event.preventDefault(); void signIn('email') }}>
      <label htmlFor="email">Email address</label>
      <input id="email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
      <button className="primary" disabled={busy}>Send magic link</button>
    </form>
    <button className="secondary" disabled={busy} onClick={() => void signIn('github')}>Continue with GitHub</button>
    {message && <p role="status">{message}</p>}
  </div>
}

function Workspace({ journal, user, signedIn, status, storageIssue }: Account & { status: SyncStatus; storageIssue: string }) {
  const history = useSyncExternalStore(journal.subscribe, journal.getHistory)
  const [trainer, setTrainer] = useState(trainers[0])
  const [page, setPage] = useState<'practice' | 'stats'>('practice')
  const [run, setRun] = useState<DrillSetup>()
  return <div className="shell">
    <aside className="sidebar" aria-label="QuantDrill navigation">
      <a className="brand" href={import.meta.env.BASE_URL} onClick={event => {
        event.preventDefault()
        if (!run) setPage('practice')
      }}><span className="brand-icon" aria-hidden="true">Q</span><span>Quant<span className="brand-accent">Drill</span></span></a>
      <nav aria-label="Trainers">
        <p className="nav-label">Trainers</p>
        {trainers.map(item => <button disabled={Boolean(run)} className={trainer.id === item.id ? 'nav-btn current' : 'nav-btn'}
          aria-current={trainer.id === item.id ? 'true' : undefined}
          onClick={() => setTrainer(item)} key={item.id}>{item.name}</button>)}
      </nav>
      <div className="sidebar-bottom">
        <span className="sync-status" role="status"><i className={status === 'Synced' ? 'synced' : undefined} />{status}</span>
        {supabase && !run && (signedIn || !user) && <details className="account"><summary>{user ? 'Account' : 'Sign in to sync'}</summary><Auth user={user} /></details>}
      </div>
    </aside>
    <main id="main">
      <header className="topbar"><nav aria-label="Trainer pages">
        <button disabled={Boolean(run)} className={page === 'practice' ? 'tab active' : 'tab'} aria-current={page === 'practice' ? 'page' : undefined} onClick={() => setPage('practice')}>Practice</button>
        <button disabled={Boolean(run)} className={page === 'stats' ? 'tab active' : 'tab'} aria-current={page === 'stats' ? 'page' : undefined} onClick={() => setPage('stats')}>Statistics</button>
      </nav></header>
      {storageIssue && <p className="global-error" role="alert">{storageIssue}</p>}
      {run ? <Practice setup={run} journal={journal} onClose={() => setRun(undefined)} /> :
        page === 'practice' ? <Setup key={trainer.id} trainer={trainer} history={history} start={setRun} /> :
          <Stats key={trainer.id} trainer={trainer} history={history} />}
    </main>
  </div>
}

function App() {
  const [account, setAccount] = useState<Account | undefined>(() => {
    if (supabase && navigator.onLine) return
    const user = supabase ? cachedProfile() : null
    return { user, journal: new Journal(user?.id ?? guest), signedIn: false }
  })
  const [status, setStatus] = useState<SyncStatus>('Local only')
  const [storageIssue, setStorageIssue] = useState('')
  useEffect(() => {
    const client = supabase
    if (!client) return
    const applySession = (event: AuthChangeEvent, session: Session | null) => {
      const offlineStart = event === 'INITIAL_SESSION' && !navigator.onLine
      const user = session?.user ? { id: session.user.id, email: session.user.email } : offlineStart ? cachedProfile() : null
      const signedIn = Boolean(session)
      try {
        if (signedIn) localStorage.setItem(profileKey, JSON.stringify(user))
        else if (!offlineStart) localStorage.removeItem(profileKey)
      } catch {
        // Profile caching is optional and never grants cloud access.
      }
      const scope = user?.id ?? guest
      setAccount(current => current?.journal.scope === scope
        ? current.signedIn === signedIn && current.user?.email === user?.email ? current : { ...current, user, signedIn }
        : { user, signedIn, journal: new Journal(scope) })
    }
    const { data } = client.auth.onAuthStateChange(applySession)
    const reconnect = async () => {
      const result = await client.auth.getSession()
      if (!result.error) applySession('INITIAL_SESSION', result.data.session)
    }
    window.addEventListener('online', reconnect)
    return () => {
      window.removeEventListener('online', reconnect)
      data.subscription.unsubscribe()
    }
  }, [])
  useEffect(() => {
    if (!account) return
    const { journal, user, signedIn } = account
    setStorageIssue('')
    if (signedIn) {
      try {
        journal.importGuest(new Journal(guest))
      } catch {
        setStorageIssue('Some local history could not be added to this account. It remains saved on this device.')
      }
    }
    setStatus(signedIn ? 'Syncing' : user ? 'Offline' : 'Local only')
    const reflect = (event: StorageEvent) => journal.reflect(event.key)
    window.addEventListener('storage', reflect)
    const stop = signedIn ? syncJournal(journal, setStatus) : undefined
    return () => {
      stop?.()
      window.removeEventListener('storage', reflect)
    }
  }, [account])
  if (!account) return <div className="loading" role="status">Opening QuantDrill…</div>
  return <Workspace key={account.journal.scope} {...account} status={status} storageIssue={storageIssue} />
}

const root = document.getElementById('root')!
createRoot(root).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(error => {
    console.warn('Offline app cache is unavailable', error)
  })
}
