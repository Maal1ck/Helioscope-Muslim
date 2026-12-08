import type {
  AnalemmaPoint,
  DailySolarSchedule,
  Language,
  SolarPosition,
  SunEvent,
  TrajectoryPoint,
} from '../types/helioscope';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const COMPASS_POINTS_FR = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSO',
  'SO',
  'OSO',
  'O',
  'ONO',
  'NO',
  'NNO',
];

const COMPASS_POINTS_EN = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

export function azimuthToCompass(azimuth: number, lang: Language = 'fr'): string {
  const norm = ((azimuth % 360) + 360) % 360;
  const idx = Math.round(norm / 22.5) % 16;
  return lang === 'en' ? COMPASS_POINTS_EN[idx] : COMPASS_POINTS_FR[idx];
}

/**
 * Computes Julian Day from a UTC epoch timestamp (ms).
 */
export function epochMsToJulianDay(epochMs: number): number {
  return epochMs / 86400000 + 2440587.5;
}

/**
 * Estimates a rough UTC offset in seconds from longitude when Time Zone API is unavailable.
 */
export function estimateOffsetSecondsFromLng(lng: number): number {
  return Math.round(lng / 15) * 3600;
}

/**
 * Formats minutes since local midnight (0..1440) as HH:MM:SS or HH:MM.
 */
export function formatMinutesAsClock(minutes: number | null, includeSeconds = false): string {
  if (minutes === null || !Number.isFinite(minutes)) return '--:--';
  const totalSeconds = Math.round((((minutes % 1440) + 1440) % 1440) * 60);
  const hh = Math.floor(totalSeconds / 3600) % 24;
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return includeSeconds ? `${pad(hh)}:${pad(mm)}:${pad(ss)}` : `${pad(hh)}:${pad(mm)}`;
}

/**
 * Formats a duration in minutes as "12h 34m".
 */
export function formatDurationMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/**
 * Builds the exact UTC epoch timestamp (ms) corresponding to a local calendar date (YYYY-MM-DD),
 * local minutes from midnight (0..1440), and local UTC offset in seconds.
 */
export function localDateAndMinutesToEpochMs(
  dateIso: string,
  minutesLocal: number,
  offsetSeconds: number
): number {
  const [yStr, mStr, dStr] = dateIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const utcMidnightOfLocalDate = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  return utcMidnightOfLocalDate + minutesLocal * 60000 - offsetSeconds * 1000;
}

/**
 * Returns YYYY-MM-DD and local minutes from midnight for a given UTC epoch (ms) and offset (seconds).
 */
