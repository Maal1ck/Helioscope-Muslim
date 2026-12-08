import type {
  AnnualPrayerPoint,
  AnnualPrayerSwingSummary,
  AsrJuristicMethod,
  DailyPrayerSchedule,
  HighLatitudeRule,
  Language,
  PrayerEventTime,
  PrayerMethodConfig,
  PrayerMethodId,
  PrayerName,
} from '../types/helioscope';
import {
  computeDailySolarSchedule,
  computeSolarPosition,
  epochMsToLocalParts,
  localDateAndMinutesToEpochMs,
} from './solarMath';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Kaaba coordinates in Makkah, Saudi Arabia
export const KAABA_LAT = 21.422487;
export const KAABA_LNG = 39.826206;

export const PRAYER_METHODS: Record<PrayerMethodId, PrayerMethodConfig> = {
  UOIF: {
    id: 'UOIF',
    name: 'Union des Organisations Islamiques de France',
    shortName: 'UOIF (12° / 12°)',
    region: 'France & Europe (hautes latitudes)',
    fajrAngle: 12,
    ishaAngle: 12,
  },
  MWL: {
    id: 'MWL',
    name: 'Ligue Islamique Mondiale (MWL)',
    shortName: 'MWL (18° / 17°)',
    region: 'Standard international, Europe, Afrique',
    fajrAngle: 18,
    ishaAngle: 17,
  },
  ISNA: {
    id: 'ISNA',
    name: 'Islamic Society of North America (ISNA)',
    shortName: 'ISNA (15° / 15°)',
    region: 'Amérique du Nord',
    fajrAngle: 15,
    ishaAngle: 15,
  },
  EGYPT: {
    id: 'EGYPT',
    name: 'Autorité Générale Égyptienne de Topographie',
    shortName: 'Égypte (19,5° / 17,5°)',
    region: 'Afrique, Moyen-Orient, Levant',
    fajrAngle: 19.5,
    ishaAngle: 17.5,
  },
  UMM_AL_QURA: {
    id: 'UMM_AL_QURA',
    name: 'Université Oumm al-Qoura (La Mecque)',
    shortName: 'La Mecque (18,5° / +90 min)',
    region: 'Péninsule arabique',
    fajrAngle: 18.5,
    ishaFixedMinutesAfterMaghrib: 90,
  },
  KARACHI: {
    id: 'KARACHI',
    name: 'Université des Sciences Islamiques de Karachi',
    shortName: 'Karachi (18° / 18°)',
    region: 'Asie du Sud',
    fajrAngle: 18,
    ishaAngle: 18,
  },
  SINGAPORE: {
    id: 'SINGAPORE',
    name: 'MUIS Singapour / JAKIM',
    shortName: 'MUIS (20° / 18°)',
    region: 'Asie du Sud-Est',
    fajrAngle: 20,
    ishaAngle: 18,
  },
};

export const PRAYER_METHODS_EN: Record<PrayerMethodId, PrayerMethodConfig> = {
  UOIF: {
    id: 'UOIF',
    name: 'Union of Islamic Organizations of France',
    shortName: 'UOIF (12° / 12°)',
    region: 'France & Europe (high latitudes)',
    fajrAngle: 12,
    ishaAngle: 12,
  },
  MWL: {
    id: 'MWL',
    name: 'Muslim World League (MWL)',
    shortName: 'MWL (18° / 17°)',
    region: 'Global standard, Europe, Africa',
    fajrAngle: 18,
    ishaAngle: 17,
  },
  ISNA: {
    id: 'ISNA',
    name: 'Islamic Society of North America (ISNA)',
    shortName: 'ISNA (15° / 15°)',
    region: 'North America',
    fajrAngle: 15,
    ishaAngle: 15,
  },
  EGYPT: {
    id: 'EGYPT',
    name: 'Egyptian General Authority of Survey',
    shortName: 'Egypt (19.5° / 17.5°)',
    region: 'Africa, Middle East, Levant',
    fajrAngle: 19.5,
    ishaAngle: 17.5,
  },
  UMM_AL_QURA: {
    id: 'UMM_AL_QURA',
    name: 'Umm al-Qura University (Makkah)',
    shortName: 'Makkah (18.5° / +90 min)',
    region: 'Arabian Peninsula',
    fajrAngle: 18.5,
    ishaFixedMinutesAfterMaghrib: 90,
  },
  KARACHI: {
    id: 'KARACHI',
    name: 'University of Islamic Sciences, Karachi',
    shortName: 'Karachi (18° / 18°)',
    region: 'South Asia',
    fajrAngle: 18,
    ishaAngle: 18,
  },
  SINGAPORE: {
    id: 'SINGAPORE',
    name: 'MUIS Singapore / JAKIM',
    shortName: 'MUIS (20° / 18°)',
    region: 'Southeast Asia',
    fajrAngle: 20,
    ishaAngle: 18,
  },
};

