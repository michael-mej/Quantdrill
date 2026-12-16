import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { authRedirect, githubSignInEnabled, supabase } from '../core/sync'

export type Profile = Pick<User, 'id' | 'email'>

function messageFor(error: unknown, method: 'email' | 'github' | 'signout'): string {
  const message = error instanceof Error ? error.message : ''
  const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
  if (method === 'email') {
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || /rate.limit/i.test(message)) {
      return 'Too many requests. Wait before requesting another link, or use GitHub if available.'
    }
    if (code === 'email_address_not_authorized' || /not authorized|non.team/i.test(message)) {
      return 'This Supabase project can only email its team members. Use your Supabase account email, or sign in with GitHub if available.'
    }
    return message || 'The email link could not be requested. Try again.'
  }
  if (method === 'github') return 'GitHub sign-in could not start. Try again or use an email link.'
  return message || 'Could not sign out. Try again.'
}

export function Auth({ user, returnIssue }: { user: Profile | null; returnIssue?: string }) {
  const [email, setEmail] = useState('')
  const [emailOpen, setEmailOpen] = useState(false)
  const [message, setMessage] = useState(returnIssue ?? '')
  const [busy, setBusy] = useState<'email' | 'github' | 'signout'>()
  const [github, setGithub] = useState<'checking' | 'enabled' | 'disabled' | 'failed'>('checking')
  const emailRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (user) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    let disposed = false
    githubSignInEnabled(controller.signal).then(enabled => {
      if (!disposed) {
        setGithub(enabled ? 'enabled' : 'disabled')
        if (!enabled) setEmailOpen(true)
      }
    }).catch(() => {
      if (!disposed) setGithub('failed')
    }).finally(() => window.clearTimeout(timeout))
    return () => {
      disposed = true
      controller.abort()
      window.clearTimeout(timeout)
    }
  }, [user])

  const client = supabase
  if (!client) return null

  async function signIn(method: 'email' | 'github') {
    if (!client || busy) return
    setMessage('')
    setBusy(method)
    try {
      const redirect = authRedirect()
      if (method === 'email') {
        const { error } = await client.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect } })
        if (error) throw error
        setMessage(`Link requested for ${email.trim()}. Check your inbox and spam. Open the link in the browser where you want to sync.`)
      } else {
        const enabled = await githubSignInEnabled(AbortSignal.timeout(5000))
        if (!enabled) {
          setGithub('disabled')
          setEmailOpen(true)
          setMessage('Enable the GitHub provider in Supabase to use this button.')
          return
        }
        const { data, error } = await client.auth.signInWithOAuth({
          provider: 'github', options: { redirectTo: redirect, skipBrowserRedirect: true },
        })
        if (error || !data.url) throw error ?? new Error('Sign-in URL unavailable')
        window.location.assign(data.url)
      }
    } catch (error) {
      if (method === 'github') setEmailOpen(true)
      setMessage(messageFor(error, method))
    } finally {
      setBusy(undefined)
    }
  }

  return user ? <div className="auth-panel">
    <p className="muted">{user.email ?? 'Signed in with GitHub'}</p>
    <button className="secondary" disabled={Boolean(busy)} onClick={async () => {
      setBusy('signout')
      try {
        const { error } = await client.auth.signOut({ scope: 'local' })
        if (error) throw error
      } catch (error) {
        setMessage(messageFor(error, 'signout'))
      } finally {
        setBusy(undefined)
      }
    }}>Sign out</button>
    {message && <p role="status">{message}</p>}
  </div> : <div className="auth-panel">
    {github === 'disabled'
      ? <p className="muted">GitHub sign-in is awaiting setup.</p>
      : <button className="primary" disabled={Boolean(busy) || github === 'checking'} onClick={() => void signIn('github')}>
        {github === 'checking' ? 'Checking GitHub sign-in…' : busy === 'github' ? 'Opening GitHub…' : 'Continue with GitHub'}
      </button>}
    {!emailOpen && <button className="secondary" onClick={() => {
      setEmailOpen(true)
      requestAnimationFrame(() => emailRef.current?.focus())
    }}>Use an email link</button>}
    {emailOpen && <form onSubmit={event => { event.preventDefault(); void signIn('email') }}>
      <label htmlFor="email">Email address</label>
      <input id="email" ref={emailRef} type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
      <button className="secondary" disabled={Boolean(busy)}>{busy === 'email' ? 'Requesting link…' : 'Send magic link'}</button>
      <details className="email-help">
        <summary>Can’t find the email?</summary>
        <p className="muted">Check spam and use the same address you used for Supabase. Its built-in email service delivers only to project team members. A custom mail provider is needed to send links to other addresses.</p>
      </details>
    </form>}
    {message && <p role="status">{message}</p>}
  </div>
}
