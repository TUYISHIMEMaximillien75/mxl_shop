import { AlertCircle, Eye, EyeOff, Globe, Lock, LogIn, ShieldCheck, Store, User, WifiOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { InstallAppButton } from '../components/InstallAppButton';
import { useAuth } from '../context/AuthContext';
import { useI18n, type Locale } from '../i18n';

export function Login() {
  const { login } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const otherLabel: Record<Locale, string> = { en: 'RW', rw: 'EN' };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-xl border border-slate-300 bg-white py-3 pr-3 pl-11 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-100';

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-brand-900 via-brand-800 to-slate-900 px-4 py-10">
      {/* decorative glows */}
      <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-brand-500/30 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 -bottom-32 h-96 w-96 rounded-full bg-emerald-400/20 blur-3xl" />

      <button
        id="login-lang-toggle"
        type="button"
        onClick={() => setLocale(locale === 'en' ? 'rw' : 'en')}
        aria-label={t('app.language')}
        className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/20"
      >
        <Globe className="h-3.5 w-3.5" />
        {otherLabel[locale]}
      </button>

      <main className="relative w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 shadow-lg ring-1 ring-white/25 backdrop-blur">
            <Store className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight">MXL shops</h1>
          <p className="mt-1 text-sm text-brand-100/90">{t('auth.tagline')}</p>
        </div>

        <form
          onSubmit={submit}
          className="rounded-3xl border border-white/40 bg-white/95 p-6 shadow-2xl shadow-black/30 backdrop-blur sm:p-8"
          id="login-form"
        >
          <h2 className="text-xl font-bold text-slate-900">{t('auth.title')}</h2>
          <p className="mt-1 text-sm text-slate-500">{t('auth.subtitle')}</p>

          {!online && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('offline.loginHint')}</span>
            </div>
          )}

          <label className="mt-6 block text-sm font-medium text-slate-700" htmlFor="login-username">
            {t('auth.username')}
          </label>
          <div className="relative mt-1.5">
            <User className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              id="login-username" className={inputCls} autoComplete="username" autoCapitalize="none" autoFocus
              value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t('auth.usernamePh')}
            />
          </div>

          <label className="mt-4 block text-sm font-medium text-slate-700" htmlFor="login-password">
            {t('auth.password')}
          </label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              id="login-password" className={`${inputCls} pr-12`} type={show ? 'text' : 'password'} autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••"
            />
            <button
              type="button" onClick={() => setShow((s) => !s)} id="login-toggle-password"
              aria-label={show ? t('auth.hide') : t('auth.show')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>

          {error && (
            <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            id="login-submit" type="submit" disabled={busy || !username.trim() || !password}
            className="btn-primary mt-6 w-full justify-center gap-2 py-3 text-base"
          >
            {busy ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : (
              <LogIn className="h-5 w-5" />
            )}
            {t('auth.signIn')}
          </button>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            {t('auth.roles')}
          </p>

          <div className="mt-4 border-t border-slate-100 pt-4">
            <InstallAppButton id="login-install-app" variant="login" alwaysShow />
          </div>
        </form>
      </main>
    </div>
  );
}
