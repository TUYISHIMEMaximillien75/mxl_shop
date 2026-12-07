import { useCallback, useEffect, useState } from 'react';
import { Banknote, Building2, Check, Clock, Copy, HandCoins, Landmark, RefreshCw, Smartphone, Store, User } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../context/ToastContext';
import { formatDate, formatRWF } from '../lib/format';
import { useI18n } from '../i18n';

/* MXL payment details shown on the deposit screen */
const MXL_ACCOUNT_NAME = 'Maximillien TUYISHIME';
const MXL_MOMO = '0780368306';
const MXL_BANK = '21172612001';

interface Deposit { id: number; amount: number; bankRef: string; status: string; createdAt: string }
interface Withdrawal { id: number; amount: number; note: string; createdAt: string }
interface SplitData {
  pct: { seller: number; mxl: number; shop: number };
  seller: { earned: number; withdrawn: number; balance: number };
  mxl: { earned: number; confirmed: number; pending: number; toDeposit: number };
  shop: { earned: number };
  deposits: Deposit[];
  withdrawals: Withdrawal[];
}

async function send(method: string, body: unknown) {
  const res = await fetch('/api/profit-split', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? 'Request failed');
  return json;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); }}
      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
    >
      {done ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

export function ProfitSplit() {
  const { t } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<SplitData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [depAmount, setDepAmount] = useState('');
  const [depRef, setDepRef] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/profit-split');
      if (!res.ok) throw new Error(await res.text());
      setData(await res.json());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, okMsg: string, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast(okMsg);
      after?.();
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const refreshBtn = (
    <button className="btn-secondary gap-1.5" onClick={load} disabled={loading} id="split-refresh">
      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      {t('calc.refresh')}
    </button>
  );

  if (error) {
    return (
      <>
        <PageHeader title={t('split.title')} description={t('split.subtitle')} actions={refreshBtn} />
        <div className="card border-red-200 bg-red-50 px-6 py-10 text-center">
          <p className="font-semibold text-red-800">{t('common.loadError')}</p>
          <p className="mt-1 text-sm text-red-700">{error}</p>
          <button className="btn-secondary mt-4" onClick={load}>{t('common.tryAgain')}</button>
        </div>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <PageHeader title={t('split.title')} description={t('split.subtitle')} />
        <div className="card flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          {t('common.loading')}
        </div>
      </>
    );
  }

  const depNum = Math.round(Number(depAmount));
  const wdNum = Math.round(Number(wdAmount));

  const statusBadge = (s: string) => {
    if (s === 'confirmed') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"><Check className="h-3 w-3" />{t('split.statusConfirmed')}</span>;
    if (s === 'rejected') return <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">{t('split.statusRejected')}</span>;
    return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800"><Clock className="h-3 w-3" />{t('split.statusPending')}</span>;
  };

  return (
    <>
      <PageHeader title={t('split.title')} description={t('split.subtitle')} actions={refreshBtn} />

      <div className="space-y-6">
        {/* Three balances */}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="card border-sky-200 bg-gradient-to-br from-sky-50 to-white p-5" id="split-seller-card">
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><User className="h-5 w-5" /></span>
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">{data.pct.seller}%</span>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-600">{t('split.seller')}</p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">{formatRWF(data.seller.balance)}</p>
            <p className="mt-1 text-xs text-slate-500">{t('split.earned')}: {formatRWF(data.seller.earned)} · {t('split.withdrawn')}: {formatRWF(data.seller.withdrawn)}</p>
          </div>

          <div className="card border-violet-200 bg-gradient-to-br from-violet-50 to-white p-5" id="split-mxl-card">
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><Landmark className="h-5 w-5" /></span>
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-bold text-violet-800">{data.pct.mxl}%</span>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-600">{t('split.mxl')}</p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">{formatRWF(data.mxl.toDeposit)}</p>
            <p className="mt-1 text-xs text-slate-500">{t('split.toDeposit')}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('split.earned')}: {formatRWF(data.mxl.earned)} · {t('split.confirmed')}: {formatRWF(data.mxl.confirmed)}
              {data.mxl.pending > 0 && <> · <b className="text-amber-700">{t('split.statusPending')}: {formatRWF(data.mxl.pending)}</b></>}
            </p>
          </div>

          <div className="card border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-5" id="split-shop-card">
            <div className="flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700"><Store className="h-5 w-5" /></span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">{data.pct.shop}%</span>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-600">{t('split.shop')}</p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">{formatRWF(data.shop.earned)}</p>
            <p className="mt-1 text-xs text-slate-500">{t('split.shopHint')}</p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* MXL deposit */}
          <section className="card p-5" id="split-deposit">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Banknote className="h-5 w-5 text-violet-600" />{t('split.depositTitle')}</h2>
            <p className="mt-1 text-sm text-slate-500">{t('split.depositHint')}</p>

            <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60 text-sm">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="text-slate-500">{t('split.accountName')}</span>
                <span className="font-semibold text-slate-900">{MXL_ACCOUNT_NAME}</span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-slate-500"><Smartphone className="h-4 w-4" />{t('split.momo')}</span>
                <span className="flex items-center gap-1 font-mono font-semibold text-slate-900">{MXL_MOMO}<CopyButton value={MXL_MOMO} label={t('split.copy')} /></span>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-slate-500"><Building2 className="h-4 w-4" />{t('split.bank')}</span>
                <span className="flex items-center gap-1 font-mono font-semibold text-slate-900">{MXL_BANK}<CopyButton value={MXL_BANK} label={t('split.copy')} /></span>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">{t('split.amount')}</span>
                <input
                  id="split-deposit-amount" type="number" inputMode="numeric" min={0} max={data.mxl.toDeposit}
                  value={depAmount} onChange={(e) => setDepAmount(e.target.value)} placeholder={String(data.mxl.toDeposit)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">{t('split.reference')}</span>
                <input
                  id="split-deposit-ref" type="text" value={depRef} onChange={(e) => setDepRef(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                id="split-deposit-btn" className="btn-primary gap-1.5"
                disabled={busy || !(depNum > 0 && depNum <= data.mxl.toDeposit)}
                onClick={() => run(() => send('POST', { action: 'deposit', amount: depNum, bankRef: depRef }), t('split.depositSaved'), () => { setDepAmount(''); setDepRef(''); })}
              >
                <Check className="h-4 w-4" />{t('split.iDeposited')}
              </button>
              {data.mxl.toDeposit > 0 && (
                <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setDepAmount(String(data.mxl.toDeposit))}>
                  {t('split.depositAll')}
                </button>
              )}
            </div>

            {data.deposits.length > 0 && (
              <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100" id="split-deposit-history">
                {data.deposits.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{formatRWF(d.amount)}</p>
                      <p className="truncate text-xs text-slate-400">{formatDate(String(d.createdAt).slice(0, 10))}{d.bankRef ? ` · ${d.bankRef}` : ''}</p>
                    </div>
                    {statusBadge(d.status)}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="space-y-6">
            {/* Seller withdraw */}
            <section className="card p-5" id="split-withdraw">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><HandCoins className="h-5 w-5 text-sky-600" />{t('split.withdrawTitle')}</h2>
              <p className="mt-1 text-sm text-slate-500">{t('split.withdrawHint')}</p>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="block flex-1 text-sm" style={{ minWidth: '9rem' }}>
                  <span className="mb-1 block font-medium text-slate-700">{t('split.amount')}</span>
                  <input
                    id="split-withdraw-amount" type="number" inputMode="numeric" min={0} max={data.seller.balance}
                    value={wdAmount} onChange={(e) => setWdAmount(e.target.value)} placeholder={String(data.seller.balance)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
                  />
                </label>
                <button
                  id="split-withdraw-btn" className="btn-primary gap-1.5"
                  disabled={busy || !(wdNum > 0 && wdNum <= data.seller.balance)}
                  onClick={() => run(() => send('POST', { action: 'withdraw', amount: wdNum }), t('split.withdrawSaved'), () => setWdAmount(''))}
                >
                  <HandCoins className="h-4 w-4" />{t('split.iWithdrew')}
                </button>
              </div>
              {data.withdrawals.length > 0 && (
                <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                  {data.withdrawals.slice(0, 8).map((w) => (
                    <li key={w.id} className="flex items-center justify-between py-2 text-sm">
                      <span className="font-semibold text-slate-900">{formatRWF(w.amount)}</span>
                      <span className="text-xs text-slate-400">{formatDate(String(w.createdAt).slice(0, 10))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Percentages (configured by Admin per shop) */}
            <section className="card p-5" id="split-percentages">
              <h2 className="text-base font-bold text-slate-900">{t('split.pctTitle')}</h2>
              <p className="mt-1 text-sm text-slate-500">{t('split.pctHint')}</p>
              <div className="mt-4">
                <p className="text-sm text-slate-700">
                  {t('split.seller')} <b>{data.pct.seller}%</b> · {t('split.mxl')} <b>{data.pct.mxl}%</b> · {t('split.shop')} <b>{data.pct.shop}%</b>
                </p>
                <p className="mt-1 text-xs text-slate-400">{t('split.adminOnly')}</p>
              </div>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
