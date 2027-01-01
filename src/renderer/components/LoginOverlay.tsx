import { useState } from 'react';
import { LockKeyhole, LogIn, ShieldCheck, UserRound } from 'lucide-react';
import logoUrl from '../../../assets/mizan-logo.jpeg';
import type { AppConfig } from '../types';

interface LoginOverlayProps {
  app: AppConfig['app'];
  onLogin: (username: string, password: string) => Promise<string | null>;
}

export function LoginOverlay({ app, onLogin }: LoginOverlayProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const message = await onLogin(username, password);
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-9 z-40 flex items-center justify-center bg-slate-900/60 p-6 backdrop-blur-sm"
      dir="rtl"
      aria-label="شاشة تسجيل الدخول"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <img src={logoUrl} alt={app.name} className="h-14 w-14 rounded-xl object-contain shadow-sm" />
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">تسجيل الدخول</h2>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {app.name} {app.version}
          </p>
        </div>

        <label className="mt-6 block text-xs font-bold text-slate-700 dark:text-slate-200">
          اسم المستخدم
          <span className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100 dark:border-slate-600 dark:bg-slate-800 dark:focus-within:ring-emerald-950">
            <UserRound className="h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError('');
              }}
              autoComplete="username"
              autoFocus
              className="w-full bg-transparent text-sm font-semibold text-slate-900 outline-none dark:text-white"
            />
          </span>
        </label>

        <label className="mt-4 block text-xs font-bold text-slate-700 dark:text-slate-200">
          كلمة السر
          <span className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100 dark:border-slate-600 dark:bg-slate-800 dark:focus-within:ring-emerald-950">
            <LockKeyhole className="h-4 w-4 text-slate-400" />
            <input
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError('');
              }}
              autoComplete="current-password"
              className="w-full bg-transparent text-sm font-semibold text-slate-900 outline-none dark:text-white"
            />
          </span>
        </label>

        {error && (
          <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          {busy ? 'جارٍ الدخول...' : 'دخول'}
        </button>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          الصلاحيات تُطبّق حسب دور المستخدم
        </p>
      </form>
    </div>
  );
}
