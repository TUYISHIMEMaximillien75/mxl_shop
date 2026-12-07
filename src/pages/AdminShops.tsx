import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  KeyRound,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Store,
  UserPlus,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../context/ToastContext';
import { adminApi, type ShopSeller, type ShopSummary } from '../lib/adminApi';
import { formatRWF } from '../lib/format';
import { useI18n } from '../i18n';

interface ShopFormState {
  id?: number;
  name: string;
  location: string;
  openingCash: string;
  sellerPct: string;
  mxlPct: string;
  shopPct: string;
  sellerUsername: string;
  sellerName: string;
  sellerPassword: string;
}

const EMPTY_CREATE: ShopFormState = {
  name: '',
  location: '',
  openingCash: '0',
  sellerPct: '25',
  mxlPct: '25',
  shopPct: '50',
  sellerUsername: '',
  sellerName: '',
  sellerPassword: '',
};

export function AdminShops() {
  const { t } = useI18n();
  const toast = useToast();
  const [shops, setShops] = useState<ShopSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [shopModal, setShopModal] = useState<ShopFormState | null>(null);
  const [sellerModal, setSellerModal] = useState<{ shop: ShopSummary; username: string; displayName: string; password: string } | null>(null);
  const [pwModal, setPwModal] = useState<{ seller: ShopSeller; password: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getOverview();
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

  const splitTotal = shopModal
    ? Number(shopModal.sellerPct || 0) + Number(shopModal.mxlPct || 0) + Number(shopModal.shopPct || 0)
    : 100;
  const splitValid =
    shopModal !== null &&
    Math.abs(splitTotal - 100) < 0.001 &&
    [shopModal.sellerPct, shopModal.mxlPct, shopModal.shopPct].every((v) => v !== '' && Number(v) >= 0);

  const submitShop = async (e: FormEvent) => {
    e.preventDefault();
    if (!shopModal || busy || !splitValid) return;
    setBusy(true);
    try {
      if (shopModal.id) {
        await adminApi.updateShop({
          id: shopModal.id,
          name: shopModal.name,
          location: shopModal.location,
          openingCash: Number(shopModal.openingCash || 0),
          sellerPct: Number(shopModal.sellerPct),
          mxlPct: Number(shopModal.mxlPct),
          shopPct: Number(shopModal.shopPct),
        });
        toast(t('admin.shopUpdated'));
      } else {
        await adminApi.createShop({
          name: shopModal.name,
          location: shopModal.location,
          openingCash: Number(shopModal.openingCash || 0),
          sellerPct: Number(shopModal.sellerPct),
          mxlPct: Number(shopModal.mxlPct),
          shopPct: Number(shopModal.shopPct),
          sellerUsername: shopModal.sellerUsername || undefined,
          sellerName: shopModal.sellerName || undefined,
          sellerPassword: shopModal.sellerPassword || undefined,
        });
        toast(t('admin.shopCreated'));
      }
      setShopModal(null);
      await load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitAddSeller = async (e: FormEvent) => {
    e.preventDefault();
    if (!sellerModal || busy) return;
    setBusy(true);
    try {
      await adminApi.addSeller({
        shopId: sellerModal.shop.id,
        username: sellerModal.username,
        displayName: sellerModal.displayName || sellerModal.username,
        password: sellerModal.password,
      });
      toast(t('admin.sellerAdded'));
      setSellerModal(null);
      await load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitResetPw = async (e: FormEvent) => {
    e.preventDefault();
    if (!pwModal || busy) return;
    setBusy(true);
    try {
      await adminApi.resetSellerPassword(pwModal.seller.id, pwModal.password);
      toast(t('admin.passwordUpdated'));
      setPwModal(null);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const actions = (
    <div className="flex flex-wrap gap-2">
      <button className="btn-secondary gap-1.5" onClick={load} disabled={loading} id="shops-refresh">
        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        {t('calc.refresh')}
      </button>
      <button className="btn-primary gap-1.5" onClick={() => setShopModal(EMPTY_CREATE)} id="shops-create-btn">
        <Plus className="h-4 w-4" />
        {t('admin.createShop')}
      </button>
    </div>
  );

  return (
    <>
      <PageHeader title={t('admin.shopsTitle')} description={t('admin.shopsSubtitle')} actions={actions} />

      {error ? (
        <div className="card border-red-200 bg-red-50 px-6 py-10 text-center">
          <p className="font-semibold text-red-800">{t('common.loadError')}</p>
          <p className="mt-1 text-sm text-red-700">{error}</p>
          <button className="btn-secondary mt-4" onClick={load}>{t('common.tryAgain')}</button>
        </div>
      ) : !shops ? (
        <div className="card flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          {t('common.loading')}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {shops.map((sh) => (
            <section key={sh.id} className="card flex flex-col justify-between p-5" id={`shop-manage-${sh.id}`}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                      <Store className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">{sh.name}</h2>
                      <p className="flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5" />
                        {sh.location || t('admin.noLocation')}
                      </p>
                    </div>
                  </div>
                  <button
                    id={`shop-edit-${sh.id}`}
                    className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={() =>
                      setShopModal({
                        id: sh.id,
                        name: sh.name,
                        location: sh.location,
                        openingCash: String(sh.openingCash),
                        sellerPct: String(sh.pct.seller),
                        mxlPct: String(sh.pct.mxl),
                        shopPct: String(sh.pct.shop),
                        sellerUsername: '',
                        sellerName: '',
                        sellerPassword: '',
                      })
                    }
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t('admin.editSplitSettings')}
                  </button>
                </div>

                {/* Split & Opening Cash */}
                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-slate-500">{t('split.seller')}</p>
                    <p className="font-bold text-sky-700">{sh.pct.seller}%</p>
                  </div>
                  <div>
                    <p className="text-slate-500">MXL</p>
                    <p className="font-bold text-violet-700">{sh.pct.mxl}%</p>
                  </div>
                  <div>
                    <p className="text-slate-500">{t('split.shop')}</p>
                    <p className="font-bold text-emerald-700">{sh.pct.shop}%</p>
                  </div>
                  <div>
                    <p className="text-slate-500">{t('settings.openingCash')}</p>
                    <p className="font-bold text-slate-900">{formatRWF(sh.openingCash)}</p>
                  </div>
                </div>

                {/* Sellers assigned */}
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      {t('admin.sellersLabel')}
                    </span>
                    <button
                      type="button"
                      id={`shop-add-seller-${sh.id}`}
                      onClick={() => setSellerModal({ shop: sh, username: '', displayName: '', password: '' })}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {t('admin.addSeller')}
                    </button>
                  </div>

                  {sh.sellers.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-400">
                      {t('admin.noSellerAssigned')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {sh.sellers.map((s) => (
                        <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                          <div>
                            <span className="font-semibold text-slate-800">{s.displayName}</span>
                            <span className="ml-2 text-xs text-slate-400">@{s.username}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPwModal({ seller: s, password: '' })}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            {t('admin.resetPassword')}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                <span>{t('calc.totalRevenue')}: <b className="text-slate-800">{formatRWF(sh.stats.totalRevenue)}</b></span>
                <Link to={`/calculations?shopId=${sh.id}`} className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
                  <BarChart3 className="h-3.5 w-3.5" />
                  {t('admin.viewReport')}
                </Link>
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Create / Edit Shop Modal */}
      <Modal
        open={shopModal !== null}
        onClose={() => setShopModal(null)}
        title={shopModal?.id ? t('admin.editShopTitle') : t('admin.createShop')}
      >
        {shopModal && (
          <form onSubmit={submitShop} className="space-y-4">
            <div>
              <label className="label">{t('admin.shopName')}</label>
              <input
                id="shop-form-name"
                required
                className="input"
                value={shopModal.name}
                onChange={(e) => setShopModal({ ...shopModal, name: e.target.value })}
                placeholder="e.g. Kimironko Branch"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">{t('admin.location')}</label>
                <input
                  id="shop-form-location"
                  className="input"
                  value={shopModal.location}
                  onChange={(e) => setShopModal({ ...shopModal, location: e.target.value })}
                  placeholder="e.g. Kigali"
                />
              </div>
              <div>
                <label className="label">{t('settings.openingCash')} (RWF)</label>
                <input
                  id="shop-form-opening-cash"
                  type="number"
                  min={0}
                  className="input"
                  value={shopModal.openingCash}
                  onChange={(e) => setShopModal({ ...shopModal, openingCash: e.target.value })}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-sm font-semibold text-slate-900">{t('split.pctTitle')}</p>
              <p className="text-xs text-slate-500">{t('split.futureOnly')}</p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div>
                  <label className="label text-xs">{t('split.seller')} %</label>
                  <input
                    id="shop-form-pct-seller"
                    type="number"
                    min={0}
                    max={100}
                    className="input"
                    value={shopModal.sellerPct}
                    onChange={(e) => setShopModal({ ...shopModal, sellerPct: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label text-xs">MXL %</label>
                  <input
                    id="shop-form-pct-mxl"
                    type="number"
                    min={0}
                    max={100}
                    className="input"
                    value={shopModal.mxlPct}
                    onChange={(e) => setShopModal({ ...shopModal, mxlPct: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label text-xs">{t('split.shop')} %</label>
                  <input
                    id="shop-form-pct-shop"
                    type="number"
                    min={0}
                    max={100}
                    className="input"
                    value={shopModal.shopPct}
                    onChange={(e) => setShopModal({ ...shopModal, shopPct: e.target.value })}
                  />
                </div>
              </div>
              <p className={`mt-2 text-xs font-semibold ${splitValid ? 'text-emerald-700' : 'text-red-600'}`}>
                {t('split.total')}: {Math.round(splitTotal * 100) / 100}%
                {!splitValid && ` — ${t('split.mustBe100')}`}
              </p>
            </div>

            {!shopModal.id && (
              <div className="rounded-xl border border-slate-200 p-3.5">
                <p className="text-sm font-semibold text-slate-900">{t('admin.initialSellerTitle')}</p>
                <p className="text-xs text-slate-500">{t('admin.initialSellerHint')}</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="label text-xs">{t('auth.username')}</label>
                    <input
                      id="shop-form-seller-user"
                      className="input"
                      value={shopModal.sellerUsername}
                      onChange={(e) => setShopModal({ ...shopModal, sellerUsername: e.target.value })}
                      placeholder="e.g. Jean"
                    />
                  </div>
                  <div>
                    <label className="label text-xs">{t('admin.displayName')}</label>
                    <input
                      id="shop-form-seller-name"
                      className="input"
                      value={shopModal.sellerName}
                      onChange={(e) => setShopModal({ ...shopModal, sellerName: e.target.value })}
                      placeholder="e.g. Jean Paul"
                    />
                  </div>
                  <div>
                    <label className="label text-xs">{t('auth.password')}</label>
                    <input
                      id="shop-form-seller-pass"
                      type="password"
                      className="input"
                      value={shopModal.sellerPassword}
                      onChange={(e) => setShopModal({ ...shopModal, sellerPassword: e.target.value })}
                      placeholder="min 4 chars"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setShopModal(null)}>
                {t('split.cancel')}
              </button>
              <button
                type="submit"
                id="shop-form-submit"
                className="btn-primary gap-1.5"
                disabled={busy || !shopModal.name.trim() || !splitValid}
              >
                <Save className="h-4 w-4" />
                {t('split.save')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add Seller Modal */}
      <Modal
        open={sellerModal !== null}
        onClose={() => setSellerModal(null)}
        title={sellerModal ? `${t('admin.addSeller')} — ${sellerModal.shop.name}` : ''}
      >
        {sellerModal && (
          <form onSubmit={submitAddSeller} className="space-y-4">
            <div>
              <label className="label">{t('auth.username')}</label>
              <input
                required
                className="input"
                value={sellerModal.username}
                onChange={(e) => setSellerModal({ ...sellerModal, username: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('admin.displayName')}</label>
              <input
                className="input"
                value={sellerModal.displayName}
                onChange={(e) => setSellerModal({ ...sellerModal, displayName: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('auth.password')}</label>
              <input
                required
                type="password"
                minLength={4}
                className="input"
                value={sellerModal.password}
                onChange={(e) => setSellerModal({ ...sellerModal, password: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setSellerModal(null)}>
                {t('split.cancel')}
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {t('split.save')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset Seller Password Modal */}
      <Modal
        open={pwModal !== null}
        onClose={() => setPwModal(null)}
        title={pwModal ? `${t('admin.resetPassword')} — ${pwModal.seller.username}` : ''}
      >
        {pwModal && (
          <form onSubmit={submitResetPw} className="space-y-4">
            <div>
              <label className="label">{t('admin.newPassword')}</label>
              <input
                required
                type="password"
                minLength={4}
                className="input"
                value={pwModal.password}
                onChange={(e) => setPwModal({ ...pwModal, password: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setPwModal(null)}>
                {t('split.cancel')}
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {t('split.save')}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