export function getPrayerMethods(lang: Language = 'fr'): Record<PrayerMethodId, PrayerMethodConfig> {
  return lang === 'en' ? PRAYER_METHODS_EN : PRAYER_METHODS;
}

/**
 * Computes the great-circle Qibla bearing (clockwise from True North, 0..360°)
 * and spherical surface distance (km) from any Earth coordinate to the Kaaba.
 */
export function computeQibla(lat: number, lng: number): { bearingDeg: number; distanceKm: number } {
  const phi1 = lat * DEG2RAD;
  const phi2 = KAABA_LAT * DEG2RAD;
  const dLambda = (KAABA_LNG - lng) * DEG2RAD;

  const y = Math.sin(dLambda);
  const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dLambda);
  const bearingDeg = ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360;

  // Haversine great-circle distance
  const dPhi = phi2 - phi1;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceKm = 6371.0088 * c;

  return { bearingDeg, distanceKm };
}

/**
 * Finds the exact local minute when the Sun crosses a specific geometric altitude threshold.
 */
function solveAltitudeCrossing(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  targetTrueAltitudeDeg: number,
  startMin: number,
  endMin: number,
  rising: boolean
): { minutesLocal: number | null; azimuth: number | null } {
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
      ? prevAlt <= targetTrueAltitudeDeg && alt >= targetTrueAltitudeDeg
      : prevAlt >= targetTrueAltitudeDeg && alt <= targetTrueAltitudeDeg;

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
        if ((rising && midAlt < targetTrueAltitudeDeg) || (!rising && midAlt > targetTrueAltitudeDeg)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const exact = (lo + hi) / 2;
      const pos = computeSolarPosition(
        localDateAndMinutesToEpochMs(dateIso, exact, offsetSeconds),
        lat,
        lng
      );
      return { minutesLocal: exact, azimuth: pos.azimuth };
    }
    prevM = m;
    prevAlt = alt;
  }

  return { minutesLocal: null, azimuth: null };
}

interface RawPrayerTimes {
  dateIso: string;
  dayOfYear: number;
  declinationDeg: number;
  equationOfTimeMin: number;
  solarNoonMinutes: number;
  noonAzimuth: number;
  asrAltitudeDeg: number;
  noonShadowRatio: number;
  asrShadowRatio: number;
  daylightDurationMinutes: number;
  nightDurationMinutes: number;
  times: Record<
    PrayerName,
    { minutesLocal: number | null; azimuth: number | null; highLatAdjusted: boolean }
  >;
}