export function epochMsToLocalParts(
  epochMs: number,
  offsetSeconds: number
): { dateIso: string; minutesLocal: number; secondsOfDay: number } {
  const shifted = new Date(epochMs + offsetSeconds * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const secondsOfDay =
    shifted.getUTCHours() * 3600 +
    shifted.getUTCMinutes() * 60 +
    shifted.getUTCSeconds() +
    shifted.getUTCMilliseconds() / 1000;
  return {
    dateIso: `${y}-${m}-${d}`,
    minutesLocal: secondsOfDay / 60,
    secondsOfDay,
  };
}

/**
 * Atmospheric refraction correction (Zimmerman / NOAA formula) in degrees.
 */
function atmosphericRefractionDeg(trueElevationDeg: number): number {
  if (trueElevationDeg > 85) return 0;
  const tanEl = Math.tan(trueElevationDeg * DEG2RAD);
  if (trueElevationDeg > 5) {
    return (
      (58.1 / tanEl - 0.07 / Math.pow(tanEl, 3) + 0.000086 / Math.pow(tanEl, 5)) / 3600
    );
  }
  if (trueElevationDeg > -0.575) {
    return (
      (1735 +
        trueElevationDeg *
          (-518.2 +
            trueElevationDeg * (103.4 + trueElevationDeg * (-12.79 + trueElevationDeg * 0.711)))) /
      3600
    );
  }
  return -20.772 / tanEl / 3600;
}

/**
 * High-precision NOAA / Jean Meeus solar position & clear-sky irradiance calculation.
 */
export function computeSolarPosition(
  epochMs: number,
  lat: number,
  lng: number,
  elevationMeters = 0,
  lang: Language = 'fr'
): SolarPosition {
  const jd = epochMsToJulianDay(epochMs);
  const jc = (jd - 2451545.0) / 36525.0; // Julian Century

  // Geometric Mean Longitude & Anomaly of Sun (degrees)
  const geomMeanLongSun = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const geomMeanAnomSun = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const eccentEarthOrbit = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);

  const anomRad = geomMeanAnomSun * DEG2RAD;
  const sunEqOfCtr =
    Math.sin(anomRad) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * anomRad) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * anomRad) * 0.000289;

  const sunTrueLong = geomMeanLongSun + sunEqOfCtr;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * jc) * DEG2RAD);

  // Mean & Corrected Obliquity of Ecliptic
  const meanObliqEcliptic =
    23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliqEcliptic + 0.00256 * Math.cos((125.04 - 1934.136 * jc) * DEG2RAD);

  const obliqRad = obliqCorr * DEG2RAD;
  const appLongRad = sunAppLong * DEG2RAD;

  // Solar Declination & Right Ascension
  const declinationRad = Math.asin(Math.sin(obliqRad) * Math.sin(appLongRad));
  const declination = declinationRad * RAD2DEG;

  const rightAscensionRad = Math.atan2(
    Math.cos(obliqRad) * Math.sin(appLongRad),
    Math.cos(appLongRad)
  );
  const rightAscension = ((rightAscensionRad * RAD2DEG) % 360 + 360) % 360;

  // Equation of Time (minutes)
  const varY = Math.tan(obliqRad / 2) * Math.tan(obliqRad / 2);
  const meanLongRad = geomMeanLongSun * DEG2RAD;
  const eqOfTime =
    4 *
    RAD2DEG *
    (varY * Math.sin(2 * meanLongRad) -
      2 * eccentEarthOrbit * Math.sin(anomRad) +
      4 * eccentEarthOrbit * varY * Math.sin(anomRad) * Math.cos(2 * meanLongRad) -
      0.5 * varY * varY * Math.sin(4 * meanLongRad) -
      1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * anomRad));

  // True Solar Time (minutes since solar midnight)
  const utcDate = new Date(epochMs);
  const utcMinutes =
    utcDate.getUTCHours() * 60 +
    utcDate.getUTCMinutes() +
    utcDate.getUTCSeconds() / 60 +
    utcDate.getUTCMilliseconds() / 60000;

  const trueSolarTimeMinutes = (((utcMinutes + eqOfTime + 4 * lng) % 1440) + 1440) % 1440;

  // Hour Angle (degrees, negative morning, positive afternoon)
  const hourAngle =
    trueSolarTimeMinutes / 4 < 0
      ? trueSolarTimeMinutes / 4 + 180
      : trueSolarTimeMinutes / 4 - 180;

  const latRad = lat * DEG2RAD;
  const haRad = hourAngle * DEG2RAD;

  // Solar Zenith & True Elevation
  const cosZenith = Math.max(
    -1,
    Math.min(
      1,
      Math.sin(latRad) * Math.sin(declinationRad) +
        Math.cos(latRad) * Math.cos(declinationRad) * Math.cos(haRad)
    )
  );
  const trueZenithDeg = Math.acos(cosZenith) * RAD2DEG;
  const trueAltitude = 90 - trueZenithDeg;

  const refraction = atmosphericRefractionDeg(trueAltitude);
  const altitude = trueAltitude + refraction;
  const zenith = 90 - altitude;

  // Solar Azimuth (0..360 clockwise from North)
  const sinZenith = Math.sin(trueZenithDeg * DEG2RAD);
  let azimuth = 0;
  if (Math.abs(sinZenith) < 1e-7) {
    azimuth = lat >= declination ? 180 : 0;
  } else {
    const cosAz = Math.max(
      -1,
      Math.min(
        1,
        (Math.sin(latRad) * cosZenith - Math.sin(declinationRad)) /
          (Math.cos(latRad) * sinZenith)
      )
    );
    const azBase = Math.acos(cosAz) * RAD2DEG;
    if (hourAngle > 0) {
      azimuth = (azBase + 180) % 360;
    } else {
      azimuth = (540 - azBase) % 360;
    }
  }

  // Air Mass (Kasten & Young 1989) & Clear-Sky Solar Irradiance (Meinel / Hottel model)
  let airMass: number | null = null;
  let clearSkyDni = 0;
  let clearSkyGhi = 0;
  let clearSkyDhi = 0;

  if (altitude > 0.2) {
    const amRaw =
      1 / (Math.sin(altitude * DEG2RAD) + 0.50572 * Math.pow(altitude + 6.07995, -1.6364));
    // Pressure correction for site elevation
    const pressureFactor = Math.exp(-Math.max(0, elevationMeters) / 8434.5);
    airMass = Math.min(38, amRaw * pressureFactor);

    // Day of year for Earth-Sun distance eccentricity factor
    const startOfYear = Date.UTC(utcDate.getUTCFullYear(), 0, 1);
    const doy = Math.floor((epochMs - startOfYear) / 86400000) + 1;
    const solarConstant = 1361 * (1 + 0.033 * Math.cos(((2 * Math.PI * doy) / 365)));

    // Clear-sky DNI (Meinel elevation-adjusted)
    const altitudeKm = Math.max(0, elevationMeters) / 1000;
    const a = 0.14 * altitudeKm;
    const transmittance = (1 - a) * Math.pow(0.7, Math.pow(airMass, 0.678)) + a;
    clearSkyDni = Math.max(0, solarConstant * Math.min(0.86, transmittance));
    clearSkyDhi = Math.max(0, 0.1 * clearSkyDni * Math.sin(altitude * DEG2RAD));
    clearSkyGhi = Math.max(0, clearSkyDni * Math.sin(altitude * DEG2RAD) + clearSkyDhi);
  }

  // Shadow geometry
  const shadowRatio = altitude > 0.5 ? 1 / Math.tan(altitude * DEG2RAD) : null;
  const shadowAzimuth = (azimuth + 180) % 360;

  // Solar phase classification (FR / EN)
  let solarPhase: string = lang === 'en' ? 'Night' : 'Nuit';
  if (altitude >= 6) solarPhase = lang === 'en' ? 'Daylight' : 'Jour';
  else if (altitude >= -0.833) solarPhase = lang === 'en' ? 'Golden Hour' : 'Heure dorée';
  else if (altitude >= -6) solarPhase = lang === 'en' ? 'Civil Twilight' : 'Crépuscule civil';
  else if (altitude >= -12) solarPhase = lang === 'en' ? 'Nautical Twilight' : 'Crépuscule nautique';
  else if (altitude >= -18)
    solarPhase = lang === 'en' ? 'Astronomical Twilight' : 'Crépuscule astronomique';

  return {
    altitude,
    trueAltitude,
    azimuth,
    zenith,
    compassDirection: azimuthToCompass(azimuth, lang),
    declination,
    rightAscension,
    hourAngle,
    equationOfTimeMinutes: eqOfTime,
    trueSolarTimeMinutes,
    julianDay: jd,
    airMass,
    clearSkyDni,
    clearSkyGhi,
    clearSkyDhi,
    shadowRatio,
    shadowAzimuth,
    solarPhase,
  };
}

