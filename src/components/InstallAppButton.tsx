import { useState } from 'react';
import { Download, MoreVertical, Share } from 'lucide-react';
import { Modal } from './Modal';
import { useI18n } from '../i18n';
import { usePwaInstall } from '../lib/pwaInstall';

interface InstallAppButtonProps {
  id?: string;
  variant?: 'header' | 'login';
  alwaysShow?: boolean;
}

export function InstallAppButton({ id = 'install-app-btn', variant = 'header', alwaysShow = false }: InstallAppButtonProps) {
  const { t } = useI18n();
  const { showButton, installed, isIos, triggerInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (installed || (!alwaysShow && !showButton)) return null;

  const onClick = async () => {
    const result = await triggerInstall();
    if (result === 'manual') setGuideOpen(true);
  };

  const cls =
    variant === 'login'
      ? 'inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-800 transition hover:bg-brand-100'
      : 'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-800 transition hover:bg-brand-100';

  return (
    <>
      <button id={id} type="button" onClick={onClick} className={cls} aria-label={t('pwa.install')}>
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{t('pwa.install')}</span>
      </button>

      <Modal open={guideOpen} onClose={() => setGuideOpen(false)} title={t('pwa.guideTitle')}>
        <div className="space-y-4 text-sm text-slate-600">
          <p>{t('pwa.guideIntro')}</p>
          {isIos ? (
            <ol className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-700">
              <li className="flex items-start gap-2">
                <span className="font-bold text-brand-700">1.</span>
                <span>
                  {t('pwa.iosStep1')} <Share className="inline h-4 w-4 text-brand-600" />
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-brand-700">2.</span>
                <span>{t('pwa.iosStep2')}</span>
              </li>
            </ol>
          ) : (
            <ol className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-slate-700">
              <li className="flex items-start gap-2">
                <span className="font-bold text-brand-700">1.</span>
                <span>
                  {t('pwa.androidStep1')} <MoreVertical className="inline h-4 w-4 text-brand-600" />
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-brand-700">2.</span>
                <span>{t('pwa.androidStep2')}</span>
              </li>
            </ol>
          )}
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={() => setGuideOpen(false)}>
              {t('pwa.gotIt')}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
