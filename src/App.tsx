import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, LocateFixed, Pause, Play, RotateCcw } from 'lucide-react';
import { AROverlayStage } from './components/AROverlayStage';
import { EphemerisCharts } from './components/EphemerisCharts';
import { LocationSearch } from './components/LocationSearch';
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

const SAVED_SITES_KEY = 'helioscope_open_saved_sites_v2';

const DEFAULT_SITES: GeoLocation[] = [
  { lat: 51.5074, lng: -0.1278, name: 'London, UK', elevationMeters: 15 },
  { lat: 21.4225, lng: 39.8262, name: 'Makkah, Saudi Arabia', elevationMeters: 277 },
  { lat: 30.0444, lng: 31.2357, name: 'Cairo, Egypt', elevationMeters: 23 },
  { lat: 37.7749, lng: -122.4194, name: 'San Francisco, US', elevationMeters: 16 },
];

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
  const [activeSection, setActiveSection] = useState<ActiveSection>('ar');

  // Location & saved sites state
  const [savedSites, setSavedSites] = useState<GeoLocation[]>(() => loadSavedSites());
  const [location, setLocation] = useState<GeoLocation>(() => loadSavedSites()[0]);
  const [elevationMeters, setElevationMeters] = useState<number>(
    () => loadSavedSites()[0]?.elevationMeters ?? 15
  );
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  // Time zone resolved directly from Open-Meteo (zero Google APIs)
  const [timeZone, setTimeZone] = useState<TimeZoneInfo>(() => ({
    timeZoneId: 'UTC',
    timeZoneName: 'Estimated Solar Offset',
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

  // Islamic Prayer Times calculation settings
  const [prayerMethod, setPrayerMethod] = useState<PrayerMethodId>('MWL');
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
    if (!isLiveClock) return;
    const id = window.setInterval(() => {
      setNowEpochMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isLiveClock]);

  // Smooth timelapse animation loop
  useEffect(() => {
    if (!isPlayingTimelapse) return;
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
  }, [isPlayingTimelapse, timelapseSpeedMinPerSec]);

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
  const latKey = location.lat.toFixed(5);
  const lngKey = location.lng.toFixed(5);
  const lastFetchedCoordRef = useRef<string>('');

  useEffect(() => {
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
          timeZoneName: 'Estimated Solar Offset',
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
  }, [latKey, lngKey, remoteRefreshNonce]);

  // Core Astronomical Ephemeris Computations
  const solarPosition = useMemo(
    () => computeSolarPosition(activeEpochMs, location.lat, location.lng, elevationMeters),
    [activeEpochMs, location.lat, location.lng, elevationMeters]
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
        highLatRule
      ),
    [
      activeLocalParts.dateIso,
      totalOffsetSeconds,
      location.lat,
      location.lng,
      prayerMethod,
      asrMethod,
      highLatRule,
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
        5
      ),
    [activeYear, totalOffsetSeconds, location.lat, location.lng, prayerMethod, asrMethod, highLatRule]
  );

  // Handlers
  const handleSelectLocation = useCallback((loc: GeoLocation) => {
    setLocation(loc);
    if (typeof loc.elevationMeters === 'number') {
      setElevationMeters(loc.elevationMeters);
    }
    setGeoNotice(null);
  }, []);

  const handleMapClickLocation = useCallback((lat: number, lng: number) => {
    setLocation({
      lat,
      lng,
      name: `Sampled (${lat.toFixed(4)}°, ${lng.toFixed(4)}°)`,
    });
    setGeoNotice(null);
  }, []);

  const handleUseMyLocation = useCallback(() => {
    setGeoNotice(null);
    if (!navigator.geolocation) {
      setGeoNotice('Geolocation is not supported by this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, altitude } = pos.coords;
        setLocation({
          lat: latitude,
          lng: longitude,
          name: 'Current GPS Position',
          elevationMeters: typeof altitude === 'number' ? Math.max(0, Math.round(altitude)) : undefined,
        });
        if (typeof altitude === 'number' && Number.isFinite(altitude)) {
          setElevationMeters(Math.max(0, Math.round(altitude)));
        }
      },
      () => {
        setGeoNotice('Location access declined. Search a city or enter coordinates manually.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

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

  const cloudCover = envData?.current?.cloud_cover;
  const displayedGhi =
    isLiveClock && envData?.current?.shortwave_radiation !== undefined
      ? envData.current.shortwave_radiation
      : computeCloudAdjustedGhi(solarPosition.clearSkyGhi, cloudCover);

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-800 bg-[#07090E]/95 sticky top-0 z-40 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1520px] items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveSection('ar')}
            className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            Helioscope
          </button>

          {/* Zone 2: 5 Clean Single-Line Navigation Links */}
          <nav
            aria-label="Primary sections"
            className="flex items-center gap-5 overflow-x-auto text-sm font-medium sm:gap-7"
          >
            {(
              [
                { id: 'ar', label: 'AR Sky View' },
                { id: 'prayer', label: 'Prayer Shift' },
                { id: 'satellite', label: 'Satellite & Solar' },
                { id: 'ephemeris', label: 'Ephemeris' },
                { id: 'environment', label: 'Environment' },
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

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleUseMyLocation}
              className="inline-flex items-center gap-2 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              My Location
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
              <span className="text-xs font-medium text-slate-400">Chronometer & Solar Time</span>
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
                {isLiveClock ? 'Live Synced' : 'Reset to Now'}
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
                <span>True Solar Time</span>
                <span className="text-amber-300">
                  {formatMinutesAsClock(solarPosition.trueSolarTimeMinutes, true)} (EoT{' '}
                  {solarPosition.equationOfTimeMinutes >= 0 ? '+' : ''}
                  {solarPosition.equationOfTimeMinutes.toFixed(1)}m)
                </span>
              </div>
            </div>

            {/* 24-Hour Precision Time Scrubber */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="time-scrubber" className="inline-flex items-center gap-1.5 text-slate-300">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  Time of Day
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
                        Animate
                      </>
                    )}
                  </button>
                  <select
                    aria-label="Timelapse playback speed"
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
                    { label: 'Isha', min: dailyPrayer.prayers.isha.minutesLocal },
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
                  Observation Date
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
                  { label: 'Equinox', date: `${activeYear}-03-20` },
                  { label: 'Jun Solstice', date: `${activeYear}-06-21` },
                  { label: 'Dec Solstice', date: `${activeYear}-12-21` },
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
                <span className="font-sans text-slate-400">Coordinates</span>
                <span className="text-slate-100">
                  {location.lat.toFixed(4)}°, {location.lng.toFixed(4)}°
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">Time Zone</span>
                <span className="truncate max-w-[180px] text-slate-200" title={timeZone.timeZoneName}>
                  {timeZone.timeZoneId}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">Qibla Bearing</span>
                <span className="text-emerald-400">
                  {dailyPrayer.qiblaBearingDeg.toFixed(1)}° {azimuthToCompass(dailyPrayer.qiblaBearingDeg)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-400">Daylight Length</span>
                <span className="text-slate-200">
                  {formatDurationMinutes(schedule.dayLengthMinutes)}
                </span>
              </div>
              <div className="pt-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="elevation-slider" className="font-sans text-slate-400">
                    Site Elevation
                  </label>
                  <span className="text-slate-200">{elevationMeters} m ASL</span>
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
            aria-label="Live solar position parameters"
            className="grid grid-cols-2 gap-4 xl:grid-cols-4"
          >
            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">Solar Altitude (Apparent)</div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-amber-400">
                {solarPosition.altitude >= 0 ? '+' : ''}
                {solarPosition.altitude.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">°</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                Zenith {solarPosition.zenith.toFixed(2)}° · {solarPosition.solarPhase}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">Solar Azimuth (True North)</div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {solarPosition.azimuth.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">°</span>
                <span className="ml-2 text-base font-medium text-amber-300">
                  {solarPosition.compassDirection}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                Shadow Bearing {solarPosition.shadowAzimuth.toFixed(1)}°
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">Declination & Hour Angle</div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {solarPosition.declination >= 0 ? '+' : ''}
                {solarPosition.declination.toFixed(2)}
                <span className="ml-1 text-sm font-normal text-slate-400">° δ</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                Hour Angle {solarPosition.hourAngle >= 0 ? '+' : ''}
                {solarPosition.hourAngle.toFixed(1)}° · AM{' '}
                {solarPosition.airMass !== null ? solarPosition.airMass.toFixed(2) : '--'}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#0B0F17] p-4">
              <div className="text-xs text-slate-400">
                {cloudCover !== undefined ? 'Satellite Solar Flux (GHI)' : 'Clear-Sky Irradiance'}
              </div>
              <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-cyan-300">
                {Math.round(displayedGhi)}
                <span className="ml-1.5 text-xs font-normal text-slate-400">W/m²</span>
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                DNI {Math.round(solarPosition.clearSkyDni)} W/m² ·{' '}
                {cloudCover !== undefined ? `Clouds ${cloudCover}%` : 'Clear Model'}
              </div>
            </div>
          </section>

          {/* Primary View Stage */}
          {activeSection === 'ar' && (
            <div className="space-y-6">
              <AROverlayStage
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
                  <div className="text-xs text-slate-400">Today&apos;s Prayer Anchors</div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-slate-200">
                    <span>Fajr {formatMinutesAsClock(dailyPrayer.prayers.fajr.minutesLocal)}</span>
                    <span>Dhuhr {formatMinutesAsClock(dailyPrayer.prayers.dhuhr.minutesLocal)}</span>
                    <span>Asr {formatMinutesAsClock(dailyPrayer.prayers.asr.minutesLocal)}</span>
                    <span>Maghrib {formatMinutesAsClock(dailyPrayer.prayers.maghrib.minutesLocal)}</span>
                    <span>Isha {formatMinutesAsClock(dailyPrayer.prayers.isha.minutesLocal)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('prayer')}
                    className="mt-2 text-xs text-amber-400 hover:underline"
                  >
                    Explore Annual Prayer Shifting →
                  </button>
                </div>

                <div className="border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs text-slate-400">NASA Satellite Solar Flux</div>
                  <div className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
                    {nasaSolar
                      ? `${nasaSolar.annualAllSkyKwhM2Day.toFixed(2)} kWh/m²/day avg`
                      : `${schedule.dailyClearSkyInsolationKwhM2.toFixed(2)} kWh/m² today`}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('satellite')}
                    className="mt-1 text-xs text-amber-400 hover:underline"
                  >
                    Open Open-Satellite & NASA Solar →
                  </button>
                </div>

                <div className="border border-slate-800 bg-[#0B0F17] p-4">
                  <div className="text-xs text-slate-400">Live Atmospheric Feed</div>
                  <div className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
                    {envData?.current
                      ? `${envData.current.temperature_2m.toFixed(1)}°C · ${envData.current.cloud_cover}% clouds`
                      : aqData?.current?.us_aqi !== undefined
                      ? `US AQI ${aqData.current.us_aqi}`
                      : 'Syncing open sensors...'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('environment')}
                    className="mt-1 text-xs text-cyan-400 hover:underline"
                  >
                    Open Environment & AOD Monitor →
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'prayer' && (
            <PrayerShiftView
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
            />
          )}

          {activeSection === 'satellite' && (
            <div className="space-y-6">
              <SatelliteMapView
                location={location}
                solarPosition={solarPosition}
                schedule={schedule}
                qiblaBearingDeg={dailyPrayer.qiblaBearingDeg}
                referenceHeightMeters={referenceHeightMeters}
                onReferenceHeightChange={setReferenceHeightMeters}
                onMapClickLocation={handleMapClickLocation}
              />
              <RemoteSensingPanel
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
          <span>Helioscope · NOAA/Meeus Solar Ephemeris & Astronomical Prayer Observatory</span>
          <span>
            Open data via Esri World Imagery, NASA GIBS, NASA POWER, Open-Meteo & Copernicus CAMS (no Google Maps Platform)
          </span>
        </div>
      </footer>
    </div>
  );
}
