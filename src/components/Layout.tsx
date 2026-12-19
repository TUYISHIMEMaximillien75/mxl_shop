import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { AlertTriangle, CloudOff, Globe, LogOut, Menu, RefreshCw, Store, Trash2, Wifi } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { discardOutboxItem, subscribeSyncStatus, syncOutbox, type SyncStatus } from '../lib/offlineSync';
import { InstallAppButton } from './InstallAppButton';
import { Sidebar } from './Sidebar';
import { useI18n, type Locale } from '../i18n';

export function Layout() {
  const [open, setOpen] = useState(false);
  const { locale, setLocale, t } = useI18n();
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [sync, setSync] = useState<SyncStatus>({
    online: navigator.onLine,
    syncing: false,
    pendingCount: 0,
    needsReauth: false,
    lastSyncedAt: null,
    failedItems: [],
  });

  useEffect(() => subscribeSyncStatus(setSync), []);

  useEffect(() => {
    const onSynced = () => toast(t('offline.syncedToast'));
    window.addEventListener('mxl-synced', onSynced);
    return () => window.removeEventListener('mxl-synced', onSynced);
  }, [toast, t]);

  const handleLogout = () => {
    navigate('/', { replace: true });
    void logout();
  };

  const toggle = () => setLocale(locale === 'en' ? 'rw' : 'en');
  const otherLabel: Record<Locale, string> = { en: 'RW', rw: 'EN' };

  return (
    <div className="min-h-screen">
      <Sidebar open={open} onClose={() => setOpen(false)} />

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 sm:gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur">
          {/* Mobile: hamburger + logo */}
          <button className="icon-btn lg:hidden" onClick={() => setOpen(true)} aria-label={t('app.openMenu')} id="open-menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white">
              <Store className="h-4 w-4" />
            </div>
            <span className="font-bold text-slate-900">MXL shops</span>
          </div>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Online / Offline / Sync status */}
          {sync.syncing ? (
            <span
              id="sync-status"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              <span className="hidden sm:inline">{t('offline.syncing')}</span>
            </span>
          ) : !sync.online ? (
            <span
              id="sync-status"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800"
            >
              <CloudOff className="h-3.5 w-3.5" />
              <span>{t('offline.badge')}</span>
              {sync.pendingCount > 0 && <span>· {sync.pendingCount}</span>}
            </span>
          ) : sync.pendingCount > 0 ? (
            <button
              id="sync-now-btn"
              onClick={() => void syncOutbox(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('offline.syncPending', { n: sync.pendingCount })}</span>
            </button>
          ) : (
            <span
              id="sync-status"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700"
            >
              <Wifi className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('offline.online')}</span>
            </span>
          )}

          {/* Install App button (shown on mobile or when browser offers PWA install) */}
          <InstallAppButton id="header-install-app" variant="header" />

          {/* Language toggle — always visible */}
          <button
            id="lang-toggle"
            onClick={toggle}
            aria-label={t('app.language')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Globe className="h-3.5 w-3.5 text-brand-600" />
            {otherLabel[locale]}
          </button>

          {user && (
            <div className="flex items-center gap-2" id="user-menu">
              {user.shopName && user.role === 'seller' && (
                <span className="hidden rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 md:inline">
                  {user.shopName}
                </span>
              )}
              <div className="hidden text-right leading-tight sm:block">
                <p className="text-sm font-semibold text-slate-900">{user.name}</p>
                <p className={`text-[11px] font-semibold uppercase ${user.role === 'admin' ? 'text-violet-600' : 'text-sky-600'}`}>
                  {user.role === 'admin' ? t('auth.roleAdmin') : t('auth.roleSeller')}
                </p>
              </div>
              <button
                id="logout-btn"
                onClick={handleLogout}
                aria-label={t('auth.logout')}
                title={t('auth.logout')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('auth.logout')}</span>
              </button>
            </div>
          )}
        </header>

        {/* Sync warnings (expired session or conflict) */}
        {sync.needsReauth && sync.pendingCount > 0 && (
          <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>{t('offline.reauthNeeded', { n: sync.pendingCount })}</span>
              <button className="btn-primary px-3 py-1.5 text-xs" onClick={handleLogout}>
                {t('auth.signIn')}
              </button>
            </div>
          </div>
        )}

        {sync.failedItems.length > 0 && (
          <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {t('offline.syncConflicts')}
                </span>
                {sync.online && (
                  <button className="underline" onClick={() => void syncOutbox(true)}>
                    {t('common.tryAgain')}
                  </button>
                )}
              </div>
              {sync.failedItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 border-t border-red-200/70 pt-1.5">
                  <span className="truncate">{item.method} {item.url}: {item.error}</span>
                  {item.id != null && (
                    <button
                      onClick={() => void discardOutboxItem(item.id!)}
                      className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t('offline.discard')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
