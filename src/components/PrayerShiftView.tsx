import React, { useMemo, useState } from 'react';
import { BookOpen, Compass, Info } from 'lucide-react';
import type {
  AnnualPrayerPoint,
  AnnualPrayerSwingSummary,
  AsrJuristicMethod,
  DailyPrayerSchedule,
  GeoLocation,
  HighLatitudeRule,
  Language,
  PrayerMethodId,
  PrayerName,
  SolarPosition,
} from '../types/helioscope';
import { getPrayerMethods } from '../utils/prayerMath';
import { azimuthToCompass, formatDurationMinutes, formatMinutesAsClock } from '../utils/solarMath';

interface PrayerShiftViewProps {
  lang: Language;
  location: GeoLocation;
  dateIso: string;
  localMinutes: number;
  solarPosition: SolarPosition;
  dailyPrayer: DailyPrayerSchedule;
  annualPoints: AnnualPrayerPoint[];
  annualSwings: AnnualPrayerSwingSummary[];
  methodId: PrayerMethodId;
  asrMethod: AsrJuristicMethod;
  highLatRule: HighLatitudeRule;
  onMethodChange: (id: PrayerMethodId) => void;
  onAsrMethodChange: (m: AsrJuristicMethod) => void;
  onHighLatRuleChange: (r: HighLatitudeRule) => void;
  onJumpToTime: (minutes: number, targetDateIso?: string) => void;
  onSelectLocation: (loc: GeoLocation) => void;
  onOpenLogicGuide?: () => void;
}