function computeRawDailyPrayers(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  methodId: PrayerMethodId,
  asrMethod: AsrJuristicMethod,
  highLatRule: HighLatitudeRule
): RawPrayerTimes {
  const method = PRAYER_METHODS[methodId];
  const solarSched = computeDailySolarSchedule(dateIso, offsetSeconds, lat, lng);
  const noonMin = solarSched.solarNoon.minutesLocal;
  const noonEpoch = localDateAndMinutesToEpochMs(dateIso, noonMin, offsetSeconds);
  const noonPos = computeSolarPosition(noonEpoch, lat, lng);

  const [y, m, d] = dateIso.split('-').map(Number);
  const startOfYear = Date.UTC(y, 0, 1);
  const dayOfYear = Math.floor((Date.UTC(y, m - 1, d) - startOfYear) / 86400000) + 1;

  const sunriseMin = solarSched.sunrise.minutesLocal;
  const sunsetMin = solarSched.sunset.minutesLocal;
  const daylightDurationMinutes = solarSched.dayLengthMinutes;
  const nightDurationMinutes = Math.max(0, 1440 - daylightDurationMinutes);

  // Dhuhr starts shortly after true astronomical meridian transit (Zawal + 1 min safety margin)
  const dhuhrMin = noonMin + 1;

  // Asr geometric shadow rule: shadow = shadowFactor * objectHeight + solarNoonShadow
  // cot(asrAlt) = shadowFactor + tan(|lat - declination|)
  const shadowFactor = asrMethod === 'HANAFI' ? 2 : 1;
  const noonZenithDiffRad = Math.abs(lat - noonPos.declination) * DEG2RAD;
  const noonShadowRatio = Math.tan(Math.min(89.5 * DEG2RAD, noonZenithDiffRad));
  const asrShadowRatio = shadowFactor + noonShadowRatio;
  const asrAltitudeDeg = Math.atan(1 / asrShadowRatio) * RAD2DEG;

  const asrSolved = solveAltitudeCrossing(
    dateIso,
    offsetSeconds,
    lat,
    lng,
    asrAltitudeDeg,
    noonMin,
    sunsetMin ?? 1440,
    false
  );

  // Fajr (Sun below eastern horizon by fajrAngle)
  let fajrSolved = solveAltitudeCrossing(
    dateIso,
    offsetSeconds,
    lat,
    lng,
    -method.fajrAngle,
    0,
    sunriseMin ?? noonMin,
    true
  );
  let fajrHighLat = false;

  // Isha (Sun below western horizon by ishaAngle or fixed minutes after Maghrib)
  let ishaSolved: { minutesLocal: number | null; azimuth: number | null } = {
    minutesLocal: null,
    azimuth: null,
  };
  let ishaHighLat = false;

  if (method.ishaFixedMinutesAfterMaghrib !== undefined) {
    if (sunsetMin !== null) {
      const mIsha = (sunsetMin + method.ishaFixedMinutesAfterMaghrib) % 1440;
      const posIsha = computeSolarPosition(
        localDateAndMinutesToEpochMs(dateIso, mIsha, offsetSeconds),
        lat,
        lng
      );
      ishaSolved = { minutesLocal: mIsha, azimuth: posIsha.azimuth };
    }
  } else if (method.ishaAngle !== undefined) {
    ishaSolved = solveAltitudeCrossing(
      dateIso,
      offsetSeconds,
      lat,
      lng,
      -method.ishaAngle,
      sunsetMin ?? noonMin,
      1440,
      false
    );
  }

  // High-latitude fallback when sun never dips to -18° / -17° during summer white nights
  if (sunriseMin !== null && sunsetMin !== null && nightDurationMinutes > 0) {
    const nightFraction = (angle: number): number => {
      if (highLatRule === 'MIDDLE_OF_NIGHT') return 0.5;
      if (highLatRule === 'ONE_SEVENTH') return 1 / 7;
      return angle / 60; // Angle-based method
    };

    if (fajrSolved.minutesLocal === null) {
      const portion = nightDurationMinutes * nightFraction(method.fajrAngle);
      fajrSolved = {
        minutesLocal: ((sunriseMin - portion) % 1440 + 1440) % 1440,
        azimuth: null,
      };
      fajrHighLat = true;
    }

    if (ishaSolved.minutesLocal === null && method.ishaAngle !== undefined) {
      const portion = nightDurationMinutes * nightFraction(method.ishaAngle);
      ishaSolved = {
        minutesLocal: (sunsetMin + portion) % 1440,
        azimuth: null,
      };
      ishaHighLat = true;
    }
  }

  return {
    dateIso,
    dayOfYear,
    declinationDeg: noonPos.declination,
    equationOfTimeMin: noonPos.equationOfTimeMinutes,
    solarNoonMinutes: noonMin,
    noonAzimuth: solarSched.solarNoon.azimuth,
    asrAltitudeDeg,
    noonShadowRatio,
    asrShadowRatio,
    daylightDurationMinutes,
    nightDurationMinutes,
    times: {
      fajr: {
        minutesLocal: fajrSolved.minutesLocal,
        azimuth: fajrSolved.azimuth,
        highLatAdjusted: fajrHighLat,
      },
      sunrise: {
        minutesLocal: solarSched.sunrise.minutesLocal,
        azimuth: solarSched.sunrise.azimuth,
        highLatAdjusted: false,
      },
      dhuhr: {
        minutesLocal: dhuhrMin,
        azimuth: solarSched.solarNoon.azimuth,
        highLatAdjusted: false,
      },
      asr: {
        minutesLocal: asrSolved.minutesLocal,
        azimuth: asrSolved.azimuth,
        highLatAdjusted: false,
      },
      maghrib: {
        minutesLocal: solarSched.sunset.minutesLocal,
        azimuth: solarSched.sunset.azimuth,
        highLatAdjusted: false,
      },
      isha: {
        minutesLocal: ishaSolved.minutesLocal,
        azimuth: ishaSolved.azimuth,
        highLatAdjusted: ishaHighLat,
      },
    },
  };
}

