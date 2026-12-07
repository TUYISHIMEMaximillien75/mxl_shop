import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, RefreshCw } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { formatNumber, formatRWF } from '../lib/format';
import { useI18n } from '../i18n';

interface DailyProfit { day: string; profit: number; revenue: number }
interface Point { day: string; rolling: number; daily: number }
type Zone = 'green' | 'yellow' | 'red';

const WINDOW = 7;
const RANGES = [14, 30, 90] as const;

// Chart geometry (SVG viewBox units – scales fluidly on every device)
const W = 640, H = 320, PL = 58, PR = 14, PT = 16, PB = 30;

function shortDate(iso: string) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

const ZONE_STYLE: Record<Zone, { bg: string; text: string; chip: string; dot: string }> = {
  green:  { bg: '#d1fae5', text: 'text-emerald-800', chip: 'bg-emerald-50 border-emerald-200', dot: '#10b981' },
  yellow: { bg: '#fef3c7', text: 'text-amber-800',   chip: 'bg-amber-50 border-amber-200',     dot: '#f59e0b' },
  red:    { bg: '#fee2e2', text: 'text-red-800',     chip: 'bg-red-50 border-red-200',         dot: '#ef4444' },
};

export function ProfitTrend() {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopIdParam = searchParams.get('shopId');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [rows, setRows] = useState<DailyProfit[] | null>(null);
  const [shops, setShops] = useState<{ id: number; name: string }[]>([]);
  const [activeShopId, setActiveShopId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = shopIdParam ? `&shopId=${encodeURIComponent(shopIdParam)}` : '';
      const res = await fetch(`/api/profit-trend?days=${days}${qs}`);
      if (!res.ok) throw new Error(await res.text());
      const json = await res.json();
      setRows(json.daily);
      if (json.shops) setShops(json.shops);
      if (json.shopId) setActiveShopId(json.shopId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [days, shopIdParam]);

  useEffect(() => { load(); }, [load]);

  // 7-day rolling profit for each day in the visible range
  const points: Point[] = useMemo(() => {
    if (!rows) return [];
    const out: Point[] = [];
    for (let i = WINDOW - 1; i < rows.length; i++) {
      let sum = 0;
      for (let j = i - WINDOW + 1; j <= i; j++) sum += rows[j].profit;
      out.push({ day: rows[i].day, rolling: sum, daily: rows[i].profit });
    }
    return out;
  }, [rows]);

  const peak = Math.max(...points.map((p) => p.rolling), 0);
  const hasProfit = peak > 0;
  const minV = Math.min(...points.map((p) => p.rolling), 0);
  const yMax = Math.max(peak * 1.1, 1);
  // Zones are relative to the seller's best 7-day profit in this period
  const greenFrom = peak * 0.66;
  const yellowFrom = peak * 0.33;

  const zoneOf = (v: number): Zone => (v >= greenFrom ? 'green' : v >= yellowFrom ? 'yellow' : 'red');

  const x = (i: number) => PL + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (W - PL - PR));
  const y = (v: number) => PT + (1 - (v - minV) / (yMax - minV)) * (H - PT - PB);

  const last = points[points.length - 1];
  const prev = points[Math.max(0, points.length - 1 - WINDOW)];
  const delta = last && prev ? last.rolling - prev.rolling : 0;
  const currentZone: Zone = last ? zoneOf(last.rolling) : 'red';
  const zoneLabel = { green: t('trend.zoneGreen'), yellow: t('trend.zoneYellow'), red: t('trend.zoneRed') };

  // Consecutive trailing days with no profit
  let idleDays = 0;
  if (rows) for (let i = rows.length - 1; i >= 0 && rows[i].profit <= 0; i--) idleDays++;

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.rolling).toFixed(1)}`).join(' ');
  const areaPath = points.length
    ? `${linePath} L${x(points.length - 1).toFixed(1)},${y(minV).toFixed(1)} L${x(0).toFixed(1)},${y(minV).toFixed(1)} Z`
    : '';

  // Zone band boundaries in px
  const yTop = y(yMax), yGreen = y(greenFrom), yYellow = y(yellowFrom), yBottom = y(minV);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((vx - PL) / (W - PL - PR)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const labelEvery = Math.ceil(points.length / 7);
  const hp = hover !== null ? points[hover] : null;

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {isAdmin && shops.length > 0 && (
        <select
          id="trend-shop-select"
          className="input w-auto min-w-[11rem]"
          value={activeShopId ?? ''}
          onChange={(e) => setSearchParams({ shopId: e.target.value })}
        >
          {shops.map((sh) => (
            <option key={sh.id} value={sh.id}>{sh.name}</option>
          ))}
        </select>
      )}
      <Link
        to={isAdmin && activeShopId ? `/calculations?shopId=${activeShopId}` : '/calculations'}
        className="btn-secondary gap-1.5"
        id="trend-back"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('trend.back')}
      </Link>
    </div>
  );

  return (
    <>
      <PageHeader title={t('trend.title')} description={t('trend.subtitle')} actions={actions} />

      <div className="space-y-5">
        {/* Range selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1" role="tablist">
            {RANGES.map((r) => (
              <button
                key={r}
                id={`trend-range-${r}`}
                role="tab"
                aria-selected={days === r}
                onClick={() => setDays(r)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${days === r ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {t('trend.rangeDays', { n: r })}
              </button>
            ))}
          </div>
          <button className="btn-secondary gap-1.5" onClick={load} disabled={loading} id="trend-refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {t('calc.refresh')}
          </button>
        </div>

        {error ? (
          <div className="card border-red-200 bg-red-50 px-6 py-10 text-center">
            <p className="font-semibold text-red-800">{t('common.loadError')}</p>
            <p className="mt-1 text-sm text-red-700">{error}</p>
            <button className="btn-secondary mt-4" onClick={load}>{t('common.tryAgain')}</button>
          </div>
        ) : loading && !rows ? (
          <div className="card flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            {t('common.loading')}
          </div>
        ) : !hasProfit ? (
          <div className="card flex flex-col items-center py-14 text-center">
            <p className="font-semibold text-slate-600">{t('trend.empty')}</p>
            <p className="text-sm text-slate-400">{t('trend.emptyHint')}</p>
          </div>
        ) : (
          <>
            {/* Status cards */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className={`card border p-4 ${ZONE_STYLE[currentZone].chip}`} id="trend-status">
                <p className="text-xs font-medium text-slate-500">{t('trend.status')}</p>
                <p className={`mt-1 text-xl font-bold ${ZONE_STYLE[currentZone].text}`}>{zoneLabel[currentZone]}</p>
                <p className="mt-0.5 text-xs text-slate-500">{t(`trend.advice.${currentZone}` as 'trend.advice.green')}</p>
              </div>
              <div className="card p-4">
                <p className="text-xs font-medium text-slate-500">{t('trend.last7')}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{formatRWF(last?.rolling ?? 0)}</p>
                <p className={`mt-0.5 flex items-center gap-1 text-xs font-semibold ${delta > 0 ? 'text-emerald-700' : delta < 0 ? 'text-red-600' : 'text-slate-500'}`}>
                  {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : delta < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />}
                  {delta > 0 ? '+' : ''}{formatNumber(delta)} {t('trend.vsPrev')}
                </p>
              </div>
              <div className="card p-4">
                <p className="text-xs font-medium text-slate-500">{t('trend.idle')}</p>
                <p className={`mt-1 text-xl font-bold ${idleDays >= 3 ? 'text-red-600' : 'text-slate-900'}`}>
                  {t('trend.idleDays', { n: idleDays })}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{t('trend.idleHint')}</p>
              </div>
            </div>

            {/* Chart */}
            <div className="card p-3 sm:p-5">
              <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{t('trend.chartTitle')}</span>
                {(['green', 'yellow', 'red'] as Zone[]).map((z) => (
                  <span key={z} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm" style={{ background: ZONE_STYLE[z].bg, outline: `1px solid ${ZONE_STYLE[z].dot}55` }} />
                    {zoneLabel[z]}
                  </span>
                ))}
              </div>

              <div className="relative">
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-auto w-full touch-pan-y select-none"
                  onPointerMove={onMove}
                  onPointerDown={onMove}
                  onPointerLeave={() => setHover(null)}
                  role="img"
                  aria-label={t('trend.chartTitle')}
                  id="trend-chart"
                >
                  <defs>
                    <linearGradient id="trend-stroke" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={yTop} y2={yBottom}>
                      <stop offset="0" stopColor="#10b981" />
                      <stop offset={(yGreen - yTop) / (yBottom - yTop)} stopColor="#10b981" />
                      <stop offset={(yGreen - yTop) / (yBottom - yTop)} stopColor="#f59e0b" />
                      <stop offset={(yYellow - yTop) / (yBottom - yTop)} stopColor="#f59e0b" />
                      <stop offset={(yYellow - yTop) / (yBottom - yTop)} stopColor="#ef4444" />
                      <stop offset="1" stopColor="#ef4444" />
                    </linearGradient>
                  </defs>

                  {/* Soft zone backgrounds */}
                  <rect x={PL} y={yTop} width={W - PL - PR} height={yGreen - yTop} fill={ZONE_STYLE.green.bg} opacity={0.75} />
                  <rect x={PL} y={yGreen} width={W - PL - PR} height={yYellow - yGreen} fill={ZONE_STYLE.yellow.bg} opacity={0.8} />
                  <rect x={PL} y={yYellow} width={W - PL - PR} height={yBottom - yYellow} fill={ZONE_STYLE.red.bg} opacity={0.8} />

                  {/* Y axis labels */}
                  {[yMax, greenFrom, yellowFrom, 0].map((v, i) => (
                    <text key={i} x={PL - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="#64748b">
                      {formatNumber(Math.round(v))}
                    </text>
                  ))}
                  {[greenFrom, yellowFrom].map((v, i) => (
                    <line key={i} x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="#94a3b8" strokeDasharray="3 4" strokeWidth="0.8" />
                  ))}
                  {minV < 0 && <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="#64748b" strokeWidth="0.8" />}

                  {/* X axis labels */}
                  {points.map((p, i) =>
                    i % labelEvery === 0 || i === points.length - 1 ? (
                      <text key={p.day} x={x(i)} y={H - 10} textAnchor="middle" fontSize="10" fill="#64748b">
                        {shortDate(p.day)}
                      </text>
                    ) : null,
                  )}

                  {/* Line */}
                  <path d={areaPath} fill="url(#trend-stroke)" opacity={0.12} />
                  <path d={linePath} fill="none" stroke="url(#trend-stroke)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />

                  {/* Latest point */}
                  {last && <circle cx={x(points.length - 1)} cy={y(last.rolling)} r="4.5" fill="#fff" stroke={ZONE_STYLE[currentZone].dot} strokeWidth="2.5" />}

                  {/* Hover marker */}
                  {hp && hover !== null && (
                    <g>
                      <line x1={x(hover)} x2={x(hover)} y1={PT} y2={H - PB} stroke="#475569" strokeWidth="0.8" strokeDasharray="3 3" />
                      <circle cx={x(hover)} cy={y(hp.rolling)} r="5" fill={ZONE_STYLE[zoneOf(hp.rolling)].dot} stroke="#fff" strokeWidth="2" />
                    </g>
                  )}
                </svg>

                {hp && hover !== null && (
                  <div
                    className="pointer-events-none absolute top-2 z-10 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur"
                    style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > points.length / 2 ? '-105%' : '5%'})` }}
                  >
                    <p className="font-semibold text-slate-800">{shortDate(hp.day)}</p>
                    <p className="text-slate-600">{t('trend.tipRolling')}: <b className="text-slate-900">{formatRWF(hp.rolling)}</b></p>
                    <p className="text-slate-600">{t('trend.tipDaily')}: <b className={hp.daily > 0 ? 'text-emerald-700' : 'text-slate-500'}>{formatRWF(hp.daily)}</b></p>
                  </div>
                )}
              </div>

              <p className="mt-2 text-xs text-slate-400">{t('trend.howItWorks')}</p>
            </div>
          </>
        )}
      </div>
    </>
  );
}
