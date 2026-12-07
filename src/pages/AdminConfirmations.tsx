import { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, RefreshCw, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../context/ToastContext';
import { adminApi, type AdminDeposit, type ShopSummary } from '../lib/adminApi';
import { formatDate, formatRWF } from '../lib/format';
import { useI18n } from '../i18n';

type StatusFilter = 'pending' | 'confirmed' | 'rejected' | 'all';

export function AdminConfirmations() {
  const { t } = useI18n();
  const toast = useToast();
  const [deposits, setDeposits] = useState<AdminDeposit[] | null>(null);
  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [shopFilter, setShopFilter] = useState<number | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getOverview();
      setDeposits(data.deposits);
      setShops(data.shops);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleReview = async (id: number, status: 'confirmed' | 'rejected') => {
    setBusyId(id);
    try {
      await adminApi.reviewDeposit(id, status);
      toast(status === 'confirmed' ? t('split.confirmedMsg') : t('split.rejectedMsg'));
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const refreshBtn = (
    <button className="btn-secondary gap-1.5" onClick={load} disabled={loading} id="confirm-refresh">
      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      {t('calc.refresh')}
    </button>
  );

  const filtered = (deposits ?? []).filter((d) => {
    if (statusFilter !== 'all' && d.status !== statusFilter) return false;
    if (shopFilter !== 'all' && d.shopId !== shopFilter) return false;
    return true;
  });

  const statusBadge = (s: string) => {
    if (s === 'confirmed') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
          <Check className="h-3 w-3" />
          {t('split.statusConfirmed')}
        </span>
      );
    }
    if (s === 'rejected') {
      return (
        <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
          {t('split.statusRejected')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        <Clock className="h-3 w-3" />
        {t('split.statusPending')}
      </span>
    );
  };

  const counts = {
    pending: (deposits ?? []).filter((d) => d.status === 'pending').length,
    confirmed: (deposits ?? []).filter((d) => d.status === 'confirmed').length,
    rejected: (deposits ?? []).filter((d) => d.status === 'rejected').length,
    all: (deposits ?? []).length,
  };

  return (
    <>
      <PageHeader title={t('admin.confirmTitle')} description={t('admin.confirmSubtitle')} actions={refreshBtn} />

      <div className="space-y-4">
        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
            {(
              [
                ['pending', t('split.statusPending')],
                ['confirmed', t('split.statusConfirmed')],
                ['rejected', t('split.statusRejected')],
                ['all', t('admin.allFilter')],
              ] as [StatusFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                id={`confirm-tab-${key}`}
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                  statusFilter === key ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label} ({counts[key]})
              </button>
            ))}
          </div>

          {shops.length > 1 && (
            <select
              className="input w-auto min-w-[11rem]"
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
            >
              <option value="all">{t('admin.allShops')}</option>
              {shops.map((sh) => (
                <option key={sh.id} value={sh.id}>{sh.name}</option>
              ))}
            </select>
          )}
        </div>

        {error ? (
          <div className="card border-red-200 bg-red-50 px-6 py-10 text-center">
            <p className="font-semibold text-red-800">{t('common.loadError')}</p>
            <p className="mt-1 text-sm text-red-700">{error}</p>
            <button className="btn-secondary mt-4" onClick={load}>{t('common.tryAgain')}</button>
          </div>
        ) : !deposits ? (
          <div className="card flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            {t('common.loading')}
          </div>
        ) : filtered.length === 0 ? (
          <div className="card flex flex-col items-center py-14 text-center">
            <CheckCircle2 className="h-10 w-10 text-slate-200" />
            <p className="mt-3 font-semibold text-slate-600">{t('admin.noDeposits')}</p>
            <p className="text-sm text-slate-400">{t('admin.noDepositsHint')}</p>
          </div>
        ) : (
          <div className="card divide-y divide-slate-100" id="confirm-list">
            {filtered.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800">
                      {d.shopName}
                    </span>
                    <span className="text-base font-bold text-slate-900">{formatRWF(d.amount)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatDate(String(d.createdAt).slice(0, 10))}
                    {d.bankRef ? ` · ${t('split.reference')}: ${d.bankRef}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {d.status === 'pending' && (
                    <>
                      <button
                        id={`confirm-approve-${d.id}`}
                        disabled={busyId === d.id}
                        onClick={() => handleReview(d.id, 'confirmed')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t('split.confirm')}
                      </button>
                      <button
                        id={`confirm-reject-${d.id}`}
                        disabled={busyId === d.id}
                        onClick={() => handleReview(d.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        {t('split.reject')}
                      </button>
                    </>
                  )}
                  {statusBadge(d.status)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
