import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { guest, Journal } from './core/storage'
import { supabase, syncJournal, type SyncStatus } from './core/sync'
import { trainers } from './trainers'
import { Practice, type Setup as DrillSetup } from './ui/Practice'
import { Setup } from './ui/Setup'
import { Stats } from './ui/Stats'
import { Auth, type Profile } from './ui/Auth'
import { arithmeticAverage, recentRating } from './core/rating'
import './style.css'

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

const callbackQuery = new URLSearchParams(location.search)
const callbackFragment = new URLSearchParams(location.hash.slice(1))
const returnIssue = callbackQuery.has('error') || callbackFragment.has('error')
  ? 'Sign-in did not finish. If you opened an email link, request a fresh one. You can also try GitHub when available.'
  : undefined

type Theme = 'gamified' | 'professional'

function Workspace({ journal, user, signedIn, status, storageIssue, theme, setTheme }: Account & {
  status: SyncStatus; storageIssue: string; theme: Theme; setTheme: (theme: Theme) => void
}) {
  const history = useSyncExternalStore(journal.subscribe, journal.getHistory)
  const [trainer, setTrainer] = useState(trainers[0])
  const [page, setPage] = useState<'practice' | 'stats'>('practice')
  const [run, setRun] = useState<DrillSetup>()
  const [reviewing, setReviewing] = useState(false)
  const [statsMode, setStatsMode] = useState<string>()
  const [accountOpen, setAccountOpen] = useState(Boolean(returnIssue && !user))
  const practicing = Boolean(run && !reviewing)
  const rating = trainer.rated
    ? recentRating(history.attempts.filter(attempt => attempt.trainer === trainer.id))
    : arithmeticAverage(history.runs.filter(item => item.trainer === trainer.id))

  useLayoutEffect(() => {
    if (!run) window.scrollTo(0, 0)
  }, [page, trainer, run])

  function navigate(next: 'practice' | 'stats', mode?: string) {
    setRun(undefined)
    setReviewing(false)
    setStatsMode(mode)
    setPage(next)
  }

  return <div className="shell">
    <aside className="sidebar" aria-label="QuantDrill navigation">
      <a className="brand" href={import.meta.env.BASE_URL} onClick={event => {
        event.preventDefault()
        if (!practicing) navigate('practice')
      }}><span className="brand-icon" aria-hidden="true">Q</span><span>Quant<span className="brand-accent">Drill</span></span></a>
      <nav aria-label="Trainers">
        <p className="nav-label">Trainers</p>
        {trainers.map(item => <button disabled={practicing} className={trainer.id === item.id ? 'nav-btn current' : 'nav-btn'}
          aria-current={trainer.id === item.id ? 'true' : undefined}
          onClick={() => { setTrainer(item); navigate(page) }} key={item.id}>{item.name}</button>)}
      </nav>
      <div className="sidebar-bottom">
        <span className="sync-status" role="status"><i className={status === 'Synced' ? 'synced' : undefined} />{status}</span>
        {supabase && !practicing && (signedIn || !user) && <details className="account" open={accountOpen}
          onToggle={event => setAccountOpen(event.currentTarget.open)}>
          <summary>{user ? 'Account' : 'Sign in to sync'}</summary>
          {accountOpen && <Auth user={user} returnIssue={returnIssue} />}
        </details>}
      </div>
    </aside>
    <main id="main">
      <header className="topbar"><nav aria-label="Trainer pages">
        <button disabled={practicing} className={page === 'practice' ? 'tab active' : 'tab'} aria-current={page === 'practice' ? 'page' : undefined} onClick={() => navigate('practice')}>Practice</button>
        <button disabled={practicing} className={page === 'stats' ? 'tab active' : 'tab'} aria-current={page === 'stats' ? 'page' : undefined} onClick={() => navigate('stats', run?.mode)}>Statistics</button>
      </nav>
      <div className="topbar-controls">
        <div className="trainer-metric" aria-label={trainer.rated ? 'Skill rating, last 30 answers' : 'Average score, last 10 sets'}>
          <div><span>{trainer.rated ? 'Skill rating' : 'Average score'}</span><small>{trainer.rated ? 'Last 30 answers' : 'Last 10 sets'}</small></div>
          <strong>{rating === undefined ? '—' : trainer.rated ? rating : rating.toFixed(1)}<span>/{trainer.rated ? 100 : 80}</span></strong>
        </div>
        <label className="theme-control"><span>Theme</span>
          <select value={theme} onChange={event => setTheme(event.target.value === 'professional' ? 'professional' : 'gamified')}>
            <option value="gamified">Gamified</option>
            <option value="professional">Professional</option>
          </select>
        </label>
      </div></header>
      {storageIssue && <p className="global-error" role="alert">{storageIssue}</p>}
      {run ? <Practice setup={run} journal={journal} history={history} onClose={() => navigate('practice')}
        onComplete={() => setReviewing(true)} onStats={() => navigate('stats', run.mode)} /> :
        page === 'practice' ? <Setup key={trainer.id} trainer={trainer} history={history} start={setRun} /> :
          <Stats key={trainer.id} trainer={trainer} history={history} journal={journal} initialMode={statsMode} />}
    </main>
  </div>
}

function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem('qd-theme') === 'professional' ? 'professional' : 'gamified'
    } catch {
      return 'gamified'
    }
  })
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('qd-theme', theme)
    } catch {
      // The current theme can still be used without saved preferences.
    }
  }, [theme])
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
  return <Workspace key={account.journal.scope} {...account} status={status} storageIssue={storageIssue} theme={theme} setTheme={setTheme} />
}

const root = document.getElementById('root')!
createRoot(root).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(error => {
    console.warn('Offline app cache is unavailable', error)
  })
}
