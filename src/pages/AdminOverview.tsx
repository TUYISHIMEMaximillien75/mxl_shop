import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  Clock,
  Landmark,
  LineChart,
  MapPin,
  Plus,
  RefreshCw,
  Store,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../context/ToastContext';
import { adminApi, type AdminOverviewData } from '../lib/adminApi';
import { formatDate, formatNumber, formatRWF } from '../lib/format';
import { useI18n } from '../i18n';

export function AdminOverview() {
  const { t } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminApi.getOverview());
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

  const actions = (
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary gap-1.5" onClick={load} disabled={loading} id="admin-refresh">
        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        {t('calc.refresh')}
      </button>
      <Link to="/shops" className="btn-primary gap-1.5" id="admin-manage-shops-cta">
        <Plus className="h-4 w-4" />
        {t('admin.createShop')}
      </Link>
    </div>
  );

  if (error) {
    return (
      <>
        <PageHeader title={t('admin.overviewTitle')} description={t('admin.overviewSubtitle')} actions={actions} />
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
        <PageHeader title={t('admin.overviewTitle')} description={t('admin.overviewSubtitle')} actions={actions} />
        <div className="card flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          {t('common.loading')}
        </div>
      </>
    );
  }

  const pending = data.deposits.filter((d) => d.status === 'pending');

  return (
    <>
      <PageHeader title={t('admin.overviewTitle')} description={t('admin.overviewSubtitle')} actions={actions} />

      <div className="space-y-8">
        {/* MXL Empire KPIs */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="card p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Store className="h-5 w-5" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{formatNumber(data.totals.shopCount)}</p>
            <p className="text-sm font-medium text-slate-700">{t('admin.totalShops')}</p>
            <p className="text-xs text-slate-400">{t('admin.totalGrossProfit')}: {formatRWF(data.totals.grossProfit)}</p>
          </div>

          <div className="card p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Landmark className="h-5 w-5" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{formatRWF(data.totals.mxlConfirmed)}</p>
            <p className="text-sm font-medium text-slate-700">{t('admin.mxlConfirmed')}</p>
            <p className="text-xs text-slate-400">{t('split.earned')}: {formatRWF(data.totals.mxlEarned)}</p>
          </div>

          <Link to="/confirmations" className="card group p-4 transition hover:-translate-y-0.5 hover:border-amber-300">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Clock className="h-5 w-5" />
            </div>
            <p className="mt-2 text-2xl font-bold text-amber-700">{formatRWF(data.totals.mxlPending)}</p>
            <p className="text-sm font-medium text-slate-700">{t('admin.waitingApproval')}</p>
            <p className="text-xs text-amber-600">{pending.length} {t('admin.pendingCount')}</p>
          </Link>

          <div className="card p-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <TrendingUp className="h-5 w-5" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{formatRWF(data.totals.mxlToDeposit)}</p>
            <p className="text-sm font-medium text-slate-700">{t('admin.stillWithSellers')}</p>
            <p className="text-xs text-slate-400">{t('admin.totalRevenue')}: {formatRWF(data.totals.totalRevenue)}</p>
          </div>
        </section>

        {/* Pending confirmations */}
        {pending.length > 0 && (
          <section id="admin-pending-section">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">{t('admin.pendingDepositsTitle')}</h2>
                <p className="text-sm text-slate-500">{t('admin.pendingDepositsSubtitle')}</p>
              </div>
              <Link to="/confirmations" className="text-sm font-semibold text-brand-700 hover:underline">
                {t('admin.viewAll')}
              </Link>
            </div>
            <div className="card divide-y divide-slate-100">
              {pending.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800">{d.shopName}</span>
                      <span className="font-bold text-slate-900">{formatRWF(d.amount)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDate(String(d.createdAt).slice(0, 10))}
                      {d.bankRef ? ` · ${t('split.reference')}: ${d.bankRef}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      id={`overview-confirm-${d.id}`}
                      disabled={busyId === d.id}
                      onClick={() => handleReview(d.id, 'confirmed')}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t('split.confirm')}
                    </button>
                    <button
                      id={`overview-reject-${d.id}`}
                      disabled={busyId === d.id}
                      onClick={() => handleReview(d.id, 'rejected')}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t('split.reject')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Shops performance list */}
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">{t('admin.shopsSectionTitle')}</h2>
              <p className="text-sm text-slate-500">{t('admin.shopsSectionSubtitle')}</p>
            </div>
            <Link to="/shops" className="text-sm font-semibold text-brand-700 hover:underline">
              {t('admin.manageShops')}
            </Link>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {data.shops.map((sh) => (
              <div key={sh.id} className="card flex flex-col justify-between p-5" id={`admin-shop-card-${sh.id}`}>
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">{sh.name}</h3>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        {sh.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {sh.location}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3.5 w-3.5" />
                          {sh.sellers.length > 0
                            ? sh.sellers.map((s) => s.username).join(', ')
                            : t('admin.noSellerAssigned')}
                        </span>
                      </div>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                      {sh.pct.seller}% / {sh.pct.mxl}% / {sh.pct.shop}%
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] font-medium text-slate-500">{t('calc.totalRevenue')}</dt>
                      <dd className="mt-0.5 text-sm font-bold text-slate-900">{formatRWF(sh.stats.totalRevenue)}</dd>
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 p-3">
                      <dt className="text-[11px] font-medium text-emerald-700">{t('calc.grossProfit')}</dt>
                      <dd className="mt-0.5 text-sm font-bold text-emerald-800">{formatRWF(sh.stats.grossProfit)}</dd>
                    </div>
                    <div className="rounded-xl bg-sky-50/70 p-3">
                      <dt className="flex items-center gap-1 text-[11px] font-medium text-sky-700">
                        <Wallet className="h-3 w-3" /> {t('admin.shopCash')}
                      </dt>
                      <dd className="mt-0.5 text-sm font-bold text-sky-900">{formatRWF(sh.stats.cashBalance)}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>{t('admin.mxlOwed')}: <b className="text-violet-700">{formatRWF(sh.stats.mxlToDeposit)}</b></span>
                    {sh.stats.mxlPending > 0 && (
                      <span>{t('split.statusPending')}: <b className="text-amber-700">{formatRWF(sh.stats.mxlPending)}</b></span>
                    )}
                    <span>{t('split.shop')}: <b className="text-emerald-700">{formatRWF(sh.stats.shopEarned)}</b></span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <Link
                    to={`/calculations?shopId=${sh.id}`}
                    className="btn-secondary flex-1 gap-1.5 py-2 text-xs"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    {t('admin.viewReport')}
                  </Link>
                  <Link
                    to={`/calculations/profit-trend?shopId=${sh.id}`}
                    className="btn-secondary flex-1 gap-1.5 py-2 text-xs"
                  >
                    <LineChart className="h-3.5 w-3.5" />
                    {t('calc.viewTrend')}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
