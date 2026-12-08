import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  Compass,
  Globe,
  Info,
  Scale,
  Sun,
} from 'lucide-react';
import type {
  AsrJuristicMethod,
  DailyPrayerSchedule,
  GeoLocation,
  HighLatitudeRule,
  Language,
  PrayerMethodId,
  PrayerName,
  SolarPosition,
} from '../types/helioscope';
import {
  computeDailyPrayerSchedule,
  getPrayerMethods,
  KAABA_LAT,
  KAABA_LNG,
} from '../utils/prayerMath';
import { azimuthToCompass, formatDurationMinutes, formatMinutesAsClock } from '../utils/solarMath';

interface PrayerLogicGuideProps {
  lang: Language;
  location: GeoLocation;
  dateIso: string;
  offsetSeconds: number;
  dailyPrayer: DailyPrayerSchedule;
  solarPosition: SolarPosition;
  methodId: PrayerMethodId;
  asrMethod: AsrJuristicMethod;
  highLatRule: HighLatitudeRule;
  onMethodChange: (id: PrayerMethodId) => void;
  onJumpToTime: (minutes: number) => void;
  onOpenPrayerShift: () => void;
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

const METHOD_ORDER: PrayerMethodId[] = [
  'UOIF',
  'MWL',
  'ISNA',
  'EGYPT',
  'UMM_AL_QURA',
  'KARACHI',
  'SINGAPORE',
];

interface StageDetail {
  id: PrayerName;
  title: string;
  arabic: string;
  angleBadge: string;
  phenomenon: string;
  explanation: string;
  keyDistinction: string;
}

export const PrayerLogicGuide: React.FC<PrayerLogicGuideProps> = ({
  lang,
  location,
  dateIso,
  offsetSeconds,
  dailyPrayer,
  solarPosition,
  methodId,
  asrMethod,
  highLatRule,
  onMethodChange,
  onJumpToTime,
  onOpenPrayerShift,
}) => {
  const isEn = lang === 'en';
  const [selectedStage, setSelectedStage] = useState<PrayerName>('fajr');

  const methodsMap = useMemo(() => getPrayerMethods(lang), [lang]);
  const activeMethod = methodsMap[methodId];

  // Live side-by-side calculation for all 7 global conventions at the user's selected site & date
  const conventionComparison = useMemo(() => {
    return METHOD_ORDER.map((id) => {
      const sched = computeDailyPrayerSchedule(
        dateIso,
        offsetSeconds,
        location.lat,
        location.lng,
        id,
        asrMethod,
        highLatRule,
        lang
      );
      return {
        config: methodsMap[id],
        fajrMin: sched.prayers.fajr.minutesLocal,
        fajrHighLat: sched.prayers.fajr.highLatAdjusted,
        ishaMin: sched.prayers.isha.minutesLocal,
        ishaHighLat: sched.prayers.isha.highLatAdjusted,
      };
    });
  }, [dateIso, offsetSeconds, location.lat, location.lng, asrMethod, highLatRule, lang, methodsMap]);

  // High-latitude persistent twilight check at 18° depression
  const maxNoonAltDeg = Math.max(
    5,
    Math.min(90, 90 - Math.abs(location.lat - dailyPrayer.declinationDeg))
  );
  const midnightMinAltDeg = -(90 - Math.abs(location.lat + dailyPrayer.declinationDeg));
  const reaches18DegTonight = midnightMinAltDeg <= -18;
  const reachesActiveFajrAngle = midnightMinAltDeg <= -activeMethod.fajrAngle;

  const stages: Record<PrayerName, StageDetail> = useMemo(() => {
    const fajrAng = activeMethod.fajrAngle;
    const ishaRuleLabel = activeMethod.ishaFixedMinutesAfterMaghrib
      ? isEn
        ? `Maghrib +${activeMethod.ishaFixedMinutesAfterMaghrib} min`
        : `Maghrib +${activeMethod.ishaFixedMinutesAfterMaghrib} min`
      : `-${activeMethod.ishaAngle}°`;

    return {
      fajr: {
        id: 'fajr',
        title: isEn ? 'Fajr — True Dawn' : 'Fajr — L’aube vraie',
        arabic: 'الفجر الصادق',
        angleBadge: `h = -${fajrAng}°`,
        phenomenon: isEn
          ? 'Horizontal spread of first scattered twilight along the eastern horizon'
          : 'Diffusion horizontale de la première lueur blanche le long de l’horizon est',
        explanation: isEn
          ? `Fajr starts when upper-atmosphere scattering illuminates the eastern horizon horizontally (Fajr al-Sadiq). Astronomically, this corresponds to the geometric center of the Sun reaching ${fajrAng}° below the horizon under the ${activeMethod.shortName} convention.`
          : `Le Fajr débute lorsque la diffusion atmosphérique éclaire horizontalement l’horizon est (Fajr al-Sadiq). Astronomiquement, cela correspond au centre du Soleil atteignant ${fajrAng}° sous l’horizon selon la convention ${activeMethod.shortName}.`,
        keyDistinction: isEn
          ? 'Distinct from False Dawn (Fajr al-Kadhib), a faint vertical cone of zodiacal light caused by interplanetary dust that fades before true dawn.'
          : 'Distinct de la fausse aube (Fajr al-Kadhib), cône vertical de lumière zodiacale dû aux poussières interplanétaires qui s’efface avant l’aube vraie.',
      },
      sunrise: {
        id: 'sunrise',
        title: isEn ? 'Sunrise (Shuruq) — End of Fajr' : 'Chourouk (Lever) — Fin du Fajr',
        arabic: 'الشروق',
        angleBadge: 'h = -0.833°',
        phenomenon: isEn
          ? 'Upper solar limb appears above the mathematical horizon'
          : 'Apparition du bord supérieur du disque solaire sur l’horizon',
        explanation: isEn
          ? 'Not a prayer itself, Sunrise marks the strict end of the Fajr window. Why -0.833° instead of 0°? Two physical effects combine: the solar disk semi-diameter (0.267° / 16′) and atmospheric light bending near the horizon (0.567° / 34′).'
          : 'Bien que ce ne soit pas une prière, le Chourouk marque la fin exacte du temps du Fajr. Pourquoi -0,833° au lieu de 0° ? Deux effets physiques s’additionnent : le rayon apparent du disque solaire (0,267° / 16′) et la réfraction atmosphérique à l’horizon (0,567° / 34′).',
        keyDistinction: isEn
          ? 'Observer elevation above sea level adds a geometric horizon dip (~0.0347° × √elevation_m), making sunrise slightly earlier on mountains.'
          : 'L’altitude de l’observateur ajoute une dépression géométrique de l’horizon (~0,0347° × √altitude_m), avançant légèrement le lever en montagne.',
      },
      dhuhr: {
        id: 'dhuhr',
        title: isEn ? 'Dhuhr — Meridian Transit' : 'Dhuhr — Passage au méridien',
        arabic: 'الظهر / الزوال',
        angleBadge: isEn ? `Az ${dailyPrayer.solarNoonMinutes ? (location.lat >= dailyPrayer.declinationDeg ? '180° S' : '0° N') : '—'}` : `Az ${location.lat >= dailyPrayer.declinationDeg ? '180° S' : '0° N'}`,
        phenomenon: isEn
          ? 'Sun passes its highest culmination (Zawal) and shadows begin lengthening'
          : 'Le Soleil franchit sa culmination (Zawal) et les ombres recommencent à s’allonger',
        explanation: isEn
          ? 'Dhuhr begins immediately after true solar noon (Zawal), when the Sun crosses the local meridian and tilts westward. A 1-minute safety margin is applied so the Sun has definitively left the zenith meridian.'
          : 'Le Dhuhr commence immédiatement après le midi solaire vrai (Zawal), lorsque le Soleil franchit le méridien local et décline vers l’ouest. Une marge de sécurité d’une minute garantit que le disque a quitté le méridien.',
        keyDistinction: isEn
          ? 'Why is Dhuhr rarely at 12:00? Because civil time zones span ~15° of longitude, Daylight Saving adds +60 min, and Earth’s elliptical orbit shifts solar noon by ±16 min (Equation of Time).'
          : 'Pourquoi Dhuhr tombe-t-il rarement à 12h00 ? Par l’écart de longitude dans le fuseau horaire, l’heure d’été (+60 min) et l’équation du temps (±16 min) due à l’orbite elliptique.',
      },
      asr: {
        id: 'asr',
        title: isEn ? 'Asr — Shadow Length Ratio' : 'Asr — Rapport de longueur d’ombre',
        arabic: 'العصر',
        angleBadge: `h = +${dailyPrayer.asrAltitudeDeg.toFixed(1)}°`,
        phenomenon: isEn
          ? `Afternoon shadow equals ${asrMethod === 'HANAFI' ? '2×' : '1×'} object height plus minimum noon shadow`
          : `L’ombre d’un objet atteint ${asrMethod === 'HANAFI' ? '2×' : '1×'} sa hauteur plus son ombre minimale de midi`,
        explanation: isEn
          ? `Unlike twilight prayers defined by a fixed angle below the horizon, Asr is defined geometrically by the shadow of a vertical gnomon: L = k + tan(|φ − δ|), where k = 1 (Shafi’i, Maliki, Hanbali) or k = 2 (Hanafi). Today at this location, Asr occurs when the Sun descends to +${dailyPrayer.asrAltitudeDeg.toFixed(1)}°.`
          : `Contrairement aux prières crépusculaires définies par un angle fixe sous l’horizon, l’Asr repose sur la géométrie de l’ombre d’un gnomon vertical : L = k + tan(|φ − δ|), avec k = 1 (Malikite, Chafiite, Hanbalite) ou k = 2 (Hanafite). Aujourd’hui sur ce site, l’Asr débute lorsque le Soleil redescend à +${dailyPrayer.asrAltitudeDeg.toFixed(1)}°.`,
        keyDistinction: isEn
          ? 'Because the noon shadow tan(|φ − δ|) grows in winter and shrinks in summer, the Asr trigger altitude changes every single day of the year.'
          : 'Comme l’ombre de midi tan(|φ − δ|) s’allonge en hiver et raccourcit en été, la hauteur solaire déclenchant l’Asr varie chaque jour de l’année.',
      },
      maghrib: {
        id: 'maghrib',
        title: isEn ? 'Maghrib — Astronomical Sunset' : 'Maghrib — Coucher astronomique',
        arabic: 'المغرب',
        angleBadge: 'h = -0.833°',
        phenomenon: isEn
          ? 'Upper limb of the solar disk disappears completely below the western horizon'
          : 'Disparition complète du bord supérieur du Soleil sous l’horizon ouest',
        explanation: isEn
          ? 'Maghrib starts at the exact instant the entire solar disk vanishes beneath the horizon. Just like Sunrise, atmospheric refraction bends sunlight around Earth’s curvature by ~34′, so the geometric center of the Sun is already at -0.833° when the last rim disappears.'
          : 'Le Maghrib commence à l’instant exact où le disque solaire disparaît entièrement sous l’horizon ouest. Comme au lever, la réfraction atmosphérique courbe la lumière de ~34′, si bien que le centre géométrique du Soleil est déjà à -0,833°.',
        keyDistinction: isEn
          ? 'Near the winter solstice, the earliest Maghrib actually occurs in early December (not Dec 21) because the Equation of Time shifts solar noon later faster than daylight shortens.'
          : 'À l’approche du solstice d’hiver, le Maghrib le plus précoce a lieu début décembre (et non le 21) car l’équation du temps retarde le midi solaire plus vite que le jour ne raccourcit.',
      },
      isha: {
        id: 'isha',
        title: isEn ? 'Isha — End of Evening Twilight' : 'Icha — Disparition du crépuscule',
        arabic: 'العشاء / الشفق',
        angleBadge: ishaRuleLabel,
        phenomenon: isEn
          ? 'Disappearance of western twilight glow (Shafaq) into full astronomical darkness'
          : 'Disparition de la lueur crépusculaire à l’ouest (Shafaq) et entrée dans la nuit',
        explanation: isEn
          ? activeMethod.ishaFixedMinutesAfterMaghrib
            ? `Under the active ${activeMethod.shortName} convention, Isha is fixed at +${activeMethod.ishaFixedMinutesAfterMaghrib} minutes after Maghrib (120 min during Ramadan in some calendars) rather than a depression angle.`
            : `Isha starts once the residual evening twilight glow (Shafaq al-Ahmar — red glow, or Shafaq al-Abyad — white glow) fades from the western sky. Under ${activeMethod.shortName}, this threshold is modeled at ${activeMethod.ishaAngle}° below the horizon.`
          : activeMethod.ishaFixedMinutesAfterMaghrib
          ? `Selon la convention active ${activeMethod.shortName}, l’Icha est fixé à +${activeMethod.ishaFixedMinutesAfterMaghrib} minutes après le Maghrib plutôt que par un angle de dépression solaire.`
          : `L’Icha débute lorsque la lueur crépusculaire résiduelle à l’ouest (Shafaq al-Ahmar — rougeur, ou Shafaq al-Abyad — blancheur) disparaît. Sous la convention ${activeMethod.shortName}, ce seuil correspond à ${activeMethod.ishaAngle}° sous l’horizon.`,
        keyDistinction: isEn
          ? 'Different institutions choose between -12° and -18° depending on whether they model the red twilight disappearance, white twilight disappearance, or high-latitude practicality.'
          : 'Les organismes choisissent entre -12° et -18° selon qu’ils modélisent la fin de la rougeur (Shafaq al-Ahmar), la nuit astronomique complète ou la faisabilité aux hautes latitudes.',
      },
    };
  }, [activeMethod, asrMethod, dailyPrayer.asrAltitudeDeg, dailyPrayer.declinationDeg, dailyPrayer.solarNoonMinutes, isEn, location.lat]);

  const activeDetail = stages[selectedStage];
  const activePrayerEvent = dailyPrayer.prayers[selectedStage];

  // Interactive Horizon Cross-Section SVG Geometry
  const W = 760;
  const H = 280;
  const horizonY = 178;
  const leftX = 64;
  const rightX = 696;
  const midX = (leftX + rightX) / 2;
  const pxPerDegAbove = (horizonY - 34) / 90;
  const pxPerDegBelow = (H - 26 - horizonY) / 24;

  const yOfAlt = (altDeg: number) =>
    altDeg >= 0 ? horizonY - altDeg * pxPerDegAbove : horizonY - altDeg * pxPerDegBelow;

  // Parametric dome arc from East (-22°) -> Noon (+maxNoonAltDeg) -> West (-22°)
  const arcX = (t: number) => leftX + t * (rightX - leftX);
  const arcAlt = (t: number) => {
    // Smooth cosine curve peaking at t = 0.5 with value maxNoonAltDeg, reaching -22° at t=0 and t=1
    const base = -22;
    const amp = maxNoonAltDeg - base;
    return base + amp * Math.sin(Math.PI * t);
  };

  const solveTForAlt = (targetAlt: number, morning: boolean): number => {
    const base = -22;
    const amp = Math.max(1, maxNoonAltDeg - base);
    const ratio = Math.max(0.02, Math.min(0.999, (targetAlt - base) / amp));
    const asinVal = Math.asin(ratio) / Math.PI;
    return morning ? asinVal : 1 - asinVal;
  };

  const fullArcPath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      pts.push(`${i === 0 ? 'M' : 'L'} ${arcX(t).toFixed(1)} ${yOfAlt(arcAlt(t)).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [maxNoonAltDeg]);

  const nodePositions: Record<PrayerName, { x: number; y: number; alt: number }> = useMemo(() => {
    const fajrAlt = -activeMethod.fajrAngle;
    const ishaAlt = activeMethod.ishaAngle ? -activeMethod.ishaAngle : -16;
    const nodes: Array<{ id: PrayerName; alt: number; morning: boolean; customT?: number }> = [
      { id: 'fajr', alt: fajrAlt, morning: true },
      { id: 'sunrise', alt: -0.833, morning: true },
      { id: 'dhuhr', alt: maxNoonAltDeg, morning: true, customT: 0.5 },
      { id: 'asr', alt: Math.min(maxNoonAltDeg - 4, dailyPrayer.asrAltitudeDeg), morning: false },
      { id: 'maghrib', alt: -0.833, morning: false },
      { id: 'isha', alt: ishaAlt, morning: false },
    ];
    const out = {} as Record<PrayerName, { x: number; y: number; alt: number }>;
    for (const n of nodes) {
      const t = n.customT ?? solveTForAlt(n.alt, n.morning);
      out[n.id] = { x: arcX(t), y: yOfAlt(n.alt), alt: n.alt };
    }
    return out;
  }, [activeMethod, dailyPrayer.asrAltitudeDeg, maxNoonAltDeg]);

  const activeNode = nodePositions[selectedStage];
  const activeFajrBaseline = dailyPrayer.prayers.fajr.minutesLocal;
  const activeIshaBaseline = dailyPrayer.prayers.isha.minutesLocal;

  const formatMinuteDiff = (val: number | null, ref: number | null): string => {
    if (val === null || ref === null) return '—';
    let diff = Math.round(val - ref);
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    if (diff === 0) return isEn ? 'Active' : 'Actif';
    return `${diff > 0 ? '+' : ''}${diff} min`;
  };

  // Live solar noon decomposition values
  const tzHours = offsetSeconds / 3600;
  const lngCorrectionMin = location.lng * 4;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
              <BookOpen className="h-3.5 w-3.5" />
              <span>
                {isEn
                  ? 'Astronomical & Jurisprudential Reference'
                  : 'Référentiel astronomique et juridique'}
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-slate-100">
              {isEn
                ? 'How Islamic Prayer Times Are Defined from Solar Geometry'
                : 'La logique derrière la définition des heures de prière'}
            </h2>
            <p className="text-xs leading-relaxed text-slate-400">
              {isEn
                ? `Islamic prayer times are not fixed clock schedules — each prayer is tied to an observable position of the Sun relative to the local horizon at ${location.name} (${location.lat.toFixed(2)}°, ${location.lng.toFixed(2)}°). Every angle, shadow ratio, and formula below is evaluated live for your selected location and date (${dateIso}).`
                : `Les heures de prière ne sont pas des horaires civils arbitraires : chaque prière correspond à une position géométrique observable du Soleil par rapport à l’horizon local de ${location.name} (${location.lat.toFixed(2)}°, ${location.lng.toFixed(2)}°). Tous les angles, ombres et formules ci-dessous sont calculés en direct pour votre position et la date du ${dateIso}.`}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenPrayerShift}
            className="inline-flex items-center gap-2 border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20 whitespace-nowrap shrink-0"
          >
            {isEn ? 'Open 365-Day Shift Curves' : 'Voir les courbes annuelles (365j)'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Interactive Solar Horizon & Depression Angle Cross-Section */}
      <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? 'Interactive Horizon Cross-Section & Depression Angles'
                : 'Coupe interactive de l’horizon et des angles de dépression solaire'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Click any milestone along the solar arc to inspect its exact angular trigger, atmospheric physics, and live time today.'
                : 'Cliquez sur n’importe quelle étape de l’arc solaire pour explorer son angle déclencheur, sa physique atmosphérique et son heure exacte aujourd’hui.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PRAYER_ORDER.map((id) => {
              const active = selectedStage === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedStage(id)}
                  className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-[#07090E] text-slate-400 hover:border-slate-600 hover:text-slate-100'
                  }`}
                >
                  {dailyPrayer.prayers[id].label.split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Interactive SVG Cross-Section */}
          <div className="xl:col-span-8 border border-slate-800/80 bg-[#07090E] p-3">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none">
              <defs>
                <linearGradient id="skyDayGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0C1B33" />
                  <stop offset="100%" stopColor="#162944" stopOpacity="0.6" />
                </linearGradient>
                <linearGradient id="twilightSubGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1E293B" stopOpacity="0.55" />
                  <stop offset="50%" stopColor="#0F172A" stopOpacity="0.8" />
                  <stop offset="100%" stopColor="#05070C" stopOpacity="0.95" />
                </linearGradient>
              </defs>

              {/* Above horizon sky */}
              <rect x={leftX - 24} y={12} width={rightX - leftX + 48} height={horizonY - 12} fill="url(#skyDayGrad)" />
              {/* Below horizon twilight bands */}
              <rect
                x={leftX - 24}
                y={horizonY}
                width={rightX - leftX + 48}
                height={H - horizonY - 18}
                fill="url(#twilightSubGrad)"
              />

              {/* Twilight Reference Horizontal Lines (-6°, -12°, -18°) */}
              {[
                { deg: -6, label: isEn ? 'Civil -6°' : 'Civil -6°', color: 'rgba(148,163,184,0.28)' },
                { deg: -12, label: isEn ? 'Nautical / UOIF -12°' : 'Nautique / UOIF -12°', color: 'rgba(56,189,248,0.3)' },
                { deg: -18, label: isEn ? 'Astronomical / MWL -18°' : 'Astronomique / MWL -18°', color: 'rgba(167,139,250,0.35)' },
              ].map((band) => (
                <g key={band.deg}>
                  <line
                    x1={leftX - 24}
                    x2={rightX + 24}
                    y1={yOfAlt(band.deg)}
                    y2={yOfAlt(band.deg)}
                    stroke={band.color}
                    strokeDasharray="4 4"
                    strokeWidth={1}
                  />
                  <text
                    x={rightX + 20}
                    y={yOfAlt(band.deg) - 3}
                    textAnchor="end"
                    fill="#94A3B8"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {band.label}
                  </text>
                </g>
              ))}

              {/* Zenith vertical meridian line */}
              <line
                x1={midX}
                x2={midX}
                y1={18}
                y2={horizonY}
                stroke="rgba(245, 158, 11, 0.25)"
                strokeDasharray="3 4"
              />
              <text
                x={midX}
                y={24}
                textAnchor="middle"
                fill="#F59E0B"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {isEn ? `LOCAL MERIDIAN (MAX +${maxNoonAltDeg.toFixed(1)}°)` : `MÉRIDIEN LOCAL (MAX +${maxNoonAltDeg.toFixed(1)}°)`}
              </text>

              {/* Horizon 0° Line */}
              <line
                x1={leftX - 24}
                x2={rightX + 24}
                y1={horizonY}
                y2={horizonY}
                stroke="#F59E0B"
                strokeWidth={1.6}
              />
              <text
                x={leftX - 18}
                y={horizonY - 6}
                fill="#FBBF24"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {isEn ? 'EAST · HORIZON 0°' : 'EST · HORIZON 0°'}
              </text>
              <text
                x={rightX + 18}
                y={horizonY - 6}
                textAnchor="end"
                fill="#FBBF24"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {isEn ? 'HORIZON 0° · WEST' : 'HORIZON 0° · OUEST'}
              </text>

              {/* Solar Trajectory Curve */}
              <path
                d={fullArcPath}
                fill="none"
                stroke="rgba(245, 158, 11, 0.72)"
                strokeWidth={2.2}
              />

              {/* Highlight Ray from Observer (center of horizon) to Selected Stage */}
              <line
                x1={midX}
                y1={horizonY}
                x2={activeNode.x}
                y2={activeNode.y}
                stroke={PRAYER_COLORS[selectedStage]}
                strokeWidth={1.6}
                strokeDasharray="4 3"
              />
              {/* Vertical Angle Drop to Horizon */}
              <line
                x1={activeNode.x}
                y1={horizonY}
                x2={activeNode.x}
                y2={activeNode.y}
                stroke={PRAYER_COLORS[selectedStage]}
                strokeWidth={1.2}
                strokeOpacity={0.65}
              />
              {/* Observer symbol at center of horizon */}
              <circle cx={midX} cy={horizonY} r={4} fill="#F8FAFC" />
              <text
                x={midX}
                y={horizonY + 14}
                textAnchor="middle"
                fill="#CBD5E1"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {isEn ? 'OBSERVER' : 'OBSERVATEUR'}
              </text>

              {/* Clickable 6 Prayer Nodes */}
              {PRAYER_ORDER.map((id) => {
                const pos = nodePositions[id];
                const ev = dailyPrayer.prayers[id];
                const color = PRAYER_COLORS[id];
                const isSelected = selectedStage === id;
                const labelY = pos.alt >= 0 ? pos.y - 14 : pos.y + 18;
                return (
                  <g
                    key={id}
                    className="cursor-pointer"
                    onClick={() => setSelectedStage(id)}
                  >
                    {isSelected && (
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={12}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.5}
                        strokeOpacity={0.85}
                      />
                    )}
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={isSelected ? 6.5 : 5}
                      fill={color}
                      stroke="#07090E"
                      strokeWidth={1.8}
                    />
                    <text
                      x={pos.x}
                      y={labelY}
                      textAnchor="middle"
                      fill={isSelected ? '#FFFFFF' : color}
                      fontSize={isSelected ? '11' : '10'}
                      fontWeight={isSelected ? '700' : '600'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {ev.label.split(' ')[0]} {formatMinutesAsClock(ev.minutesLocal)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Focused Stage Inspector Panel */}
          <div className="xl:col-span-4 flex flex-col justify-between border border-slate-800 bg-[#07090E] p-4 space-y-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <div
                    className="text-sm font-semibold"
                    style={{ color: PRAYER_COLORS[selectedStage] }}
                  >
                    {activeDetail.title}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-400">
                    {activeDetail.angleBadge}
                  </div>
                </div>
                <span className="font-sans text-sm text-slate-400" dir="rtl">
                  {activeDetail.arabic}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 border-b border-slate-800/80 pb-3 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-400">
                    {isEn ? 'Today’s time' : 'Heure aujourd’hui'}
                  </div>
                  <div
                    className="mt-0.5 text-xl font-bold"
                    style={{ color: PRAYER_COLORS[selectedStage] }}
                  >
                    {formatMinutesAsClock(activePrayerEvent.minutesLocal)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-400">
                    {isEn ? 'Solar azimuth' : 'Azimut solaire'}
                  </div>
                  <div className="mt-0.5 text-base font-semibold text-slate-200">
                    {activePrayerEvent.azimuth !== null
                      ? `${activePrayerEvent.azimuth.toFixed(1)}° ${azimuthToCompass(
                          activePrayerEvent.azimuth,
                          lang
                        )}`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs leading-relaxed">
                <p className="font-medium text-slate-200">{activeDetail.phenomenon}</p>
                <p className="text-slate-300">{activeDetail.explanation}</p>
                <p className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                  {activeDetail.keyDistinction}
                </p>
              </div>
            </div>

            {activePrayerEvent.minutesLocal !== null && (
              <button
                type="button"
                onClick={() => onJumpToTime(activePrayerEvent.minutesLocal!)}
                className="flex w-full items-center justify-center gap-2 border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <Clock className="h-3.5 w-3.5" />
                {isEn
                  ? `Set Chronometer to ${activePrayerEvent.label.split(' ')[0]} (${formatMinutesAsClock(
                      activePrayerEvent.minutesLocal
                    )})`
                  : `Régler le chronomètre sur ${activePrayerEvent.label.split(' ')[0]} (${formatMinutesAsClock(
                      activePrayerEvent.minutesLocal
                    )})`}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Complete 6-Stage Summary Grid */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PRAYER_ORDER.map((id, idx) => {
          const d = stages[id];
          const ev = dailyPrayer.prayers[id];
          const color = PRAYER_COLORS[id];
          return (
            <article
              key={id}
              onClick={() => setSelectedStage(id)}
              className={`cursor-pointer border p-4 transition-colors ${
                selectedStage === id
                  ? 'border-amber-500/50 bg-[#0D1320]'
                  : 'border-slate-800 bg-[#0B0F17] hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-slate-500">0{idx + 1}</span>
                <span className="font-mono text-xs tabular-nums" style={{ color }}>
                  {d.angleBadge} · {formatMinutesAsClock(ev.minutesLocal)}
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-100">{d.title}</h4>
                <span className="text-xs text-slate-500" dir="rtl">
                  {d.arabic}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{d.explanation}</p>
            </article>
          );
        })}
      </section>

      {/* Spherical Trigonometry Engine — Live Substituted Formulas */}
      <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? 'The 3 Core Astronomical Equations (Live for Your Location)'
                : 'Les 3 équations astronomiques fondamentales (calculées pour votre position)'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Every prayer time calculator solves spherical trigonometry using your latitude φ, longitude λ, solar declination δ, and the Equation of Time.'
                : 'Tout calculateur d’horaires résout la trigonométrie sphérique à partir de votre latitude φ, longitude λ, déclinaison solaire δ et équation du temps.'}
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-cyan-300">
            φ = {location.lat.toFixed(3)}° · λ = {location.lng.toFixed(3)}° · δ ={' '}
            {dailyPrayer.declinationDeg >= 0 ? '+' : ''}
            {dailyPrayer.declinationDeg.toFixed(2)}°
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Equation 1: Solar Noon / Dhuhr */}
          <div className="border border-slate-800 bg-[#07090E] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Sun className="h-3.5 w-3.5" />
              {isEn ? '1. Solar Noon (Dhuhr Anchor)' : '1. Midi solaire (socle du Dhuhr)'}
            </div>
            <div className="border border-slate-800/80 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100">
              T_midi = 12h + UTC − (λ / 15°) − (ÉdT / 60)
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              {isEn
                ? 'Solar noon is the symmetry axis of the day. Every 1° of longitude shifts solar noon by 4 minutes relative to the time zone meridian.'
                : 'Le midi solaire constitue l’axe de symétrie de la journée. Chaque degré de longitude décale le midi solaire de 4 minutes par rapport au méridien du fuseau.'}
            </p>
            <div className="border-t border-slate-800/80 pt-2 font-mono text-[11px] tabular-nums text-slate-300 space-y-1">
              <div>
                UTC {tzHours >= 0 ? `+${tzHours}` : tzHours}h · λ corr:{' '}
                {lngCorrectionMin >= 0 ? `-${lngCorrectionMin.toFixed(1)}` : `+${Math.abs(lngCorrectionMin).toFixed(1)}`} min
              </div>
              <div>
                {isEn ? 'EoT' : 'ÉdT'}: {dailyPrayer.equationOfTimeMin >= 0 ? '+' : ''}
                {dailyPrayer.equationOfTimeMin.toFixed(2)} min →{' '}
                <span className="text-amber-300">
                  {formatMinutesAsClock(dailyPrayer.solarNoonMinutes)}
                </span>
              </div>
            </div>
          </div>

          {/* Equation 2: Hour Angle for Fajr, Sunrise, Maghrib, Isha */}
          <div className="border border-slate-800 bg-[#07090E] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
              <Clock className="h-3.5 w-3.5" />
              {isEn ? '2. Solar Hour Angle (Fajr, Sunrise, Maghrib, Isha)' : '2. Angle horaire (Fajr, Lever, Maghrib, Icha)'}
            </div>
            <div className="border border-slate-800/80 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100">
              cos(H) = [sin(h) − sin(φ)sin(δ)] / [cos(φ)cos(δ)]
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              {isEn
                ? 'Solving for the hour angle H (in degrees) gives the time offset H / 15 hours before solar noon (morning) or after solar noon (evening) for any target solar altitude h.'
                : 'La résolution de l’angle horaire H (en degrés) fournit l’écart H / 15 heures avant le midi solaire (matin) ou après le midi solaire (soir) pour toute hauteur solaire cible h.'}
            </p>
            <div className="border-t border-slate-800/80 pt-2 font-mono text-[11px] tabular-nums text-slate-300 space-y-1">
              <div>
                {isEn ? 'Daylight half-arc' : 'Demi-arc diurne'} (h = -0.833°):{' '}
                <span className="text-sky-300">
                  {formatDurationMinutes(dailyPrayer.daylightDurationMinutes / 2)}
                </span>
              </div>
              <div>
                {isEn ? 'Live sun altitude now' : 'Hauteur solaire actuelle'}:{' '}
                {solarPosition.altitude >= 0 ? '+' : ''}
                {solarPosition.altitude.toFixed(2)}°
              </div>
            </div>
          </div>

          {/* Equation 3: Asr Shadow Ratio */}
          <div className="border border-slate-800 bg-[#07090E] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-300">
              <Scale className="h-3.5 w-3.5" />
              {isEn ? '3. Asr Gnomon Shadow Equation' : '3. Équation d’ombre de l’Asr'}
            </div>
            <div className="border border-slate-800/80 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100">
              h_Asr = arctan( 1 / [k + tan(|φ − δ|)] )
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              {isEn
                ? 'With k = 1 (Standard majority) or k = 2 (Hanafi), we compute the exact afternoon solar altitude h_Asr and feed it into the Hour Angle equation.'
                : 'Avec k = 1 (majorité Standard) ou k = 2 (Hanafite), on obtient la hauteur solaire exacte h_Asr que l’on réinjecte dans l’équation de l’angle horaire.'}
            </p>
            <div className="border-t border-slate-800/80 pt-2 font-mono text-[11px] tabular-nums text-slate-300 space-y-1">
              <div>
                {isEn ? 'Noon shadow' : 'Ombre midi'}: {dailyPrayer.noonShadowRatio.toFixed(2)} m/m · k ={' '}
                {asrMethod === 'HANAFI' ? '2' : '1'}
              </div>
              <div>
                {isEn ? 'Target shadow' : 'Ombre cible'}: {dailyPrayer.asrShadowRatio.toFixed(2)} m/m →{' '}
                <span className="text-orange-300">+{dailyPrayer.asrAltitudeDeg.toFixed(1)}°</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live 7-Convention Side-by-Side Comparison Table */}
      <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            {isEn
              ? `Why Conventions Differ: Live Comparison at ${location.name} (${dateIso})`
              : `Pourquoi les conventions diffèrent : comparatif en direct à ${location.name} (${dateIso})`}
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {isEn
              ? 'Dhuhr, Asr, and Maghrib are virtually identical across conventions. Differences occur almost exclusively on Fajr and Isha twilight depression angles. Click any row to activate that convention.'
              : 'Dhuhr, Asr et Maghrib sont quasi identiques d’une convention à l’autre. Les écarts portent presque uniquement sur les angles crépusculaires du Fajr et de l’Icha. Cliquez sur une ligne pour l’activer.'}
          </p>
        </div>

        <div className="overflow-x-auto border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#07090E] text-[11px] text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">{isEn ? 'Convention' : 'Convention'}</th>
                <th className="px-3 py-2 font-medium">{isEn ? 'Primary Region' : 'Région principale'}</th>
                <th className="px-3 py-2 font-medium">{isEn ? 'Fajr Angle' : 'Angle Fajr'}</th>
                <th className="px-3 py-2 font-medium">{isEn ? 'Isha Rule' : 'Règle Icha'}</th>
                <th className="px-3 py-2 font-medium">{isEn ? 'Fajr Today' : 'Fajr aujourd’hui'}</th>
                <th className="px-3 py-2 font-medium">{isEn ? 'Isha Today' : 'Icha aujourd’hui'}</th>
                <th className="px-3 py-2 font-medium text-right">{isEn ? 'Δ vs Active' : 'Écart vs actif'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {conventionComparison.map((row) => {
                const isActive = row.config.id === methodId;
                return (
                  <tr
                    key={row.config.id}
                    onClick={() => onMethodChange(row.config.id)}
                    className={`cursor-pointer transition-colors ${
                      isActive ? 'bg-amber-500/[0.08]' : 'hover:bg-slate-900/60'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-medium text-slate-100">
                      <div className="flex items-center gap-2">
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                        <span>{row.config.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">{row.config.region}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-sky-300">
                      -{row.config.fajrAngle}°
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-violet-300">
                      {row.config.ishaFixedMinutesAfterMaghrib
                        ? `+${row.config.ishaFixedMinutesAfterMaghrib} min`
                        : `-${row.config.ishaAngle}°`}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-sky-300">
                      {formatMinutesAsClock(row.fajrMin)}
                      {row.fajrHighLat && (
                        <span className="ml-1 text-[10px] font-normal text-amber-400">*</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-violet-300">
                      {formatMinutesAsClock(row.ishaMin)}
                      {row.ishaHighLat && (
                        <span className="ml-1 text-[10px] font-normal text-amber-400">*</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-400">
                      {isActive
                        ? isEn
                          ? 'Active'
                          : 'Actif'
                        : `${formatMinuteDiff(row.fajrMin, activeFajrBaseline)} / ${formatMinuteDiff(
                            row.ishaMin,
                            activeIshaBaseline
                          )}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isEn
              ? '* Indicates high-latitude night-fraction fallback was triggered because the Sun never descends to the requested twilight depression angle on this date.'
              : '* Indique le recours à une règle de fraction nocturne (haute latitude), car le Soleil ne descend pas jusqu’à l’angle crépusculaire demandé à cette date.'}
          </span>
        </div>
      </section>

      {/* Two-Column Deep Dive: High-Latitude White Nights & Qibla Spherical Geodesy */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* High-Latitude Persistent Twilight */}
        <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Globe className="h-4 w-4 text-cyan-400" />
            <h3>
              {isEn
                ? 'High-Latitude Summer Anomaly (Persistent Twilight)'
                : 'Anomalie estivale des hautes latitudes (nuits blanches)'}
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            {isEn
              ? 'Above ~48.5° latitude near the summer solstice, the Sun’s lowest midnight altitude stays above -18° (when |φ| + δ > 90° − α). Mathematically, cos(H) drops below −1, meaning no strict astronomical night occurs — evening twilight merges directly into morning twilight.'
              : 'Au-delà de ~48,5° de latitude autour du solstice d’été, la hauteur minimale du Soleil à minuit reste au-dessus de -18° (lorsque |φ| + δ > 90° − α). Mathématiquement, cos(H) devient inférieur à −1 : il n’y a plus de nuit astronomique complète et le crépuscule du soir rejoint l’aube.'}
          </p>

          <div className="border border-slate-800 bg-[#07090E] p-3.5 font-mono text-xs tabular-nums space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-sans text-slate-400">
                {isEn ? 'Lowest Sun altitude tonight:' : 'Hauteur minimale du Soleil cette nuit :'}
              </span>
              <span className="font-semibold text-cyan-300">{midnightMinAltDeg.toFixed(1)}°</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-sans text-slate-400">
                {isEn ? 'Reaches -18° (MWL astronomical night)?' : 'Atteint -18° (nuit astronomique MWL) ?'}
              </span>
              <span className={reaches18DegTonight ? 'text-emerald-400' : 'text-amber-300'}>
                {reaches18DegTonight
                  ? isEn
                    ? 'Yes'
                    : 'Oui'
                  : isEn
                  ? 'No — persistent twilight'
                  : 'Non — crépuscule persistant'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-sans text-slate-400">
                {isEn
                  ? `Reaches active -${activeMethod.fajrAngle}° (${activeMethod.id})?`
                  : `Atteint -${activeMethod.fajrAngle}° (${activeMethod.id} actif) ?`}
              </span>
              <span className={reachesActiveFajrAngle ? 'text-emerald-400' : 'text-amber-300'}>
                {reachesActiveFajrAngle
                  ? isEn
                    ? 'Yes (direct angle)'
                    : 'Oui (angle direct)'
                  : isEn
                  ? 'Fallback rule active'
                  : 'Règle de secours active'}
              </span>
            </div>
          </div>

          <ul className="space-y-1.5 text-xs text-slate-400">
            <li>
              <span className="font-semibold text-slate-200">
                {isEn ? 'Angle-Based (Angle / 60):' : 'Méthode angulaire (Angle / 60) :'}
              </span>{' '}
              {isEn
                ? 'Allocates α/60 of the night between Sunset and Sunrise to Fajr/Isha (e.g., 18/60 = 30% of the night).'
                : 'Alloue α/60 de la durée nocturne (coucher → lever) au crépuscule (ex. 18/60 = 30 % de la nuit).'}
            </li>
            <li>
              <span className="font-semibold text-slate-200">
                {isEn ? 'One-Seventh of Night:' : 'Un septième de la nuit :'}
              </span>{' '}
              {isEn
                ? 'Places Isha at 1/7 of the night after Sunset and Fajr at 1/7 before Sunrise.'
                : 'Fixe l’Icha au 1/7e de la nuit après le coucher et le Fajr au 1/7e avant le lever.'}
            </li>
            <li>
              <span className="font-semibold text-slate-200">
                {isEn ? 'Middle of the Night:' : 'Milieu de la nuit :'}
              </span>{' '}
              {isEn
                ? 'Splits the night cleanly in two halves for extreme polar latitudes.'
                : 'Divise la nuit en deux moitiés égales pour les latitudes subpolaires extrêmes.'}
            </li>
          </ul>
        </section>

        {/* Qibla Spherical Great-Circle Geodesy */}
        <section className="border border-slate-800 bg-[#0B0F17] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Compass className="h-4 w-4 text-emerald-400" />
            <h3>
              {isEn
                ? 'Qibla Direction: Great-Circle Geodesy on a Sphere'
                : 'Orientation de la Qibla : géodésie par grand cercle'}
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            {isEn
              ? `On a flat Mercator map, drawing a straight line to Makkah (${KAABA_LAT.toFixed(4)}°N, ${KAABA_LNG.toFixed(4)}°E) produces a rhumb line (loxodrome) that is NOT the shortest path on Earth. True Qibla follows the initial bearing of the spherical great circle.`
              : `Sur une carte plane de Mercator, tracer une droite vers La Mecque (${KAABA_LAT.toFixed(4)}°N, ${KAABA_LNG.toFixed(4)}°E) donne une loxodromie qui n’est pas le chemin le plus court sur la sphère. La vraie Qibla suit l’azimut initial du grand cercle géodésique.`}
          </p>

          <div className="border border-slate-800/80 bg-[#07090E] px-3 py-2.5 font-mono text-xs text-emerald-300">
            θ = atan2( sin(Δλ), cos(φ₁)·tan(φ₂) − sin(φ₁)·cos(Δλ) )
          </div>

          <div className="grid grid-cols-2 gap-3 border border-slate-800 bg-[#07090E] p-3.5 font-mono tabular-nums">
            <div>
              <div className="font-sans text-[11px] text-slate-400">
                {isEn ? 'Initial Great-Circle Bearing' : 'Cap géodésique initial'}
              </div>
              <div className="mt-1 text-lg font-bold text-emerald-400">
                {dailyPrayer.qiblaBearingDeg.toFixed(2)}°{' '}
                <span className="text-xs font-medium">
                  {azimuthToCompass(dailyPrayer.qiblaBearingDeg, lang)}
                </span>
              </div>
            </div>
            <div className="border-l border-slate-800 pl-3">
              <div className="font-sans text-[11px] text-slate-400">
                {isEn ? 'Surface Distance to Kaaba' : 'Distance de surface (Kaaba)'}
              </div>
              <div className="mt-1 text-lg font-bold text-slate-100">
                {Math.round(dailyPrayer.qiblaDistanceKm).toLocaleString(isEn ? 'en-US' : 'fr-FR')} km
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-400">
            {isEn
              ? 'This explains why cities in North America (e.g. New York or Montreal) face northeast (~58°) toward Makkah rather than southeast — the great circle curves northward across the Atlantic.'
              : 'Cela explique pourquoi les villes d’Amérique du Nord (ex. Montréal ou New York) font face au nord-est (~58°) vers La Mecque et non au sud-est : le grand cercle passe au nord par l’Atlantique.'}
          </p>
        </section>
      </div>
    </div>
  );
};
