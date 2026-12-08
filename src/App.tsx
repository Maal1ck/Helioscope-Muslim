import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, MapPin, Pause, Play, RotateCcw } from 'lucide-react';
import { AROverlayStage } from './components/AROverlayStage';
import { EphemerisCharts } from './components/EphemerisCharts';
import { LocationSearch } from './components/LocationSearch';
import { MapPositionPicker } from './components/MapPositionPicker';
import { PrayerLogicGuide } from './components/PrayerLogicGuide';
import { PrayerShiftView } from './components/PrayerShiftView';
import { RemoteSensingPanel } from './components/RemoteSensingPanel';
import { SatelliteMapView } from './components/SatelliteMapView';
import {
  fetchNasaPowerSolarClimatology,
  fetchOpenMeteoAirQuality,
  fetchOpenMeteoEnvironment,
} from './services/remoteSensingApi';
import type {
  ActiveSection,
  AsrJuristicMethod,
  GeoLocation,
  HighLatitudeRule,
  Language,
  NasaPowerSolarData,
  OpenMeteoAirQualityData,
  OpenMeteoEnvironmentData,
  PrayerMethodId,
  TimeZoneInfo,
} from './types/helioscope';
import {
  computeAnnualPrayerShiftCurve,
  computeDailyPrayerSchedule,
} from './utils/prayerMath';
import {
  azimuthToCompass,
  computeAnalemma,
  computeCloudAdjustedGhi,
  computeDailySolarSchedule,
  computeDailyTrajectory,
  computeSolarPosition,
  epochMsToLocalParts,
  estimateOffsetSecondsFromLng,
  formatDurationMinutes,
  formatMinutesAsClock,
  localDateAndMinutesToEpochMs,
} from './utils/solarMath';

const SAVED_SITES_KEY = 'helioscope_fr_saved_sites_v3';
const LANG_STORAGE_KEY = 'helioscope_lang_v1';

const DEFAULT_SITES: GeoLocation[] = [
  { lat: 48.8566, lng: 2.3522, name: 'Paris, France', elevationMeters: 35 },
  { lat: 14.7167, lng: -17.4677, name: 'Dakar, Sénégal', elevationMeters: 22 },
  { lat: 21.4225, lng: 39.8262, name: 'La Mecque, Arabie saoudite', elevationMeters: 277 },
  { lat: 33.5731, lng: -7.5898, name: 'Casablanca, Maroc', elevationMeters: 50 },
  { lat: 45.5017, lng: -73.5673, name: 'Montréal, Canada', elevationMeters: 36 },
];

function loadSavedLanguage(): Language {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'en' || raw === 'fr') return raw;
  } catch {
    // Fallback to French
  }
  return 'fr';
}

