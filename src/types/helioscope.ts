export type ActiveSection = 'ar' | 'prayer' | 'satellite' | 'ephemeris' | 'environment';

export interface GeoLocation {
  lat: number;
  lng: number;
  name: string;
  elevationMeters?: number;
}

export interface TimeZoneInfo {
  timeZoneId: string;
  timeZoneName: string;
  offsetSeconds: number;
  source: 'api' | 'estimated';
}

export interface SolarPosition {
  altitude: number; // apparent degrees (with atmospheric refraction)
  trueAltitude: number; // geometric degrees (without refraction)
  azimuth: number; // degrees clockwise from True North (0..360)
  zenith: number; // degrees from vertical (90 - altitude)
  compassDirection: string; // 16-point cardinal (e.g., SSW)
  declination: number; // degrees
  rightAscension: number; // degrees (0..360)
  hourAngle: number; // degrees (-180..+180)
  equationOfTimeMinutes: number; // minutes
  trueSolarTimeMinutes: number; // minutes since solar midnight (0..1440)
  julianDay: number;
  airMass: number | null; // null if sun below horizon
  clearSkyDni: number; // Direct Normal Irradiance (W/m^2)
  clearSkyGhi: number; // Global Horizontal Irradiance (W/m^2)
  clearSkyDhi: number; // Diffuse Horizontal Irradiance (W/m^2)
  shadowRatio: number | null; // meters of shadow per 1m vertical height (null if sun <= 0)
  shadowAzimuth: number; // degrees (opposite of sun azimuth)
  solarPhase:
    | 'Daylight'
    | 'Golden Hour'
    | 'Civil Twilight'
    | 'Nautical Twilight'
    | 'Astronomical Twilight'
    | 'Night';
}

export interface SunEvent {
  minutesLocal: number | null;
  azimuth: number | null;
}

export interface DailySolarSchedule {
  astronomicalDawn: SunEvent;
  nauticalDawn: SunEvent;
  civilDawn: SunEvent;
  sunrise: SunEvent;
  goldenHourEndAm: SunEvent;
  solarNoon: {
    minutesLocal: number;
    altitude: number;
    azimuth: number;
  };
  goldenHourStartPm: SunEvent;
  sunset: SunEvent;
  civilDusk: SunEvent;
  nauticalDusk: SunEvent;
  astronomicalDusk: SunEvent;
  dayLengthMinutes: number;
  dayLengthDeltaSeconds: number;
  dailyClearSkyInsolationKwhM2: number;
}

export interface TrajectoryPoint {
  minutesLocal: number;
  altitude: number;
  azimuth: number;
  ghi: number;
  dni: number;
}

export interface AnalemmaPoint {
  dayOfYear: number;
  month: number;
  altitude: number;
  azimuth: number;
}

// Open-Meteo Geocoding result
export interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  country?: string;
  admin1?: string;
  timezone?: string;
}

// Open-Meteo Weather & Satellite Solar Radiation
export interface OpenMeteoEnvironmentData {
  elevation?: number;
  timezone?: string;
  timezone_abbreviation?: string;
  utc_offset_seconds?: number;
  current?: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    apparent_temperature: number;
    dew_point_2m: number;
    cloud_cover: number;
    surface_pressure: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    weather_code: number;
    is_day: number;
    shortwave_radiation: number;
    direct_radiation: number;
    direct_normal_irradiance: number;
    diffuse_radiation: number;
    terrestrial_radiation: number;
  };
  daily?: {
    time: string[];
    shortwave_radiation_sum: number[]; // MJ/m^2/day
    sunshine_duration: number[]; // seconds/day
    uv_index_max: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
  };
}

// Open-Meteo Air Quality & Aerosol Telemetry
export interface OpenMeteoAirQualityData {
  current?: {
    time: string;
    european_aqi?: number;
    us_aqi?: number;
    pm10?: number;
    pm2_5?: number;
    carbon_monoxide?: number;
    nitrogen_dioxide?: number;
    sulphur_dioxide?: number;
    ozone?: number;
    aerosol_optical_depth?: number;
    dust?: number;
    uv_index?: number;
    uv_index_clear_sky?: number;
  };
}

// NASA POWER 30-Year Satellite Solar Climatology
export interface NasaPowerSolarData {
  annualAllSkyKwhM2Day: number;
  annualClearSkyKwhM2Day: number;
  annualClearnessIndex: number; // Kt (0..1)
  annualMeanTempC: number;
  monthly: Array<{
    month: string;
    allSkyKwhM2Day: number;
    clearSkyKwhM2Day: number;
    clearnessIndex: number;
    tempC: number;
  }>;
}

// Islamic Prayer Times & Astronomical Shifting Types
export type PrayerMethodId =
  | 'MWL'
  | 'ISNA'
  | 'EGYPT'
  | 'UMM_AL_QURA'
  | 'KARACHI'
  | 'UOIF'
  | 'SINGAPORE';

export type AsrJuristicMethod = 'STANDARD' | 'HANAFI';

export type HighLatitudeRule = 'ANGLE_BASED' | 'ONE_SEVENTH' | 'MIDDLE_OF_NIGHT';

export interface PrayerMethodConfig {
  id: PrayerMethodId;
  name: string;
  shortName: string;
  region: string;
  fajrAngle: number;
  ishaAngle?: number;
  ishaFixedMinutesAfterMaghrib?: number;
}

export type PrayerName = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface PrayerEventTime {
  id: PrayerName;
  label: string;
  arabic: string;
  minutesLocal: number | null;
  azimuth: number | null;
  altitudeTriggerDeg: number | null;
  astronomicalBasis: string;
  deltaTomorrowSeconds: number | null; // shift from today to tomorrow
  highLatAdjusted: boolean;
}

export interface DailyPrayerSchedule {
  dateIso: string;
  dayOfYear: number;
  declinationDeg: number;
  equationOfTimeMin: number;
  solarNoonMinutes: number;
  asrAltitudeDeg: number;
  noonShadowRatio: number;
  asrShadowRatio: number;
  prayers: Record<PrayerName, PrayerEventTime>;
  nightDurationMinutes: number;
  daylightDurationMinutes: number;
  qiblaBearingDeg: number;
  qiblaDistanceKm: number;
}

export interface AnnualPrayerPoint {
  dayOfYear: number;
  dateIso: string;
  monthIndex: number;
  declinationDeg: number;
  equationOfTimeMin: number;
  fajr: number | null;
  sunrise: number | null;
  dhuhr: number;
  asr: number | null;
  maghrib: number | null;
  isha: number | null;
}

export interface AnnualPrayerSwingSummary {
  prayer: PrayerName;
  label: string;
  earliestMinutes: number | null;
  earliestDate: string;
  latestMinutes: number | null;
  latestDate: string;
  totalSwingMinutes: number;
}
