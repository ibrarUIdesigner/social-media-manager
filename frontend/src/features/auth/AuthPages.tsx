import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { BadgeCheck, Compass, PenLine, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Field'
import { ApiError, post, type User } from '../../lib/api'

const PRINCIPLES = [
  { icon: BadgeCheck, title: 'Only verified claims', body: 'Drafts state what is in your fact ledger, nothing invented.' },
  { icon: ShieldCheck, title: 'You approve what matters', body: 'Important content waits for your explicit go-ahead.' },
  { icon: PenLine, title: 'Native to every platform', body: 'One idea, rewritten for LinkedIn, X, Facebook and Instagram.' },
]

function AuthLayout({ title, subtitle, children, footer }: {
  title: string; subtitle: string; children: ReactNode; footer: ReactNode
}) {
  return (
    <main className="app-backdrop grid min-h-full lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden p-12 text-[var(--on-brand)] lg:flex lg:flex-col lg:justify-between"
        style={{ background: 'linear-gradient(145deg, var(--brand) 0%, color-mix(in srgb, var(--brand) 60%, #000) 100%)' }}>
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full opacity-30 blur-3xl" style={{ background: 'var(--gold)' }} />
        <div className="relative flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg bg-white/20"><Compass className="size-5" /></span>
          <span className="font-display text-2xl">BrandPilot</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="font-display text-display-lg !text-[38px] !leading-[44px]">Marketing that sounds like you, and only says what is true.</h2>
          <ul className="mt-10 space-y-5">
            {PRINCIPLES.map((p) => (
              <li key={p.title} className="flex gap-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/15"><p.icon className="size-4.5" aria-hidden /></span>
                <div><p className="font-semibold">{p.title}</p><p className="text-small opacity-80">{p.body}</p></div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-caption opacity-70">Personal brand and agency workspaces, kept separate.</p>
      </aside>

      <div className="grid place-items-center p-6">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }} className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="hairline-top grid size-8 place-items-center rounded-lg bg-brand text-brand-on"><Compass className="size-4" /></span>
            <span className="font-display text-xl">BrandPilot</span>
          </div>
          <h1 className="text-display-md">{title}</h1>
          <p className="mb-7 mt-1.5 text-ink-muted">{subtitle}</p>
          {children}
          <p className="mt-7 text-center text-small text-ink-muted">{footer}</p>
        </motion.div>
      </div>
    </main>
  )
}

function useSubmit(fn: () => Promise<void>) {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(''); setLoading(true)
    try { await fn() } catch (err) { setError(err instanceof ApiError ? err.message : 'Network error. Check the backend is running.') }
    finally { setLoading(false) }
  }
  return { error, loading, submit }
}

const link = 'font-medium text-brand-ink hover:underline'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const { error, loading, submit } = useSubmit(async () => {
    const u = await post<User>('/auth/login', { email, password })
    qc.setQueryData(['me'], u)
    nav('/')
  })
  return (
    <AuthLayout title="Welcome back" subtitle="Log in to your workspace."
      footer={<>New here? <Link className={link} to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Password" type="password" autoComplete="current-password" required value={password}
          onChange={(e) => setPassword(e.target.value)} error={error} />
        <Button type="submit" loading={loading} className="w-full">Log in</Button>
        <p className="text-center text-sm"><Link className={link} to="/forgot">Forgot password?</Link></p>
      </form>
    </AuthLayout>
  )
}

export function RegisterPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const tooShort = password.length > 0 && password.length < 10
  const { error, loading, submit } = useSubmit(async () => {
    const u = await post<User>('/auth/register', { email, password, display_name: name })
    qc.setQueryData(['me'], u)
    nav('/')
  })
  const strength = Math.min(4, Math.floor(password.length / 4))
  return (
    <AuthLayout title="Create your account" subtitle="Your personal workspace is set up automatically."
      footer={<>Already registered? <Link className={link} to="/login">Log in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Your name" required value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <div>
          <Input label="Password" type="password" autoComplete="new-password" required value={password}
            onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters."
            error={tooShort ? 'Use at least 10 characters.' : error} />
          <div className="mt-2 flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <motion.span key={i} className="h-1 flex-1 rounded-full"
                animate={{ backgroundColor: i < strength ? 'var(--success)' : 'var(--border)' }} transition={{ duration: 0.2 }} />
            ))}
          </div>
        </div>
        <Button type="submit" loading={loading} disabled={tooShort} className="w-full">Create account</Button>
      </form>
    </AuthLayout>
  )
}

export function ForgotPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const { error, loading, submit } = useSubmit(async () => {
    await post('/auth/forgot', { email })
    setSent(true)
  })
  return (
    <AuthLayout title="Reset your password" subtitle="We'll send a reset link if the account exists."
      footer={<Link className={link} to="/login">Back to log in</Link>}>
      {sent ? (
        <p role="status" className="rounded-card border border-line bg-surface-sunken p-4">
          If that email exists, a reset link has been sent. Email delivery is not configured yet, so in
          development the link is printed in the backend console.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Button type="submit" loading={loading} className="w-full">Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  )
}

export function ResetPage() {
  const [params] = useSearchParams()
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  const { error, loading, submit } = useSubmit(async () => {
    await post('/auth/reset', { token: params.get('token') ?? '', password })
    setDone(true)
  })
  return (
    <AuthLayout title="Choose a new password" subtitle="You'll be logged out everywhere else."
      footer={<Link className={link} to="/login">Back to log in</Link>}>
      {done ? (
        <p role="status" className="rounded-card border border-line bg-surface-sunken p-4">
          Password updated. <Link className={link} to="/login">Log in</Link> with your new password.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input label="New password" type="password" autoComplete="new-password" required minLength={10}
            value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" loading={loading} className="w-full">Update password</Button>
        </form>
      )}
    </AuthLayout>
  )
}