const PRAYER_ORDER: PrayerName[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

const PRAYER_COLORS: Record<PrayerName, string> = {
  fajr: '#38BDF8',
  sunrise: '#FDE68A',
  dhuhr: '#F59E0B',
  asr: '#FB923C',
  maghrib: '#F43F5E',
  isha: '#A78BFA',
};

const LATITUDE_EXAMPLES_FR: GeoLocation[] = [
  { lat: 1.3521, lng: 103.8198, name: 'Singapour (1,4°N)', elevationMeters: 15 },
  { lat: 21.4225, lng: 39.8262, name: 'La Mecque (21,4°N)', elevationMeters: 277 },
  { lat: 30.0444, lng: 31.2357, name: 'Le Caire (30,0°N)', elevationMeters: 23 },
  { lat: 41.0082, lng: 28.9784, name: 'Istanbul (41,0°N)', elevationMeters: 40 },
  { lat: 48.8566, lng: 2.3522, name: 'Paris (48,9°N)', elevationMeters: 35 },
  { lat: 59.9139, lng: 10.7522, name: 'Oslo (59,9°N)', elevationMeters: 23 },
];

const LATITUDE_EXAMPLES_EN: GeoLocation[] = [
  { lat: 1.3521, lng: 103.8198, name: 'Singapore (1.4°N)', elevationMeters: 15 },
  { lat: 21.4225, lng: 39.8262, name: 'Makkah (21.4°N)', elevationMeters: 277 },
  { lat: 30.0444, lng: 31.2357, name: 'Cairo (30.0°N)', elevationMeters: 23 },
  { lat: 41.0082, lng: 28.9784, name: 'Istanbul (41.0°N)', elevationMeters: 40 },
  { lat: 48.8566, lng: 2.3522, name: 'Paris (48.9°N)', elevationMeters: 35 },
  { lat: 59.9139, lng: 10.7522, name: 'Oslo (59.9°N)', elevationMeters: 23 },
];

function formatDeltaSeconds(sec: number | null, lang: Language): string {
  const isEn = lang === 'en';
  if (sec === null) return '—';
  if (Math.abs(sec) < 3) return isEn ? '0s (turning point)' : '0s (point d’inflexion)';
  const sign = sec > 0 ? '+' : '-';
  const abs = Math.abs(sec);
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  const suffix = isEn ? '/day' : '/jour';
  if (m === 0) return `${sign}${s}s${suffix}`;
  return `${sign}${m}m ${String(s).padStart(2, '0')}s${suffix}`;
}

export const PrayerShiftView: React.FC<PrayerShiftViewProps> = ({
  lang,
  location,
  dateIso,
  localMinutes,
  solarPosition,
  dailyPrayer,
  annualPoints,
  annualSwings,
  methodId,
  asrMethod,
  highLatRule,
  onMethodChange,
  onAsrMethodChange,
  onHighLatRuleChange,
  onJumpToTime,
  onSelectLocation,
  onOpenLogicGuide,
}) => {
  const isEn = lang === 'en';
  const prayerMethods = useMemo(() => getPrayerMethods(lang), [lang]);
  const latitudeExamples = isEn ? LATITUDE_EXAMPLES_EN : LATITUDE_EXAMPLES_FR;
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  // Determine next upcoming prayer relative to localMinutes
  const nextPrayerInfo = useMemo(() => {
    for (const key of PRAYER_ORDER) {
      const ev = dailyPrayer.prayers[key];
      if (ev.minutesLocal !== null && ev.minutesLocal > localMinutes) {
        return {
          event: ev,
          minutesUntil: ev.minutesLocal - localMinutes,
        };
      }
    }
    // Wrap to tomorrow's Fajr
    const fajr = dailyPrayer.prayers.fajr;
    return {
      event: fajr,
      minutesUntil: fajr.minutesLocal !== null ? 1440 - localMinutes + fajr.minutesLocal : null,
    };
  }, [dailyPrayer, localMinutes]);

  // 365-Day Annual Shifting SVG Geometry
  const W = 760;
  const H = 290;
  const padL = 48;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOfDoy = (doy: number) => padL + ((doy - 1) / 364) * plotW;
  const yOfMin = (m: number) => padT + (Math.max(0, Math.min(1440, m)) / 1440) * plotH;

  const buildAnnualPath = (key: PrayerName) => {
    let d = '';
    let penDown = false;
    let prevY: number | null = null;
    for (const pt of annualPoints) {
      const val = pt[key];
      if (val === null) {
        penDown = false;
        prevY = null;
        continue;
      }
      // Break path cleanly if Isha wraps past midnight
      if (prevY !== null && Math.abs(val - prevY) > 360) {
        penDown = false;
      }
      const x = xOfDoy(pt.dayOfYear);
      const y = yOfMin(val);
      d += `${penDown ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `;
      penDown = true;
      prevY = val;
    }
    return d.trim();
  };

  // Equation of Time + Declination dual-mechanics chart
  const MW = 440;
  const MH = 165;
  const mPadL = 38;
  const mPadR = 38;
  const mPadT = 16;
  const mPadB = 26;
  const mPlotW = MW - mPadL - mPadR;
  const mPlotH = MH - mPadT - mPadB;

  const mxOfDoy = (doy: number) => mPadL + ((doy - 1) / 364) * mPlotW;
  const yOfDecl = (deg: number) => mPadT + ((25 - deg) / 50) * mPlotH;
  const yOfEot = (min: number) => mPadT + ((20 - min) / 40) * mPlotH;

  const declPath = annualPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mxOfDoy(pt.dayOfYear).toFixed(1)} ${yOfDecl(pt.declinationDeg).toFixed(1)}`)
    .join(' ');
  const eotPath = annualPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mxOfDoy(pt.dayOfYear).toFixed(1)} ${yOfEot(pt.equationOfTimeMin).toFixed(1)}`)
    .join(' ');

  const hoveredAnnualPt = hoveredDayIdx !== null ? annualPoints[hoveredDayIdx] : null;
  const MONTHS = isEn
    ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    : ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'];
  const MONTH_DOY = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

  // Visual gnomon shadow scale for the live Asr geometry diagram
  const gnomonHeightPx = 56;
  const scaleShadowPx = (ratio: number) => Math.min(205, Math.max(8, ratio * 38));
  const noonShadowPx = scaleShadowPx(dailyPrayer.noonShadowRatio);
  const asrStdShadowPx = scaleShadowPx(1 + dailyPrayer.noonShadowRatio);
  const asrHanafiShadowPx = scaleShadowPx(2 + dailyPrayer.noonShadowRatio);
  const liveShadowPx =
    solarPosition.shadowRatio !== null ? scaleShadowPx(solarPosition.shadowRatio) : null;

  return (
    <div className="space-y-6">
      {/* Configuration & Latitude Explorer Bar */}
      <section className="border border-slate-800 bg-[#0B0F17] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {isEn
                ? 'Islamic Prayer Times & Astronomical Shifting Observatory'
                : 'Observatoire des horaires de prière et de leur dérive astronomique'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Understand how Earth’s 23.44° axial tilt, orbital eccentricity (Equation of Time), and latitude shift the five daily prayers across the year.'
                : 'Comprenez comment l’inclinaison axiale de 23,44°, l’excentricité orbitale (équation du temps) et la latitude déplacent les cinq prières quotidiennes au fil de l’année.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
            <div className="flex items-center gap-1.5 text-emerald-400">
              <Compass className="h-3.5 w-3.5" />
              <span>
                Qibla {dailyPrayer.qiblaBearingDeg.toFixed(1)}°{' '}
                {azimuthToCompass(dailyPrayer.qiblaBearingDeg, lang)}
              </span>
            </div>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-slate-300">
              {Math.round(dailyPrayer.qiblaDistanceKm).toLocaleString(isEn ? 'en-US' : 'fr-FR')}{' '}
              {isEn ? 'km to Kaaba' : 'km vers la Kaaba'}
            </span>
            {onOpenLogicGuide && (
              <button
                type="button"
                onClick={onOpenLogicGuide}
                className="inline-flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-sans text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20 whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {isEn ? 'Prayer Logic Guide' : 'Logique des prières'}
              </button>
            )}
          </div>
        </div>

        {/* Calculation Method, Asr School, High-Lat Rule */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-3 md:grid-cols-3">
          <div>
            <label htmlFor="prayer-method" className="block text-[11px] text-slate-400">
              {isEn ? 'Twilight Convention (Fajr / Isha)' : 'Convention crépusculaire (Fajr / Icha)'}
            </label>
            <select
              id="prayer-method"
              value={methodId}
              onChange={(e) => onMethodChange(e.target.value as PrayerMethodId)}
              className="mt-1 w-full border border-slate-800 bg-[#07090E] px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
            >
              {Object.values(prayerMethods).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.shortName} — {m.region}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-[11px] text-slate-400">
              {isEn ? 'Asr Shadow Rule (Madhhab)' : 'Règle d’ombre pour l’Asr (Madhhab)'}
            </span>
            <div className="mt-1 grid grid-cols-2 border border-slate-800 bg-[#07090E] p-0.5">
              <button
                type="button"
                onClick={() => onAsrMethodChange('STANDARD')}
                className={`py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  asrMethod === 'STANDARD'
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isEn ? 'Standard (1× Shadow)' : 'Standard (Ombre 1×)'}
              </button>
              <button
                type="button"
                onClick={() => onAsrMethodChange('HANAFI')}
                className={`py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  asrMethod === 'HANAFI'
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isEn ? 'Hanafi (2× Shadow)' : 'Hanafi (Ombre 2×)'}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="high-lat-rule" className="block text-[11px] text-slate-400">
              {isEn ? 'Summer High-Latitude Rule (>48°)' : 'Règle hautes latitudes en été (>48°)'}
            </label>
            <select
              id="high-lat-rule"
              value={highLatRule}
              onChange={(e) => onHighLatRuleChange(e.target.value as HighLatitudeRule)}
              className="mt-1 w-full border border-slate-800 bg-[#07090E] px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
            >
              <option value="ANGLE_BASED">
                {isEn ? 'Angle-Based (Angle / 60)' : 'Méthode angulaire (Angle / 60)'}
              </option>
              <option value="ONE_SEVENTH">
                {isEn ? 'One-Seventh of Night' : 'Un septième de la nuit'}
              </option>
              <option value="MIDDLE_OF_NIGHT">
                {isEn ? 'Middle of the Night' : 'Milieu de la nuit'}
              </option>
            </select>
          </div>
        </div>

        {/* Latitude Shifting Comparison Strip */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
          <span className="text-[11px] text-slate-400 mr-1">
            {isEn ? 'Compare by latitude:' : 'Comparer par latitude :'}
          </span>
          {latitudeExamples.map((city) => {
            const active = Math.abs(location.lat - city.lat) < 0.15 && Math.abs(location.lng - city.lng) < 0.15;
            return (
              <button
                key={city.name}
                type="button"
                onClick={() => onSelectLocation(city)}
                className={`border px-2.5 py-1 text-xs transition-colors whitespace-nowrap ${
                  active
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-[#07090E] text-slate-300 hover:border-slate-600 hover:text-white'
                }`}
              >
                {city.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* Today's 6 Solar-Prayer Schedule Cards with Exact Angle & Tomorrow Delta */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {PRAYER_ORDER.map((key) => {
          const ev = dailyPrayer.prayers[key];
          const isNext = nextPrayerInfo.event.id === key;
          const color = PRAYER_COLORS[key];
          return (
            <button
              key={key}
              type="button"
              disabled={ev.minutesLocal === null}
              onClick={() => {
                if (ev.minutesLocal !== null) onJumpToTime(ev.minutesLocal);
              }}
              className={`flex flex-col justify-between border p-3.5 text-left transition-colors ${
                isNext
                  ? 'border-amber-500/60 bg-amber-500/[0.06]'
                  : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">{ev.label}</span>
                <span className="font-sans text-xs text-slate-500" dir="rtl">
                  {ev.arabic}
                </span>
              </div>

              <div className="mt-2.5 font-mono text-2xl font-bold tabular-nums" style={{ color }}>
                {formatMinutesAsClock(ev.minutesLocal)}
              </div>

              <div className="mt-2 space-y-1 border-t border-slate-800/80 pt-2">
                <div className="font-mono text-[11px] tabular-nums text-slate-300">
                  {isEn ? 'Tomorrow:' : 'Lendemain :'} {formatDeltaSeconds(ev.deltaTomorrowSeconds, lang)}
                </div>
                <div className="text-[11px] leading-snug text-slate-400">
                  {ev.highLatAdjusted
                    ? isEn
                      ? 'Night fraction (high latitude)'
                      : 'Fraction nocturne (haute latitude)'
                    : ev.astronomicalBasis}
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Next Prayer Countdown & Daylight / Night Split Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800 bg-[#0B0F17] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-400">
            {isEn ? 'Next event:' : 'Prochain événement :'}
          </span>
          <span className="font-semibold text-amber-300">{nextPrayerInfo.event.label}</span>
          {nextPrayerInfo.minutesUntil !== null && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-200">
                {isEn ? 'in' : 'dans'} {formatDurationMinutes(nextPrayerInfo.minutesUntil)}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-400">
          <span>
            {isEn ? 'Day' : 'Jour'} {formatDurationMinutes(dailyPrayer.daylightDurationMinutes)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isEn ? 'Night' : 'Nuit'} {formatDurationMinutes(dailyPrayer.nightDurationMinutes)}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isEn ? 'Declination' : 'Déclinaison'} {dailyPrayer.declinationDeg >= 0 ? '+' : ''}
            {dailyPrayer.declinationDeg.toFixed(2)}°
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isEn ? 'EoT' : 'ÉdT'} {dailyPrayer.equationOfTimeMin >= 0 ? '+' : ''}
            {dailyPrayer.equationOfTimeMin.toFixed(1)}m
          </span>
        </div>
      </div>

      {/* 365-Day Annual Prayer Shifting Chart */}
      <section className="border border-slate-800 bg-[#0B0F17] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? `365-Day Annual Prayer Shifting Curve (${location.name})`
                : `Courbe annuelle de dérive des prières sur 365 jours (${location.name})`}
            </h3>
            <p className="text-xs text-slate-400">
              {isEn
                ? 'Pure astronomical time (fixed standard offset — no DST jumps) · Click any day on the curve to jump to that date.'
                : 'Heure astronomique pure (décalage standard fixe — sans changement d’heure) · Cliquez sur un jour de la courbe pour déplacer la date.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            {PRAYER_ORDER.map((key) => (
              <span key={key} className="inline-flex items-center gap-1.5 text-slate-300">
                <span
                  className="inline-block h-2 w-2"
                  style={{ backgroundColor: PRAYER_COLORS[key] }}
                />
                {dailyPrayer.prayers[key].label.split(' ')[0]}
              </span>
            ))}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full min-w-[560px] cursor-crosshair select-none"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * W;
              const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
              const idx = Math.round(frac * (annualPoints.length - 1));
              setHoveredDayIdx(idx);
            }}
            onMouseLeave={() => setHoveredDayIdx(null)}
            onClick={() => {
              if (hoveredAnnualPt) {
                onJumpToTime(localMinutes, hoveredAnnualPt.dateIso);
              }
            }}
          >
            {/* Horizontal hour gridlines (00:00 to 24:00 every 4 hours) */}
            {[0, 240, 480, 720, 960, 1200, 1440].map((m) => (
              <g key={m}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={yOfMin(m)}
                  y2={yOfMin(m)}
                  stroke={m === 720 ? 'rgba(245, 158, 11, 0.25)' : 'rgba(51, 65, 85, 0.4)'}
                  strokeWidth={1}
                />
                <text
                  x={padL - 7}
                  y={yOfMin(m) + 3.5}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {m === 1440 ? '24:00' : formatMinutesAsClock(m)}
                </text>
              </g>
            ))}

            {/* Month vertical markers */}
            {MONTH_DOY.map((doy, i) => (
              <g key={MONTHS[i]}>
                <line
                  x1={xOfDoy(doy)}
                  x2={xOfDoy(doy)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="rgba(51, 65, 85, 0.28)"
                  strokeWidth={1}
                />
                <text
                  x={xOfDoy(doy + 14)}
                  y={H - 10}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {MONTHS[i]}
                </text>
              </g>
            ))}

            {/* Solstice vertical reference lines */}
            {[
              { doy: 172, label: isEn ? 'Jun 21' : '21 juin' },
              { doy: 355, label: isEn ? 'Dec 21' : '21 déc' },
            ].map((s) => (
              <g key={s.label}>
                <line
                  x1={xOfDoy(s.doy)}
                  x2={xOfDoy(s.doy)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="rgba(251, 191, 36, 0.25)"
                  strokeDasharray="3 4"
                />
                <text
                  x={xOfDoy(s.doy)}
                  y={padT - 5}
                  textAnchor="middle"
                  fill="#FBBF24"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {s.label}
                </text>
              </g>
            ))}

            {/* 6 Prayer Shifting Curves */}
            {PRAYER_ORDER.map((key) => (
              <path
                key={key}
                d={buildAnnualPath(key)}
                fill="none"
                stroke={PRAYER_COLORS[key]}
                strokeWidth={key === 'dhuhr' ? 2.2 : 1.9}
              />
            ))}

            {/* Selected Observation Date Marker */}
            <line
              x1={xOfDoy(dailyPrayer.dayOfYear)}
              x2={xOfDoy(dailyPrayer.dayOfYear)}
              y1={padT}
              y2={padT + plotH}
              stroke="#F8FAFC"
              strokeWidth={1.2}
              strokeOpacity={0.75}
            />

            {/* Hover Probe Line */}
            {hoveredAnnualPt && (
              <line
                x1={xOfDoy(hoveredAnnualPt.dayOfYear)}
                x2={xOfDoy(hoveredAnnualPt.dayOfYear)}
                y1={padT}
                y2={padT + plotH}
                stroke="#22D3EE"
                strokeDasharray="2 2"
                strokeWidth={1.2}
              />
            )}
          </svg>
        </div>

        {/* Interactive Hover Readout Strip */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-2.5 font-mono text-xs tabular-nums">
          <span className="text-slate-400">
            {hoveredAnnualPt
              ? isEn
                ? `Preview ${hoveredAnnualPt.dateIso}`
                : `Aperçu du ${hoveredAnnualPt.dateIso}`
              : isEn
              ? `Selected date: ${dateIso}`
              : `Date sélectionnée : ${dateIso}`}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            {PRAYER_ORDER.map((key) => {
              const val = hoveredAnnualPt
                ? hoveredAnnualPt[key]
                : dailyPrayer.prayers[key].minutesLocal;
              return (
                <span key={key} style={{ color: PRAYER_COLORS[key] }}>
                  {dailyPrayer.prayers[key].label.split(' ')[0]} {formatMinutesAsClock(val)}
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Two-Column Astronomical Mechanics Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Cause 1 & 2: Axial Tilt (Declination) vs Equation of Time */}
        <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? 'Why Prayer Times Shift: Axial Tilt vs Equation of Time'
                : 'Pourquoi les horaires dérivent : Inclinaison vs Équation du temps'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Two distinct orbital mechanics combine to produce the daily prayer-time shift.'
                : 'Deux phénomènes orbitaux distincts se combinent pour produire le décalage quotidien.'}
            </p>
          </div>

          <svg viewBox={`0 0 ${MW} ${MH}`} className="w-full">
            {/* Zero line */}
            <line
              x1={mPadL}
              x2={mPadL + mPlotW}
              y1={yOfDecl(0)}
              y2={yOfDecl(0)}
              stroke="#334155"
              strokeDasharray="3 3"
            />

            {/* Left axis labels (Declination) */}
            {[-23.4, 0, 23.4].map((deg) => (
              <text
                key={deg}
                x={mPadL - 5}
                y={yOfDecl(deg) + 3}
                textAnchor="end"
                fill="#F59E0B"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {deg > 0 ? `+${deg}°` : `${deg}°`}
              </text>
            ))}

            {/* Right axis labels (Equation of Time) */}
            {[-15, 0, 15].map((m) => (
              <text
                key={m}
                x={mPadL + mPlotW + 5}
                y={yOfEot(m) + 3}
                textAnchor="start"
                fill="#22D3EE"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {m > 0 ? `+${m}m` : `${m}m`}
              </text>
            ))}

            {/* Declination Wave (Amber) */}
            <path d={declPath} fill="none" stroke="#F59E0B" strokeWidth="2" />
            {/* Equation of Time Double-Wave (Cyan) */}
            <path d={eotPath} fill="none" stroke="#06B6D4" strokeWidth="1.8" strokeDasharray="4 2" />

            {/* Current day vertical cursor */}
            <line
              x1={mxOfDoy(dailyPrayer.dayOfYear)}
              x2={mxOfDoy(dailyPrayer.dayOfYear)}
              y1={mPadT}
              y2={mPadT + mPlotH}
              stroke="#F8FAFC"
              strokeOpacity="0.65"
            />
            <circle
              cx={mxOfDoy(dailyPrayer.dayOfYear)}
              cy={yOfDecl(dailyPrayer.declinationDeg)}
              r={3.5}
              fill="#F59E0B"
            />
            <circle
              cx={mxOfDoy(dailyPrayer.dayOfYear)}
              cy={yOfEot(dailyPrayer.equationOfTimeMin)}
              r={3.5}
              fill="#22D3EE"
            />

            {/* Quarter labels */}
            {[
              { doy: 1, label: 'Jan' },
              { doy: 91, label: isEn ? 'Apr' : 'Avr' },
              { doy: 182, label: isEn ? 'Jul' : 'Juil' },
              { doy: 274, label: 'Oct' },
              { doy: 365, label: isEn ? 'Dec' : 'Déc' },
            ].map((q) => (
              <text
                key={q.label}
                x={mxOfDoy(q.doy)}
                y={MH - 6}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {q.label}
              </text>
            ))}
          </svg>

          <div className="space-y-2.5 border-t border-slate-800/80 pt-3 text-xs leading-relaxed text-slate-300">
            <p>
              <span className="font-semibold text-amber-300">
                {isEn
                  ? '1. Axial Tilt (Declination ±23.44°, solid line):'
                  : '1. Inclinaison axiale (Déclinaison ±23,44°, trait plein) :'}
              </span>{' '}
              {isEn
                ? `Drives daylight length and stretches or compresses the span between Fajr, Sunrise, Asr, Maghrib, and Isha. The further from the equator (${Math.abs(location.lat).toFixed(1)}° here), the larger the seasonal swing.`
                : `Détermine la durée du jour et étire ou resserre l’écart entre Fajr, Chourouk, Asr, Maghrib et Icha. Plus on s’éloigne de l’équateur (${Math.abs(location.lat).toFixed(1)}° ici), plus l’amplitude saisonnière s’accentue.`}
            </p>
            <p>
              <span className="font-semibold text-cyan-300">
                {isEn
                  ? '2. Equation of Time (dashed line):'
                  : '2. Équation du temps (trait pointillé) :'}
              </span>{' '}
              {isEn
                ? 'Earth’s elliptical, tilted orbit shifts true solar noon (Dhuhr) by ~31 minutes over the year (−14.2 min in February to +16.4 min in November). That is why the earliest sunset occurs in early December and the latest sunrise in early January — not on the solstice!'
                : 'L’orbite elliptique et inclinée de la Terre fait dériver le midi solaire vrai (Dhuhr) d’environ 31 minutes sur l’année (−14,2 min en février à +16,4 min en novembre). C’est pourquoi le coucher le plus tôt survient début décembre et le lever le plus tardif début janvier — et non au solstice !'}
            </p>
          </div>
        </section>

        {/* Live Geometric Shadow Diagram for Dhuhr & Asr + Annual Swing Table */}
        <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? 'Dhuhr & Asr Shadow Geometry (1 m Vertical Gnomon)'
                : 'Géométrie d’ombre de Dhuhr & Asr (Gnomon vertical de 1 m)'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Asr begins when an object’s shadow equals its noon shadow plus 1× (Standard) or 2× (Hanafi) its own height.'
                : 'L’Asr commence lorsque l’ombre d’un objet atteint son ombre de midi plus 1× (Standard) ou 2× (Hanafi) sa hauteur.'}
            </p>
          </div>

          <svg viewBox="0 0 360 112" className="w-full border border-slate-800/80 bg-[#07090E]">
            {/* Ground baseline */}
            <line x1="20" y1="88" x2="340" y2="88" stroke="#334155" strokeWidth="1.5" />

            {/* Vertical 1m Gnomon pole */}
            <line x1="56" y1={88 - gnomonHeightPx} x2="56" y2="88" stroke="#F8FAFC" strokeWidth="3" />
            <text x="48" y="64" textAnchor="end" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
              1 m
            </text>

            {/* Solar Noon minimum shadow */}
            <line x1="56" y1="88" x2={56 + noonShadowPx} y2="88" stroke="#F59E0B" strokeWidth="4" />
            <circle cx={56 + noonShadowPx} cy="88" r="3.5" fill="#F59E0B" />
            <text
              x={56 + noonShadowPx}
              y="104"
              textAnchor="middle"
              fill="#F59E0B"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {isEn ? 'Noon' : 'Midi'} {dailyPrayer.noonShadowRatio.toFixed(2)}m
            </text>

            {/* Asr Standard (1x + noon) */}
            <line
              x1={56 + noonShadowPx}
              y1="82"
              x2={56 + asrStdShadowPx}
              y2="82"
              stroke="#FB923C"
              strokeWidth="2.5"
              strokeDasharray="4 2"
            />
            <circle cx={56 + asrStdShadowPx} cy="82" r="3" fill="#FB923C" />
            <text
              x={Math.min(315, 56 + asrStdShadowPx)}
              y="72"
              textAnchor="middle"
              fill="#FB923C"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              Asr 1× ({(1 + dailyPrayer.noonShadowRatio).toFixed(2)}m)
            </text>

            {/* Asr Hanafi (2x + noon) */}
            <line
              x1={56 + asrStdShadowPx}
              y1="76"
              x2={56 + asrHanafiShadowPx}
              y2="76"
              stroke="#A78BFA"
              strokeWidth="2"
              strokeDasharray="3 3"
            />
            <circle cx={56 + asrHanafiShadowPx} cy="76" r="3" fill="#A78BFA" />
            <text
              x={Math.min(312, 56 + asrHanafiShadowPx)}
              y="56"
              textAnchor="middle"
              fill="#A78BFA"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              Hanafi 2× ({(2 + dailyPrayer.noonShadowRatio).toFixed(2)}m)
            </text>

            {/* Current live shadow ray */}
            {liveShadowPx !== null && (
              <g>
                <line
                  x1="56"
                  y1={88 - gnomonHeightPx}
                  x2={56 + liveShadowPx}
                  y2="88"
                  stroke="#22D3EE"
                  strokeWidth="1.2"
                  strokeDasharray="2 2"
                />
                <circle cx={56 + liveShadowPx} cy="88" r="4" fill="#22D3EE" />
                <text
                  x="340"
                  y="20"
                  textAnchor="end"
                  fill="#22D3EE"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {isEn ? 'Live shadow:' : 'Ombre en direct :'} {solarPosition.shadowRatio?.toFixed(2)}m
                </text>
              </g>
            )}
          </svg>

          {/* Annual Swing Magnitude Table */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Info className="h-3.5 w-3.5 text-slate-400" />
              {isEn
                ? `Annual Swing (Earliest vs Latest) at ${location.lat.toFixed(1)}° Latitude`
                : `Amplitude annuelle (plus tôt vs plus tard) à ${location.lat.toFixed(1)}° de latitude`}
            </div>
            <div className="overflow-x-auto border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-[#07090E] text-[11px] text-slate-400">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">{isEn ? 'Prayer' : 'Prière'}</th>
                    <th className="px-2.5 py-1.5 font-medium">{isEn ? 'Earliest' : 'Plus tôt'}</th>
                    <th className="px-2.5 py-1.5 font-medium">{isEn ? 'Latest' : 'Plus tard'}</th>
                    <th className="px-2.5 py-1.5 font-medium text-right">
                      {isEn ? 'Annual Swing' : 'Amplitude annuelle'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums text-slate-200">
                  {annualSwings.map((sw) => (
                    <tr key={sw.prayer}>
                      <td className="px-2.5 py-1.5 font-sans font-medium" style={{ color: PRAYER_COLORS[sw.prayer] }}>
                        {sw.label}
                      </td>
                      <td className="px-2.5 py-1.5">
                        {formatMinutesAsClock(sw.earliestMinutes)}{' '}
                        <span className="text-[10px] text-slate-500">{sw.earliestDate.slice(5)}</span>
                      </td>
                      <td className="px-2.5 py-1.5">
                        {formatMinutesAsClock(sw.latestMinutes)}{' '}
                        <span className="text-[10px] text-slate-500">{sw.latestDate.slice(5)}</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-amber-300">
                        {formatDurationMinutes(sw.totalSwingMinutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