function loadSavedSites(): GeoLocation[] {
  try {
    const raw = localStorage.getItem(SAVED_SITES_KEY);
    if (!raw) return DEFAULT_SITES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_SITES;
}

export default function App() {
  const [lang, setLang] = useState<Language>(() => loadSavedLanguage());
  const isEn = lang === 'en';

  // Interactive map-first workflow: user selects a position on the map before launching analysis
  const [showPositionPicker, setShowPositionPicker] = useState<boolean>(true);
  const [hasConfirmedOnce, setHasConfirmedOnce] = useState<boolean>(false);

  const [activeSection, setActiveSection] = useState<ActiveSection>('ar');

  // Location & saved sites state
  const [savedSites, setSavedSites] = useState<GeoLocation[]>(() => loadSavedSites());
  const [location, setLocation] = useState<GeoLocation>(() => loadSavedSites()[0]);
  const [elevationMeters, setElevationMeters] = useState<number>(
    () => loadSavedSites()[0]?.elevationMeters ?? 35
  );
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  // Time zone resolved directly from Open-Meteo
  const [timeZone, setTimeZone] = useState<TimeZoneInfo>(() => ({
    timeZoneId: 'UTC',
    timeZoneName: 'Décalage solaire estimé',
    offsetSeconds: estimateOffsetSecondsFromLng(loadSavedSites()[0].lng),
    source: 'estimated',
  }));

  const totalOffsetSeconds = timeZone.offsetSeconds;

  // Time mastery state
  const [isLiveClock, setIsLiveClock] = useState(true);
  const [isPlayingTimelapse, setIsPlayingTimelapse] = useState(false);
  const [timelapseSpeedMinPerSec, setTimelapseSpeedMinPerSec] = useState<number>(60);
  const [nowEpochMs, setNowEpochMs] = useState<number>(() => Date.now());

  const initialLocal = useMemo(
    () => epochMsToLocalParts(Date.now(), estimateOffsetSecondsFromLng(loadSavedSites()[0].lng)),
    []
  );
  const [manualDateIso, setManualDateIso] = useState<string>(initialLocal.dateIso);
  const [manualMinutesLocal, setManualMinutesLocal] = useState<number>(initialLocal.minutesLocal);

  // Planning calibration parameters
  const [obstacleElevationDeg, setObstacleElevationDeg] = useState<number>(8);
  const [referenceHeightMeters, setReferenceHeightMeters] = useState<number>(12);

  // Islamic Prayer Times calculation settings (UOIF 12°/12° default for French version)
  const [prayerMethod, setPrayerMethod] = useState<PrayerMethodId>('UOIF');
  const [asrMethod, setAsrMethod] = useState<AsrJuristicMethod>('STANDARD');
  const [highLatRule, setHighLatRule] = useState<HighLatitudeRule>('ANGLE_BASED');

  // Open Remote Sensing states (NASA POWER + Open-Meteo)
  const [nasaSolar, setNasaSolar] = useState<NasaPowerSolarData | null>(null);
  const [nasaStatus, setNasaStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [nasaMessage, setNasaMessage] = useState<string | undefined>();

  const [envData, setEnvData] = useState<OpenMeteoEnvironmentData | null>(null);
  const [envStatus, setEnvStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [envMessage, setEnvMessage] = useState<string | undefined>();

  const [aqData, setAqData] = useState<OpenMeteoAirQualityData | null>(null);
  const [aqStatus, setAqStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [aqMessage, setAqMessage] = useState<string | undefined>();

  const [remoteRefreshNonce, setRemoteRefreshNonce] = useState(0);

  // Persist language choice and sync HTML document attributes
  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors
    }
    document.documentElement.lang = lang;
    document.title =
      lang === 'en'
        ? 'Helioscope — Solar Position, AR Tracking & Prayer Times Observatory'
        : 'Helioscope — Suivi Solaire RA, Heures de Prière et Télédétection';
  }, [lang]);

  // Persist saved sites locally
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_SITES_KEY, JSON.stringify(savedSites));
    } catch {
      // Ignore storage errors
    }
  }, [savedSites]);

  // Live 1-second atomic clock ticker
  useEffect(() => {
    if (!isLiveClock || showPositionPicker) return;
    const id = window.setInterval(() => {
      setNowEpochMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isLiveClock, showPositionPicker]);

  // Smooth timelapse animation loop
  useEffect(() => {
    if (!isPlayingTimelapse || showPositionPicker) return;
    setIsLiveClock(false);
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (ts: number) => {
      const dtSec = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;
      setManualMinutesLocal((prev) => (prev + dtSec * timelapseSpeedMinPerSec) % 1440);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlayingTimelapse, timelapseSpeedMinPerSec, showPositionPicker]);

  const activeEpochMs = useMemo(() => {
    if (isLiveClock) return nowEpochMs;
    return localDateAndMinutesToEpochMs(manualDateIso, manualMinutesLocal, totalOffsetSeconds);
  }, [isLiveClock, nowEpochMs, manualDateIso, manualMinutesLocal, totalOffsetSeconds]);

  const activeLocalParts = useMemo(
    () => epochMsToLocalParts(activeEpochMs, totalOffsetSeconds),
    [activeEpochMs, totalOffsetSeconds]
  );

  const enterManualTime = useCallback(
    (nextMinutes?: number, nextDateIso?: string) => {
      const currentParts = epochMsToLocalParts(activeEpochMs, totalOffsetSeconds);
      setIsLiveClock(false);
      setManualDateIso(nextDateIso ?? currentParts.dateIso);
      setManualMinutesLocal(nextMinutes ?? currentParts.minutesLocal);
    },
    [activeEpochMs, totalOffsetSeconds]
  );

  // Fetch Open-Meteo Weather/TimeZone, Open-Meteo Air Quality, and NASA POWER Solar Climatology
  // Triggered only after the user confirms a position on the interactive map
  const latKey = location.lat.toFixed(5);
  const lngKey = location.lng.toFixed(5);
  const lastFetchedCoordRef = useRef<string>('');

  useEffect(() => {
    if (showPositionPicker) return;
    const fetchKey = `${latKey},${lngKey},${remoteRefreshNonce}`;
    if (lastFetchedCoordRef.current === fetchKey) return;
    lastFetchedCoordRef.current = fetchKey;

    const controller = new AbortController();
    const lat = Number(latKey);
    const lng = Number(lngKey);

    setNasaStatus('loading');
    setEnvStatus('loading');
    setAqStatus('loading');

    fetchOpenMeteoEnvironment(lat, lng, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setEnvData(res.data);
      setEnvStatus(res.status === 'ok' ? 'ok' : 'error');
      setEnvMessage(res.message);

      if (res.data && typeof res.data.utc_offset_seconds === 'number') {
        setTimeZone({
          timeZoneId: res.data.timezone || 'UTC',
          timeZoneName: res.data.timezone_abbreviation || res.data.timezone || 'Local',
          offsetSeconds: res.data.utc_offset_seconds,
          source: 'api',
        });
      } else {
        setTimeZone({
          timeZoneId: 'UTC',
          timeZoneName: 'Décalage solaire estimé',
          offsetSeconds: estimateOffsetSecondsFromLng(lng),
          source: 'estimated',
        });
      }

      if (res.data && typeof res.data.elevation === 'number' && Number.isFinite(res.data.elevation)) {
        setElevationMeters(Math.max(0, Math.round(res.data.elevation)));
      }
    });

    fetchOpenMeteoAirQuality(lat, lng, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setAqData(res.data);
      setAqStatus(res.status === 'ok' ? 'ok' : 'error');
      setAqMessage(res.message);
    });

    fetchNasaPowerSolarClimatology(lat, lng, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setNasaSolar(res.data);
      setNasaStatus(res.status === 'ok' ? 'ok' : 'error');
      setNasaMessage(res.message);
    });

    return () => controller.abort();
  }, [latKey, lngKey, remoteRefreshNonce, showPositionPicker]);

  // Core Astronomical Ephemeris Computations
  const solarPosition = useMemo(
    () => computeSolarPosition(activeEpochMs, location.lat, location.lng, elevationMeters, lang),
    [activeEpochMs, location.lat, location.lng, elevationMeters, lang]
  );

  const schedule = useMemo(
    () =>
      computeDailySolarSchedule(
        activeLocalParts.dateIso,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        elevationMeters
      ),
    [activeLocalParts.dateIso, totalOffsetSeconds, location.lat, location.lng, elevationMeters]
  );

  const dailyTrajectory = useMemo(
    () =>
      computeDailyTrajectory(
        activeLocalParts.dateIso,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        elevationMeters,
        10
      ),
    [activeLocalParts.dateIso, totalOffsetSeconds, location.lat, location.lng, elevationMeters]
  );

  const activeYear = Number(activeLocalParts.dateIso.slice(0, 4)) || 2026;

  const summerTrajectory = useMemo(
    () =>
      computeDailyTrajectory(
        `${activeYear}-06-21`,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        elevationMeters,
        15
      ),
    [activeYear, totalOffsetSeconds, location.lat, location.lng, elevationMeters]
  );

  const winterTrajectory = useMemo(
    () =>
      computeDailyTrajectory(
        `${activeYear}-12-21`,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        elevationMeters,
        15
      ),
    [activeYear, totalOffsetSeconds, location.lat, location.lng, elevationMeters]
  );

  const analemma = useMemo(
    () =>
      computeAnalemma(
        activeYear,
        activeLocalParts.minutesLocal,
        totalOffsetSeconds,
        location.lat,
        location.lng
      ),
    [activeYear, Math.round(activeLocalParts.minutesLocal), totalOffsetSeconds, location.lat, location.lng]
  );

  // Islamic Prayer Times & 365-Day Seasonal Shifting Computation
  const dailyPrayer = useMemo(
    () =>
      computeDailyPrayerSchedule(
        activeLocalParts.dateIso,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        prayerMethod,
        asrMethod,
        highLatRule,
        lang
      ),
    [
      activeLocalParts.dateIso,
      totalOffsetSeconds,
      location.lat,
      location.lng,
      prayerMethod,
      asrMethod,
      highLatRule,
      lang,
    ]
  );

  const annualPrayerCurve = useMemo(
    () =>
      computeAnnualPrayerShiftCurve(
        activeYear,
        totalOffsetSeconds,
        location.lat,
        location.lng,
        prayerMethod,
        asrMethod,
        highLatRule,
        5,
        lang
      ),
    [
      activeYear,
      totalOffsetSeconds,
      location.lat,
      location.lng,
      prayerMethod,
      asrMethod,
      highLatRule,
      lang,
    ]
  );

  // Handlers
  const handleConfirmMapPosition = useCallback((picked: GeoLocation) => {
    setLocation(picked);
    if (typeof picked.elevationMeters === 'number') {
      setElevationMeters(picked.elevationMeters);
    }
    setTimeZone({
      timeZoneId: 'UTC',
      timeZoneName: 'Décalage solaire estimé',
      offsetSeconds: estimateOffsetSecondsFromLng(picked.lng),
      source: 'estimated',
    });
    setIsLiveClock(true);
    setNowEpochMs(Date.now());
    setGeoNotice(null);
    setHasConfirmedOnce(true);
    setShowPositionPicker(false);
  }, []);

  const handleSelectLocation = useCallback((loc: GeoLocation) => {
    setLocation(loc);
    if (typeof loc.elevationMeters === 'number') {
      setElevationMeters(loc.elevationMeters);
    }
    setGeoNotice(null);
  }, []);

  const handleMapClickLocation = useCallback(
    (lat: number, lng: number) => {
      const ns = lat >= 0 ? 'N' : 'S';
      const eo = lng >= 0 ? 'E' : lang === 'en' ? 'W' : 'O';
      setLocation({
        lat,
        lng,
        name: `Point (${Math.abs(lat).toFixed(4)}°${ns}, ${Math.abs(lng).toFixed(4)}°${eo})`,
      });
      setGeoNotice(null);
    },
    [lang]
  );

  const handleSaveSite = useCallback(
    (site: GeoLocation) => {
      setSavedSites((prev) => {
        if (
          prev.some((s) => Math.abs(s.lat - site.lat) < 0.001 && Math.abs(s.lng - site.lng) < 0.001)
        ) {
          return prev;
        }
        return [{ ...site, elevationMeters }, ...prev].slice(0, 8);
      });
    },
    [elevationMeters]
  );

  const handleDeleteSite = useCallback((name: string) => {
    setSavedSites((prev) => prev.filter((s) => s.name !== name));
  }, []);

  const localClockStr = formatMinutesAsClock(activeLocalParts.minutesLocal, true);
  const utcClockStr = useMemo(() => {
    const d = new Date(activeEpochMs);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(
      2,
      '0'
    )}:${String(d.getUTCSeconds()).padStart(2, '0')} UTC`;
  }, [activeEpochMs]);

  const utcOffsetHours = totalOffsetSeconds / 3600;
  const utcOffsetStr = `UTC${utcOffsetHours >= 0 ? '+' : ''}${
    Number.isInteger(utcOffsetHours) ? utcOffsetHours : utcOffsetHours.toFixed(1)
  }`;

  // Show full-screen interactive map picker on entry or whenever user clicks "Choisir sur carte" / "Pick on Map"
  if (showPositionPicker) {
    return (
      <MapPositionPicker
        lang={lang}
        onLanguageChange={setLang}
        initialLocation={location}
        canCancel={hasConfirmedOnce}
        onCancel={() => setShowPositionPicker(false)}
        onConfirmPosition={handleConfirmMapPosition}
      />
    );
  }

  const cloudCover = envData?.current?.cloud_cover;
  const displayedGhi =
    isLiveClock && envData?.current?.shortwave_radiation !== undefined
      ? envData.current.shortwave_radiation
      : computeCloudAdjustedGhi(solarPosition.clearSkyGhi, cloudCover);

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800 bg-[#07090E]/95 sticky top-0 z-40 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1520px] items-center justify-between gap-5 px-4 sm:px-6">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveSection('ar')}
            className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            Helioscope
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links */}
          <nav
            aria-label={isEn ? 'Primary sections' : 'Sections principales'}
            className="flex items-center gap-4 overflow-x-auto text-sm font-medium sm:gap-6"
          >
            {(
              [
                { id: 'ar', label: isEn ? 'AR View' : 'Vue RA' },
                { id: 'prayer', label: isEn ? 'Prayer & Shift' : 'Prières & Dérive' },
                { id: 'logic', label: isEn ? 'Prayer Logic' : 'Logique prières' },
                { id: 'satellite', label: isEn ? 'Satellite & Solar' : 'Satellite & Solaire' },
                { id: 'ephemeris', label: isEn ? 'Ephemeris' : 'Éphémérides' },
                { id: 'environment', label: isEn ? 'Environment' : 'Environnement' },
              ] as Array<{ id: ActiveSection; label: string }>
            ).map((tab) => {
              const isActive = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id)}
                  className={`border-b-2 py-4 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-amber-500 text-slate-100'
                      : 'border-transparent text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: FR/EN Toggle + Single Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label={isEn ? 'Language' : 'Langue'}
              className="flex items-center border border-slate-800 bg-[#0B0F17] p-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                onClick={() => setLang('fr')}
                className={`px-2 py-1 font-semibold transition-colors ${
                  lang === 'fr' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 font-semibold transition-colors ${
                  lang === 'en' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowPositionPicker(true)}
              className="inline-flex items-center gap-2 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <MapPin className="h-3.5 w-3.5" />
              {isEn ? 'Pick on Map' : 'Choisir sur carte'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Asymmetric Split Console */}
      <main className="mx-auto flex w-full max-w-[1520px] flex-1 flex-col gap-6 p-4 sm:p-6 lg:flex-row">
        {/* Left Precision Control & Time Mastery Column */}
        <aside className="flex w-full flex-col gap-5 lg:w-[340px] lg:shrink-0">
          {/* Master Clock & Time Control Panel */}
          <section className="border border-slate-800 bg-[#0B0F17] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                {isEn ? 'Chronometer & Solar Time' : 'Chronomètre et temps solaire'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsPlayingTimelapse(false);
                  setIsLiveClock(true);
                  setNowEpochMs(Date.now());
                }}
                className={`inline-flex items-center gap-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  isLiveClock ? 'text-amber-400' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                {isLiveClock
                  ? isEn
                    ? 'Live Sync'
                    : 'Synchro direct'
                  : isEn
                  ? 'Now'
                  : 'Maintenant'}
              </button>
            </div>

            <div className="border-y border-slate-800/80 py-3">
              <div className="font-mono text-3xl font-bold tracking-tight tabular-nums text-slate-100">
                {localClockStr}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-400">
                <span>{activeLocalParts.dateIso}</span>
                <span aria-hidden="true">·</span>
                <span>{utcOffsetStr}</span>
                <span aria-hidden="true">·</span>
                <span>{utcClockStr}</span>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
                <span>{isEn ? 'True Solar Time' : 'Temps solaire vrai'}</span>
                <span className="text-amber-300">
                  {formatMinutesAsClock(solarPosition.trueSolarTimeMinutes, true)} (
                  {isEn ? 'EoT' : 'ÉdT'} {solarPosition.equationOfTimeMinutes >= 0 ? '+' : ''}
                  {solarPosition.equationOfTimeMinutes.toFixed(1)}m)
                </span>
              </div>
            </div>

            {/* 24-Hour Precision Time Scrubber */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="time-scrubber" className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  {isEn ? 'Time of Day' : 'Heure du jour'}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlayingTimelapse && isLiveClock) {
                        enterManualTime();
                      }
                      setIsPlayingTimelapse((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 border border-slate-700 bg-[#07090E] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
                  >
                    {isPlayingTimelapse ? (
                      <>
                        <Pause className="h-3 w-3 text-amber-400" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 text-amber-400" />
                        {isEn ? 'Play' : 'Animer'}
                      </>
                    )}
                  </button>
                  <select
                    aria-label={isEn ? 'Timelapse speed' : 'Vitesse d’animation temporelle'}
                    value={timelapseSpeedMinPerSec}
                    onChange={(e) => setTimelapseSpeedMinPerSec(Number(e.target.value))}
                    className="border border-slate-800 bg-[#07090E] px-1.5 py-1 font-mono text-[11px] text-slate-300 focus:border-amber-500/60 focus:outline-none"
                  >
                    <option value={20}>20m/s</option>
                    <option value={60}>1h/s</option>
                    <option value={180}>3h/s</option>
                  </select>
                </div>
              </div>

              <input
                id="time-scrubber"
                type="range"
                min={0}
                max={1439}
                step={1}
                value={Math.round(activeLocalParts.minutesLocal)}
                onChange={(e) => {
                  setIsPlayingTimelapse(false);
                  enterManualTime(Number(e.target.value));
                }}
                className="helioscope-slider w-full"
              />

              {/* Quick Jump Buttons: Fajr, Dhuhr, Asr, Maghrib, Isha */}
              <div className="grid grid-cols-5 gap-1 pt-1">
                {(
                  [
                    { label: 'Fajr', min: dailyPrayer.prayers.fajr.minutesLocal },
                    { label: 'Dhuhr', min: dailyPrayer.prayers.dhuhr.minutesLocal },
                    { label: 'Asr', min: dailyPrayer.prayers.asr.minutesLocal },
                    { label: 'Maghrib', min: dailyPrayer.prayers.maghrib.minutesLocal },
                    { label: isEn ? 'Isha' : 'Icha', min: dailyPrayer.prayers.isha.minutesLocal },
                  ] as Array<{ label: string; min: number | null }>
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={item.min === null}
                    onClick={() => {
                      setIsPlayingTimelapse(false);
                      if (item.min !== null) enterManualTime(item.min);
                    }}
                    className="border border-slate-800 bg-[#07090E] px-1 py-1.5 text-center transition-colors hover:border-amber-500/40 disabled:opacity-40"
                  >
                    <div className="text-[10px] text-slate-400">{item.label}</div>
                    <div className="font-mono text-[11px] tabular-nums text-amber-300">
                      {formatMinutesAsClock(item.min)}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Date & Seasonal Solstice Controls */}
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="date-input" className="inline-flex items-center gap-1.5 text-slate-300">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  {isEn ? 'Observation Date' : 'Date d’observation'}
                </label>
                <input
                  id="date-input"
                  type="date"
                  value={activeLocalParts.dateIso}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setIsPlayingTimelapse(false);
                    enterManualTime(activeLocalParts.minutesLocal, e.target.value);
                  }}
                  className="border border-slate-800 bg-[#07090E] px-2 py-1 font-mono text-xs tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: isEn ? 'Equinox' : 'Équinoxe', date: `${activeYear}-03-20` },
                  { label: isEn ? 'Jun Solstice' : 'Solstice juin', date: `${activeYear}-06-21` },
                  { label: isEn ? 'Dec Solstice' : 'Solstice déc.', date: `${activeYear}-12-21` },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setIsPlayingTimelapse(false);
                      enterManualTime(activeLocalParts.minutesLocal, preset.date);
                    }}
                    className="border border-slate-800 bg-[#07090E] px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Earth Position & Observatory Elevation Panel */}
          <section className="border border-slate-800 bg-[#0B0F17] p-4 space-y-4">
            <LocationSearch
              lang={lang}
              currentLocation={location}
              savedSites={savedSites}
              onSelectLocation={handleSelectLocation}
              onSaveSite={handleSaveSite}
              onDeleteSite={handleDeleteSite}
            />

            {geoNotice && (
              <p className="border border-amber-500/30 bg-amber-950/30 px-2.5 py-2 text-xs text-amber-200">
                {geoNotice}
              </p>
            )}

            <div className="space-y-2 border-t border-slate-800/80 pt-3 font-mono text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">
                  {isEn ? 'Coordinates' : 'Coordonnées'}
                </span>
                <span className="text-slate-100">
                  {location.lat.toFixed(4)}°, {location.lng.toFixed(4)}°
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">
                  {isEn ? 'Time Zone' : 'Fuseau horaire'}
                </span>
                <span className="truncate max-w-[180px] text-slate-200" title={timeZone.timeZoneName}>
                  {timeZone.timeZoneId}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">
                  {isEn ? 'Qibla Bearing' : 'Cap de la Qibla'}
                </span>
                <span className="text-emerald-400">
                  {dailyPrayer.qiblaBearingDeg.toFixed(1)}°{' '}
                  {azimuthToCompass(dailyPrayer.qiblaBearingDeg, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">
                  {isEn ? 'Day Length' : 'Durée du jour'}
                </span>
                <span className="text-slate-200">
                  {formatDurationMinutes(schedule.dayLengthMinutes)}
                </span>
              </div>
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="elevation-slider" className="font-sans text-slate-400">
                    {isEn ? 'Site Elevation' : 'Altitude du site'}
                  </label>
                  <span className="text-slate-200">{elevationMeters} m</span>
                </div>
                <input
                  id="elevation-slider"
                  type="range"
                  min={0}
                  max={4000}
                  step={25}
                  value={elevationMeters}
                  onChange={(e) => setElevationMeters(Number(e.target.value))}
                  className="helioscope-slider mt-1.5 w-full"
                />
              </div>
            </div>
          </section>
        </aside>

        {/* Right Primary Observatory Viewport & Telemetry Console */}
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {/* Calibrated 4-Channel Solar Telemetry Strip */}
          <section
            aria-label={isEn ? 'Live solar parameters' : 'Paramètres solaires en direct'}
            className="grid grid-cols-2 gap-4 xl:grid-cols-4"
          >
            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">
                {isEn ? 'Solar Altitude (Apparent)' : 'Hauteur solaire (Apparente)'}
              </div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-amber-400">
                {solarPosition.altitude >= 0 ? '+' : ''}
                {solarPosition.altitude.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">°</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                {isEn ? 'Zenith' : 'Zénith'} {solarPosition.zenith.toFixed(2)}° · {solarPosition.solarPhase}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">
                {isEn ? 'Solar Azimuth (True North)' : 'Azimut solaire (Nord vrai)'}
              </div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {solarPosition.azimuth.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">°</span>
                <span className="ml-2 text-base font-medium text-amber-300">
                  {solarPosition.compassDirection}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                {isEn ? 'Shadow bearing' : 'Cap de l’ombre'} {solarPosition.shadowAzimuth.toFixed(1)}°
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">
                {isEn ? 'Declination & Hour Angle' : 'Déclinaison et angle horaire'}
              </div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {solarPosition.declination >= 0 ? '+' : ''}
                {solarPosition.declination.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">° δ</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                {isEn ? 'Hour angle' : 'Angle hor.'} {solarPosition.hourAngle >= 0 ? '+' : ''}
                {solarPosition.hourAngle.toFixed(1)}° · AM{' '}
                {solarPosition.airMass !== null ? solarPosition.airMass.toFixed(2) : '--'}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">
                {cloudCover !== undefined
                  ? isEn
                    ? 'Satellite Solar Flux (GHI)'
                    : 'Flux solaire satellite (GHI)'
                  : isEn
                  ? 'Clear-Sky Irradiance'
                  : 'Irradiance ciel clair'}
              </div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-cyan-300">
                {Math.round(displayedGhi)}
                <span className="ml-1.5 text-xs font-normal text-slate-400">W/m²</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                DNI {Math.round(solarPosition.clearSkyDni)} W/m² ·{' '}
                {cloudCover !== undefined
                  ? `${isEn ? 'Clouds' : 'Nuages'} ${cloudCover}%`
                  : isEn
                  ? 'Clear model'
                  : 'Modèle clair'}
              </div>
            </div>
          </section>

          {/* Primary View Stage */}
          {activeSection === 'ar' && (
            <div className="space-y-6">
              <AROverlayStage
                lang={lang}
                solarPosition={solarPosition}
                dailyTrajectory={dailyTrajectory}
                summerTrajectory={summerTrajectory}
                winterTrajectory={winterTrajectory}
                analemma={analemma}
                schedule={schedule}
                qiblaBearingDeg={dailyPrayer.qiblaBearingDeg}
                qiblaDistanceKm={dailyPrayer.qiblaDistanceKm}
                obstacleElevationDeg={obstacleElevationDeg}
                onObstacleElevationChange={setObstacleElevationDeg}
                locationLabel={location.name}
                localClockDisplay={`${localClockStr} (${utcOffsetStr})`}
              />

              {/* Compact Summary Strip below AR stage */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs text-slate-400">
                    {isEn ? 'Today’s Prayer Milestones' : 'Repères de prière du jour'}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-slate-200">
                    <span>Fajr {formatMinutesAsClock(dailyPrayer.prayers.fajr.minutesLocal)}</span>
                    <span>Dhuhr {formatMinutesAsClock(dailyPrayer.prayers.dhuhr.minutesLocal)}</span>
                    <span>Asr {formatMinutesAsClock(dailyPrayer.prayers.asr.minutesLocal)}</span>
                    <span>Maghrib {formatMinutesAsClock(dailyPrayer.prayers.maghrib.minutesLocal)}</span>
                    <span>
                      {isEn ? 'Isha' : 'Icha'}{' '}
                      {formatMinutesAsClock(dailyPrayer.prayers.isha.minutesLocal)}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setActiveSection('prayer')}
                      className="text-xs text-amber-400 hover:underline"
                    >
                      {isEn ? 'Annual shift curves →' : 'Courbes annuelles →'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSection('logic')}
                      className="text-xs text-cyan-400 hover:underline"
                    >
                      {isEn ? 'How prayer times work →' : 'Logique des prières →'}
                    </button>
                  </div>
                </div>

                <div className="border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs text-slate-400">
                    {isEn ? 'NASA Satellite Solar Flux' : 'Flux solaire satellite NASA'}
                  </div>
                  <div className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
                    {nasaSolar
                      ? `${nasaSolar.annualAllSkyKwhM2Day.toFixed(2)} ${
                          isEn ? 'kWh/m²/d avg.' : 'kWh/m²/j moy.'
                        }`
                      : `${schedule.dailyClearSkyInsolationKwhM2.toFixed(2)} kWh/m² ${
                          isEn ? 'today' : 'aujourd’hui'
                        }`}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('satellite')}
                    className="mt-1 text-xs text-amber-400 hover:underline"
                  >
                    {isEn
                      ? 'Open Satellite Map & NASA Solar →'
                      : 'Ouvrir carte satellite & solaire NASA →'}
                  </button>
                </div>

                <div className="border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs text-slate-400">
                    {isEn ? 'Live Atmospheric Feed' : 'Flux atmosphérique en direct'}
                  </div>
                  <div className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
                    {envData?.current
                      ? `${envData.current.temperature_2m.toFixed(1)}°C · ${
                          envData.current.cloud_cover
                        }% ${isEn ? 'clouds' : 'nuages'}`
                      : aqData?.current?.us_aqi !== undefined
                      ? `${isEn ? 'AQI' : 'Indice IQA'} ${aqData.current.us_aqi}`
                      : isEn
                      ? 'Syncing sensors...'
                      : 'Synchronisation des capteurs...'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('environment')}
                    className="mt-1 text-xs text-cyan-400 hover:underline"
                  >
                    {isEn
                      ? 'Open Environment & AOD Monitor →'
                      : 'Ouvrir le moniteur environnement & AOD →'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'prayer' && (
            <PrayerShiftView
              lang={lang}
              location={location}
              dateIso={activeLocalParts.dateIso}
              localMinutes={activeLocalParts.minutesLocal}
              solarPosition={solarPosition}
              dailyPrayer={dailyPrayer}
              annualPoints={annualPrayerCurve.points}
              annualSwings={annualPrayerCurve.swings}
              methodId={prayerMethod}
              asrMethod={asrMethod}
              highLatRule={highLatRule}
              onMethodChange={setPrayerMethod}
              onAsrMethodChange={setAsrMethod}
              onHighLatRuleChange={setHighLatRule}
              onJumpToTime={(minutes, targetDate) => {
                setIsPlayingTimelapse(false);
                enterManualTime(minutes, targetDate);
              }}
              onSelectLocation={handleSelectLocation}
              onOpenLogicGuide={() => setActiveSection('logic')}
            />
          )}

          {activeSection === 'logic' && (
            <PrayerLogicGuide
              lang={lang}
              location={location}
              dateIso={activeLocalParts.dateIso}
              offsetSeconds={totalOffsetSeconds}
              dailyPrayer={dailyPrayer}
              solarPosition={solarPosition}
              methodId={prayerMethod}
              asrMethod={asrMethod}
              highLatRule={highLatRule}
              onMethodChange={setPrayerMethod}
              onJumpToTime={(minutes) => {
                setIsPlayingTimelapse(false);
                enterManualTime(minutes);
              }}
              onOpenPrayerShift={() => setActiveSection('prayer')}
            />
          )}

          {activeSection === 'satellite' && (
            <div className="space-y-6">
              <SatelliteMapView
                lang={lang}
                location={location}
                solarPosition={solarPosition}
                schedule={schedule}
                qiblaBearingDeg={dailyPrayer.qiblaBearingDeg}
                referenceHeightMeters={referenceHeightMeters}
                onReferenceHeightChange={setReferenceHeightMeters}
                onMapClickLocation={handleMapClickLocation}
              />
              <RemoteSensingPanel
                lang={lang}
                mode="solar"
                nasaSolar={nasaSolar}
                nasaStatus={nasaStatus}
                nasaMessage={nasaMessage}
                envData={envData}
                envStatus={envStatus}
                envMessage={envMessage}
                aqData={aqData}
                aqStatus={aqStatus}
                aqMessage={aqMessage}
                solarPosition={solarPosition}
                schedule={schedule}
                latitude={location.lat}
                onRefresh={() => setRemoteRefreshNonce((n) => n + 1)}
              />
            </div>
          )}

          {activeSection === 'ephemeris' && (
            <EphemerisCharts
              lang={lang}
              location={location}
              dateIso={activeLocalParts.dateIso}
              localMinutes={activeLocalParts.minutesLocal}
              timeZone={timeZone}
              solarPosition={solarPosition}
              schedule={schedule}
              dailyTrajectory={dailyTrajectory}
              summerTrajectory={summerTrajectory}
              winterTrajectory={winterTrajectory}
              onScrubMinutes={(m) => {
                setIsPlayingTimelapse(false);
                enterManualTime(m);
              }}
            />
          )}

          {activeSection === 'environment' && (
            <div className="space-y-6">
              <RemoteSensingPanel
                lang={lang}
                mode="environment"
                nasaSolar={nasaSolar}
                nasaStatus={nasaStatus}
                nasaMessage={nasaMessage}
                envData={envData}
                envStatus={envStatus}
                envMessage={envMessage}
                aqData={aqData}
                aqStatus={aqStatus}
                aqMessage={aqMessage}
                solarPosition={solarPosition}
                schedule={schedule}
                latitude={location.lat}
                onRefresh={() => setRemoteRefreshNonce((n) => n + 1)}
              />
              <SatelliteMapView
                lang={lang}
                location={location}
                solarPosition={solarPosition}
                schedule={schedule}
                qiblaBearingDeg={dailyPrayer.qiblaBearingDeg}
                referenceHeightMeters={referenceHeightMeters}
                onReferenceHeightChange={setReferenceHeightMeters}
                onMapClickLocation={handleMapClickLocation}
              />
            </div>
          )}
        </div>
      </main>

      {/* Quiet Open-Data Attribution Footer */}
      <footer className="mt-auto border-t border-slate-800/80 bg-[#07090E] px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            {isEn
              ? 'Helioscope · NOAA/Meeus Solar Ephemeris & Astronomical Prayer Observatory'
              : 'Helioscope · Éphémérides solaires NOAA/Meeus et observatoire astronomique des prières'}
          </span>
          <span>
            {isEn
              ? 'Open data: Esri World Imagery, NASA GIBS, NASA POWER, Open-Meteo & Copernicus CAMS'
              : 'Données ouvertes : Esri World Imagery, NASA GIBS, NASA POWER, Open-Meteo et Copernicus CAMS'}
          </span>
        </div>
      </footer>
    </div>
  );
}