/**
 * Computes full daily Islamic prayer schedule with tomorrow-vs-today shift deltas and Qibla vector.
 */
export function computeDailyPrayerSchedule(
  dateIso: string,
  offsetSeconds: number,
  lat: number,
  lng: number,
  methodId: PrayerMethodId,
  asrMethod: AsrJuristicMethod,
  highLatRule: HighLatitudeRule = 'ANGLE_BASED',
  lang: Language = 'fr'
): DailyPrayerSchedule {
  const method = getPrayerMethods(lang)[methodId];
  const today = computeRawDailyPrayers(
    dateIso,
    offsetSeconds,
    lat,
    lng,
    methodId,
    asrMethod,
    highLatRule
  );

  const tomorrowEpoch = localDateAndMinutesToEpochMs(dateIso, 720, offsetSeconds) + 86400000;
  const tomorrowIso = epochMsToLocalParts(tomorrowEpoch, offsetSeconds).dateIso;
  const tomorrow = computeRawDailyPrayers(
    tomorrowIso,
    offsetSeconds,
    lat,
    lng,
    methodId,
    asrMethod,
    highLatRule
  );

  const deltaSec = (key: PrayerName): number | null => {
    const a = today.times[key].minutesLocal;
    const b = tomorrow.times[key].minutesLocal;
    if (a === null || b === null) return null;
    let diff = (b - a) * 60;
    if (diff > 43200) diff -= 86400;
    if (diff < -43200) diff += 86400;
    return Math.round(diff);
  };

  const makeEvent = (
    id: PrayerName,
    label: string,
    arabic: string,
    altitudeTriggerDeg: number | null,
    astronomicalBasis: string
  ): PrayerEventTime => ({
    id,
    label,
    arabic,
    minutesLocal: today.times[id].minutesLocal,
    azimuth: today.times[id].azimuth,
    altitudeTriggerDeg,
    astronomicalBasis,
    deltaTomorrowSeconds: deltaSec(id),
    highLatAdjusted: today.times[id].highLatAdjusted,
  });

  const qibla = computeQibla(lat, lng);
  const isEn = lang === 'en';

  return {
    dateIso,
    dayOfYear: today.dayOfYear,
    declinationDeg: today.declinationDeg,
    equationOfTimeMin: today.equationOfTimeMin,
    solarNoonMinutes: today.solarNoonMinutes,
    asrAltitudeDeg: today.asrAltitudeDeg,
    noonShadowRatio: today.noonShadowRatio,
    asrShadowRatio: today.asrShadowRatio,
    daylightDurationMinutes: today.daylightDurationMinutes,
    nightDurationMinutes: today.nightDurationMinutes,
    qiblaBearingDeg: qibla.bearingDeg,
    qiblaDistanceKm: qibla.distanceKm,
    prayers: {
      fajr: makeEvent(
        'fajr',
        'Fajr',
        'الفجر',
        -method.fajrAngle,
        isEn
          ? `True Dawn: Sun at -${method.fajrAngle}° below eastern horizon`
          : `Aube vraie : Soleil à -${method.fajrAngle}° sous l'horizon est`
      ),
      sunrise: makeEvent(
        'sunrise',
        isEn ? 'Sunrise (Shuruq)' : 'Chourouk (Lever)',
        'الشروق',
        -0.833,
        isEn
          ? 'Upper solar limb crosses eastern horizon (-0.83°)'
          : "Le bord supérieur du Soleil franchit l'horizon est (-0,83°)"
      ),
      dhuhr: makeEvent(
        'dhuhr',
        'Dhuhr',
        'الظهر',
        null,
        isEn
          ? 'Solar meridian transit (Zawal) — shortest shadow of the day'
          : 'Passage au méridien (Zawal) — ombre minimale du jour'
      ),
      asr: makeEvent(
        'asr',
        'Asr',
        'العصر',
        today.asrAltitudeDeg,
        isEn
          ? `Shadow = ${asrMethod === 'HANAFI' ? '2×' : '1×'} object height + noon shadow (+${today.asrAltitudeDeg.toFixed(1)}°)`
          : `Ombre = ${asrMethod === 'HANAFI' ? '2×' : '1×'} la hauteur + ombre de midi (+${today.asrAltitudeDeg.toFixed(1)}°)`
      ),
      maghrib: makeEvent(
        'maghrib',
        'Maghrib',
        'المغرب',
        -0.833,
        isEn
          ? 'Upper solar limb disappears below western horizon (-0.83°)'
          : "Le bord supérieur du Soleil passe sous l'horizon ouest (-0,83°)"
      ),
      isha: makeEvent(
        'isha',
        isEn ? 'Isha' : 'Icha',
        'العشاء',
        method.ishaAngle ? -method.ishaAngle : null,
        method.ishaFixedMinutesAfterMaghrib
          ? isEn
            ? `Fixed +${method.ishaFixedMinutesAfterMaghrib} min after Maghrib (Umm al-Qura)`
            : `Fixé à +${method.ishaFixedMinutesAfterMaghrib} min après le Maghrib (Oumm al-Qoura)`
          : isEn
          ? `End of twilight: Sun at -${method.ishaAngle}° below western horizon`
          : `Fin du crépuscule : Soleil à -${method.ishaAngle}° sous l'horizon ouest`
      ),
    },
  };
}