/**
 * Adjusts clear-sky GHI using real-time cloud cover percentage (Kasten & Czeplak model).
 */
export function computeCloudAdjustedGhi(clearSkyGhi: number, cloudCoverPercent?: number): number {
  if (cloudCoverPercent === undefined || !Number.isFinite(cloudCoverPercent)) {
    return clearSkyGhi;
  }
  const n = Math.max(0, Math.min(1, cloudCoverPercent / 100));
  return clearSkyGhi * (1 - 0.75 * Math.pow(n, 3.4));
}

/**
 * Computes a 24-hour trajectory sampled every `stepMinutes` (default 10m).
 */
export function computeDailyTrajectory(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  elevationMeters = 0,
  stepMinutes = 10
): TrajectoryPoint[] {
  const points: TrajectoryPoint[] = [];
  for (let m = 0; m <= 1440; m += stepMinutes) {
    const epochMs = localDateAndMinutesToEpochMs(dateIso, m, offsetSeconds);
    const pos = computeSolarPosition(epochMs, lat, lng, elevationMeters);
    points.push({
      minutesLocal: m,
      altitude: pos.altitude,
      azimuth: pos.azimuth,
      ghi: pos.clearSkyGhi,
      dni: pos.clearSkyDni,
    });
  }
  return points;
}

