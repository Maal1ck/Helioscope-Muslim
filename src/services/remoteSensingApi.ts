import type {
  GeocodingResult,
  Language,
  NasaPowerSolarData,
  OpenMeteoAirQualityData,
  OpenMeteoEnvironmentData,
} from '../types/helioscope';

export interface ApiFetchResult<T> {
  data: T | null;
  status: 'ok' | 'not_found' | 'error';
  message?: string;
}

const MONTH_KEYS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export const MONTH_LABELS_BY_LANG: Record<Language, string[]> = {
  fr: ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

export async function searchLocationsOpenMeteo(
  query: string,
  signal?: AbortSignal,
  lang: Language = 'fr'
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}&lang=${lang}`, { signal });
  if (!res.ok) {
    throw new Error(lang === 'en' ? `Geocoding error (${res.status})` : `Erreur de géocodage (${res.status})`);
  }
  const json = await res.json();
  return Array.isArray(json?.results) ? (json.results as GeocodingResult[]) : [];
}

export async function fetchOpenMeteoEnvironment(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ApiFetchResult<OpenMeteoEnvironmentData>> {
  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(5),
      lng: lng.toFixed(5),
    });
    const res = await fetch(`/api/environment?${params.toString()}`, { signal });
    const json = await res.json();
    if (!res.ok || !json?.current) {
      return {
        data: null,
        status: 'error',
        message: json?.error,
      };
    }
    return { data: json as OpenMeteoEnvironmentData, status: 'ok' };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { data: null, status: 'error', message: 'Aborted' };
    }
    return {
      data: null,
      status: 'error',
    };
  }
}

export async function fetchOpenMeteoAirQuality(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ApiFetchResult<OpenMeteoAirQualityData>> {
  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(5),
      lng: lng.toFixed(5),
    });
    const res = await fetch(`/api/air-quality?${params.toString()}`, { signal });
    const json = await res.json();
    if (!res.ok || !json?.current) {
      return {
        data: null,
        status: 'error',
        message: json?.error,
      };
    }
    return { data: json as OpenMeteoAirQualityData, status: 'ok' };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { data: null, status: 'error', message: 'Aborted' };
    }
    return {
      data: null,
      status: 'error',
    };
  }
}

export async function fetchNasaPowerSolarClimatology(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<ApiFetchResult<NasaPowerSolarData>> {
  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(4),
      lng: lng.toFixed(4),
    });
    const res = await fetch(`/api/solar-climatology?${params.toString()}`, { signal });
    const json = await res.json();
    const param = json?.properties?.parameter;

    if (!res.ok || !param?.ALLSKY_SFC_SW_DWN) {
      return {
        data: null,
        status: 'error',
        message: json?.error,
      };
    }

    const allSky = param.ALLSKY_SFC_SW_DWN as Record<string, number>;
    const clearSky = (param.CLRSKY_SFC_SW_DWN ?? {}) as Record<string, number>;
    const kt = (param.ALLSKY_KT ?? {}) as Record<string, number>;
    const t2m = (param.T2M ?? {}) as Record<string, number>;

    const sanitize = (v: number | undefined, fallback = 0) =>
      typeof v === 'number' && Number.isFinite(v) && v > -900 ? v : fallback;

    const monthly = MONTH_KEYS.map((m) => ({
      month: m,
      allSkyKwhM2Day: sanitize(allSky[m], 0),
      clearSkyKwhM2Day: sanitize(clearSky[m], 0),
      clearnessIndex: sanitize(kt[m], 0.55),
      tempC: sanitize(t2m[m], 15),
    }));

    return {
      status: 'ok',
      data: {
        annualAllSkyKwhM2Day: sanitize(allSky.ANN, 4.5),
        annualClearSkyKwhM2Day: sanitize(clearSky.ANN, 6.0),
        annualClearnessIndex: sanitize(kt.ANN, 0.55),
        annualMeanTempC: sanitize(t2m.ANN, 15),
        monthly,
      },
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { data: null, status: 'error', message: 'Aborted' };
    }
    return {
      data: null,
      status: 'error',
    };
  }
}

export function describeWmoWeatherCode(code?: number, lang: Language = 'fr'): string {
  const en = lang === 'en';
  if (code === undefined) return en ? 'Observing' : 'Observation en cours';
  if (code === 0) return en ? 'Clear Sky' : 'Ciel dégagé';
  if (code === 1) return en ? 'Mainly Clear' : 'Majoritairement dégagé';
  if (code === 2) return en ? 'Partly Cloudy' : 'Partiellement nuageux';
  if (code === 3) return en ? 'Overcast' : 'Couvert';
  if (code === 45 || code === 48) return en ? 'Fog / Mist' : 'Brouillard / Brume';
  if (code >= 51 && code <= 57) return en ? 'Drizzle' : 'Bruine';
  if (code >= 61 && code <= 67) return en ? 'Rain' : 'Pluie';
  if (code >= 71 && code <= 77) return en ? 'Snow' : 'Neige';
  if (code >= 80 && code <= 82) return en ? 'Rain Showers' : 'Averses';
  if (code >= 85 && code <= 86) return en ? 'Snow Showers' : 'Averses de neige';
  if (code >= 95) return en ? 'Thunderstorm' : 'Orage';
  return en ? 'Variable Sky' : 'Ciel variable';
}