/**
 * Computes sampled annual prayer shifting curves across the full 365-day orbital cycle
 * using standard (fixed) UTC offset so the pure astronomical shift is crystal clear without DST jumps.
 */
export function computeAnnualPrayerShiftCurve(
  year: number,
  offsetSeconds: number,
  lat: number,
  lng: number,
  methodId: PrayerMethodId,
  asrMethod: AsrJuristicMethod,
  highLatRule: HighLatitudeRule = 'ANGLE_BASED',
  stepDays = 5,
  lang: Language = 'fr'
): { points: AnnualPrayerPoint[]; swings: AnnualPrayerSwingSummary[] } {
  const points: AnnualPrayerPoint[] = [];

  for (let doy = 1; doy <= 365; doy += stepDays) {
    const dt = new Date(Date.UTC(year, 0, doy));
    const dateIso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
    const raw = computeRawDailyPrayers(
      dateIso,
      offsetSeconds,
      lat,
      lng,
      methodId,
      asrMethod,
      highLatRule
    );

    points.push({
      dayOfYear: doy,
      dateIso,
      monthIndex: dt.getUTCMonth(),
      declinationDeg: raw.declinationDeg,
      equationOfTimeMin: raw.equationOfTimeMin,
      fajr: raw.times.fajr.minutesLocal,
      sunrise: raw.times.sunrise.minutesLocal,
      dhuhr: raw.times.dhuhr.minutesLocal ?? raw.solarNoonMinutes,
      asr: raw.times.asr.minutesLocal,
      maghrib: raw.times.maghrib.minutesLocal,
      isha: raw.times.isha.minutesLocal,
    });
  }

  const prayerDefs: Array<{ key: PrayerName; label: string }> = [
    { key: 'fajr', label: 'Fajr' },
    { key: 'sunrise', label: lang === 'en' ? 'Sunrise' : 'Chourouk' },
    { key: 'dhuhr', label: 'Dhuhr' },
    { key: 'asr', label: 'Asr' },
    { key: 'maghrib', label: 'Maghrib' },
    { key: 'isha', label: lang === 'en' ? 'Isha' : 'Icha' },
  ];

  const swings: AnnualPrayerSwingSummary[] = prayerDefs.map(({ key, label }) => {
    let minVal: number | null = null;
    let maxVal: number | null = null;
    let minDate = '';
    let maxDate = '';

    for (const pt of points) {
      const rawVal = pt[key];
      if (rawVal === null) continue;
      // Handle post-midnight Isha cleanly by mapping values < 180 min as +1440 when tracking Isha
      const val = key === 'isha' && rawVal < 240 ? rawVal + 1440 : rawVal;
      if (minVal === null || val < minVal) {
        minVal = val;
        minDate = pt.dateIso;
      }
      if (maxVal === null || val > maxVal) {
        maxVal = val;
        maxDate = pt.dateIso;
      }
    }

    return {
      prayer: key,
      label,
      earliestMinutes: minVal !== null ? minVal % 1440 : null,
      earliestDate: minDate,
      latestMinutes: maxVal !== null ? maxVal % 1440 : null,
      latestDate: maxDate,
      totalSwingMinutes: minVal !== null && maxVal !== null ? Math.round(maxVal - minVal) : 0,
    };
  });

  return { points, swings };
}