/**
 * Helper to find exact crossing of solar true/apparent altitude threshold via bisection.
 */
function findThresholdCrossing(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  thresholdDeg: number,
  startMin: number,
  endMin: number,
  rising: boolean
): SunEvent {
  const step = 12;
  let prevM = startMin;
  let prevAlt = computeSolarPosition(
    localDateAndMinutesToEpochMs(dateIso, prevM, offsetSeconds),
    lat,
    lng
  ).trueAltitude;

  for (let m = startMin + step; m <= endMin; m += step) {
    const alt = computeSolarPosition(
      localDateAndMinutesToEpochMs(dateIso, m, offsetSeconds),
      lat,
      lng
    ).trueAltitude;
    const crossed = rising
      ? prevAlt <= thresholdDeg && alt >= thresholdDeg
      : prevAlt >= thresholdDeg && alt <= thresholdDeg;

    if (crossed) {
      let lo = prevM;
      let hi = m;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        const midAlt = computeSolarPosition(
          localDateAndMinutesToEpochMs(dateIso, mid, offsetSeconds),
          lat,
          lng
        ).trueAltitude;
        if ((rising && midAlt < thresholdDeg) || (!rising && midAlt > thresholdDeg)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const exactMin = (lo + hi) / 2;
      const pos = computeSolarPosition(
        localDateAndMinutesToEpochMs(dateIso, exactMin, offsetSeconds),
        lat,
        lng
      );
      return { minutesLocal: exactMin, azimuth: pos.azimuth };
    }
    prevM = m;
    prevAlt = alt;
  }

  return { minutesLocal: null, azimuth: null };
}

function findDayLengthMinutes(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number
): { noonMin: number; noonAlt: number; noonAz: number; sunrise: SunEvent; sunset: SunEvent; dayLength: number } {
  // Coarse scan to find solar noon peak
  let bestMin = 720;
  let bestAlt = -999;
  for (let m = 0; m <= 1440; m += 15) {
    const pos = computeSolarPosition(
      localDateAndMinutesToEpochMs(dateIso, m, offsetSeconds),
      lat,
      lng
    );
    if (pos.altitude > bestAlt) {
      bestAlt = pos.altitude;
      bestMin = m;
    }
  }
  // Refine noon to ~0.1 min
  let lo = Math.max(0, bestMin - 20);
  let hi = Math.min(1440, bestMin + 20);
  for (let i = 0; i < 12; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const a1 = computeSolarPosition(localDateAndMinutesToEpochMs(dateIso, m1, offsetSeconds), lat, lng).altitude;
    const a2 = computeSolarPosition(localDateAndMinutesToEpochMs(dateIso, m2, offsetSeconds), lat, lng).altitude;
    if (a1 < a2) lo = m1;
    else hi = m2;
  }
  const noonMin = (lo + hi) / 2;
  const noonPos = computeSolarPosition(localDateAndMinutesToEpochMs(dateIso, noonMin, offsetSeconds), lat, lng);

  // Standard sunrise/sunset geometric center altitude = -0.833 deg (refraction + solar radius)
  const sunrise = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -0.833, 0, noonMin, true);
  const sunset = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -0.833, noonMin, 1440, false);

  let dayLength = 0;
  if (sunrise.minutesLocal !== null && sunset.minutesLocal !== null) {
    dayLength = Math.max(0, sunset.minutesLocal - sunrise.minutesLocal);
  } else if (noonPos.trueAltitude > -0.833) {
    dayLength = 1440; // Polar day
  }

  return {
    noonMin,
    noonAlt: noonPos.altitude,
    noonAz: noonPos.azimuth,
    sunrise,
    sunset,
    dayLength,
  };
}

/**
 * Computes full daily twilight, golden hour, sunrise/sunset, solar noon, and clear-sky insolation.
 */
export function computeDailySolarSchedule(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  elevationMeters = 0
): DailySolarSchedule {
  const core = findDayLengthMinutes(dateIso, offsetSeconds, lat, lng);

  // Previous day for daylight delta
  const prevEpoch = localDateAndMinutesToEpochMs(dateIso, 720, offsetSeconds) - 86400000;
  const prevIso = epochMsToLocalParts(prevEpoch, offsetSeconds).dateIso;
  const prevCore = findDayLengthMinutes(prevIso, offsetSeconds, lat, lng);

  const astronomicalDawn = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -18, 0, core.noonMin, true);
  const nauticalDawn = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -12, 0, core.noonMin, true);
  const civilDawn = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -6, 0, core.noonMin, true);
  const goldenHourEndAm = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, 6, 0, core.noonMin, true);

  const goldenHourStartPm = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, 6, core.noonMin, 1440, false);
  const civilDusk = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -6, core.noonMin, 1440, false);
  const nauticalDusk = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -12, core.noonMin, 1440, false);
  const astronomicalDusk = findThresholdCrossing(dateIso, offsetSeconds, lat, lng, -18, core.noonMin, 1440, false);

  // Integrate clear-sky GHI across the day (kWh/m^2/day)
  let sumGhiWh = 0;
  const step = 15;
  for (let m = 0; m < 1440; m += step) {
    const pos = computeSolarPosition(
      localDateAndMinutesToEpochMs(dateIso, m + step / 2, offsetSeconds),
      lat,
      lng,
      elevationMeters
    );
    sumGhiWh += pos.clearSkyGhi * (step / 60);
  }

  return {
    astronomicalDawn,
    nauticalDawn,
    civilDawn,
    sunrise: core.sunrise,
    goldenHourEndAm,
    solarNoon: {
      minutesLocal: core.noonMin,
      altitude: core.noonAlt,
      azimuth: core.noonAz,
    },
    goldenHourStartPm,
    sunset: core.sunset,
    civilDusk,
    nauticalDusk,
    astronomicalDusk,
    dayLengthMinutes: core.dayLength,
    dayLengthDeltaSeconds: Math.round((core.dayLength - prevCore.dayLength) * 60),
    dailyClearSkyInsolationKwhM2: sumGhiWh / 1000,
  };
}

/**
 * Computes the annual Analemma (sun's figure-8 position at the chosen local clock time every 7 days).
 */
export function computeAnalemma(
  year: number,
  minutesLocal: number,
  offsetSeconds: number,
  lat: number,
  lng: number
): AnalemmaPoint[] {
  const points: AnalemmaPoint[] = [];
  for (let doy = 1; doy <= 365; doy += 5) {
    const baseDate = new Date(Date.UTC(year, 0, doy));
    const dateIso = `${baseDate.getUTCFullYear()}-${String(baseDate.getUTCMonth() + 1).padStart(2, '0')}-${String(
      baseDate.getUTCDate()
    ).padStart(2, '0')}`;
    const epochMs = localDateAndMinutesToEpochMs(dateIso, minutesLocal, offsetSeconds);
    const pos = computeSolarPosition(epochMs, lat, lng);
    points.push({
      dayOfYear: doy,
      month: baseDate.getUTCMonth() + 1,
      altitude: pos.altitude,
      azimuth: pos.azimuth,
    });
  }
  return points;
}

/**
 * Calculates destination lat/lng given start point, bearing (degrees), and distance (meters).
 * Useful for drawing accurate geodesic solar rays and shadow vectors on Satellite Maps.
 */
export function destinationPoint(
  lat: number,
  lng: number,
  bearingDeg: number,
  distanceMeters: number
): { lat: number; lng: number } {
  const R = 6371000;
  const brng = bearingDeg * DEG2RAD;
  const lat1 = lat * DEG2RAD;
  const lng1 = lng * DEG2RAD;
  const dR = distanceMeters / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
      Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: lat2 * RAD2DEG,
    lng: ((lng2 * RAD2DEG + 540) % 360) - 180,
  };
}
