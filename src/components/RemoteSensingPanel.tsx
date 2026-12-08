import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { describeWmoWeatherCode, MONTH_LABELS_BY_LANG } from '../services/remoteSensingApi';
import type {
  DailySolarSchedule,
  Language,
  NasaPowerSolarData,
  OpenMeteoAirQualityData,
  OpenMeteoEnvironmentData,
  SolarPosition,
} from '../types/helioscope';
import { azimuthToCompass } from '../utils/solarMath';

interface RemoteSensingPanelProps {
  lang: Language;
  nasaSolar: NasaPowerSolarData | null;
  nasaStatus: 'idle' | 'loading' | 'ok' | 'error';
  nasaMessage?: string;
  envData: OpenMeteoEnvironmentData | null;
  envStatus: 'idle' | 'loading' | 'ok' | 'error';
  envMessage?: string;
  aqData: OpenMeteoAirQualityData | null;
  aqStatus: 'idle' | 'loading' | 'ok' | 'error';
  aqMessage?: string;
  solarPosition: SolarPosition;
  schedule: DailySolarSchedule;
  latitude: number;
  mode: 'solar' | 'environment';
  onRefresh: () => void;
}

function classifyUsAqi(aqi: number | undefined, lang: Language): { label: string; tone: string; symbol: string } {
  const isEn = lang === 'en';
  if (aqi === undefined) {
    return { label: isEn ? 'Unavailable' : 'Indisponible', tone: 'text-slate-400', symbol: '—' };
  }
  if (aqi <= 50) {
    return { label: isEn ? 'Good Air Quality' : 'Bonne qualité', tone: 'text-emerald-400', symbol: '●' };
  }
  if (aqi <= 100) {
    return { label: isEn ? 'Moderate' : 'Modérée', tone: 'text-amber-400', symbol: '▲' };
  }
  if (aqi <= 150) {
    return { label: isEn ? 'Sensitive Groups' : 'Groupes sensibles', tone: 'text-orange-400', symbol: '▲' };
  }
  return { label: isEn ? 'Unhealthy' : 'Malsaine', tone: 'text-rose-400', symbol: '✖' };
}

export const RemoteSensingPanel: React.FC<RemoteSensingPanelProps> = ({
  lang,
  nasaSolar,
  nasaStatus,
  nasaMessage,
  envData,
  envStatus,
  envMessage,
  aqData,
  aqStatus,
  aqMessage,
  solarPosition,
  schedule,
  latitude,
  mode,
  onRefresh,
}) => {
  const isEn = lang === 'en';
  const locale = isEn ? 'en-US' : 'fr-FR';

  // Interactive PV array sizing simulator (kW DC)
  const [arraySizeKw, setArraySizeKw] = useState<number>(6.0);
  const [performanceRatio, setPerformanceRatio] = useState<number>(0.8);

  if (mode === 'solar') {
    const avgKwhM2Day = nasaSolar?.annualAllSkyKwhM2Day ?? schedule.dailyClearSkyInsolationKwhM2 * 0.72;
    const annualSunHoursEquiv = avgKwhM2Day * 365;
    const annualPvYieldKwh = arraySizeKw * annualSunHoursEquiv * performanceRatio;
    const annualCo2OffsetTons = (annualPvYieldKwh * 0.42) / 1000;
    const optimalFixedTiltDeg = Math.min(60, Math.max(5, Math.round(Math.abs(latitude) * 0.87)));
    const optimalAzimuth =
      latitude >= 0
        ? isEn
          ? '180° (True South)'
          : '180° (Plein Sud)'
        : isEn
        ? '0° (True North)'
        : '0° (Plein Nord)';

    const maxMonthlyVal = nasaSolar
      ? Math.max(...nasaSolar.monthly.map((m) => Math.max(m.clearSkyKwhM2Day, m.allSkyKwhM2Day)), 1)
      : 8;

    return (
      <div className="space-y-6 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {isEn
                ? 'NASA POWER Satellite Solar Potential Analysis'
                : 'Analyse du potentiel solaire satellitaire NASA POWER'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {nasaSolar
                ? isEn
                  ? `30-year CERES / MERRA-2 satellite radiometry · Clearness index Kt ${(
                      nasaSolar.annualClearnessIndex * 100
                    ).toFixed(0)}% · Optimal tilt ${optimalFixedTiltDeg}° facing ${optimalAzimuth}`
                  : `Radiométrie satellite CERES / MERRA-2 sur 30 ans · Indice de clarté Kt ${(
                      nasaSolar.annualClearnessIndex * 100
                    ).toFixed(0)} % · Inclinaison optimale ${optimalFixedTiltDeg}° face ${optimalAzimuth}`
                : isEn
                ? 'Global satellite insolation & photovoltaic yield model'
                : 'Modèle mondial d’ensoleillement satellitaire et de rendement photovoltaïque'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#07090E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${nasaStatus === 'loading' ? 'animate-spin' : ''}`} />
            {isEn ? 'Refresh' : 'Actualiser'}
          </button>
        </div>

        {nasaStatus === 'loading' && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-24 animate-pulse border border-slate-800 bg-slate-900/60 p-4" />
            ))}
          </div>
        )}

        {nasaStatus !== 'loading' && (
          <>
            {nasaStatus === 'error' && nasaMessage && (
              <div className="border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                {nasaMessage}
              </div>
            )}

            {/* Primary Solar Potential KPI Strip */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">
                  {isEn ? 'Mean Daily Solar Flux' : 'Flux solaire quotidien moyen'}
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                  {avgKwhM2Day.toFixed(2)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    {isEn ? 'kWh/m²/d' : 'kWh/m²/j'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  {isEn ? 'Clear sky:' : 'Ciel clair :'}{' '}
                  {(nasaSolar?.annualClearSkyKwhM2Day ?? schedule.dailyClearSkyInsolationKwhM2).toFixed(2)}{' '}
                  {isEn ? 'kWh/m²/d' : 'kWh/m²/j'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">
                  {isEn ? 'Peak Sun Hours / Year' : 'Heures crêtes / an'}
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                  {Math.round(annualSunHoursEquiv).toLocaleString(locale)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    {isEn ? 'h/yr' : 'h/an'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  {isEn ? 'Opt. tilt:' : 'Inclinaison opt. :'} {optimalFixedTiltDeg}°{' '}
                  {latitude >= 0 ? (isEn ? 'South' : 'Sud') : isEn ? 'North' : 'Nord'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">
                  {isEn ? 'Estimated Annual Yield' : 'Production annuelle estimée'}
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-cyan-300">
                  {Math.round(annualPvYieldKwh).toLocaleString(locale)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    {isEn ? 'kWh/yr' : 'kWh/an'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  {Math.round(annualPvYieldKwh / 12).toLocaleString(locale)}{' '}
                  {isEn ? 'kWh/mo' : 'kWh/mois'} ({arraySizeKw.toFixed(1)} {isEn ? 'kWp' : 'kWc'})
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">
                  {isEn ? 'CO₂ Offset / Year' : 'CO₂ évité / an'}
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
                  {annualCo2OffsetTons.toFixed(2)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    {isEn ? 't CO₂/yr' : 't CO₂/an'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  PR {(performanceRatio * 100).toFixed(0)}% · ~{Math.round(arraySizeKw / 0.4)}{' '}
                  {isEn ? '× 400W panels' : 'panneaux de 400 W'}
                </div>
              </div>
            </div>

            {/* Interactive PV Array Size & Efficiency Simulator */}
            <div className="grid grid-cols-1 gap-4 border border-slate-800 bg-[#07090E] p-4 md:grid-cols-2">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pv-size-slider" className="text-slate-300">
                    {isEn ? 'Photovoltaic array capacity' : 'Puissance de l’installation photovoltaïque'}
                  </label>
                  <span className="font-mono tabular-nums text-amber-300">
                    {arraySizeKw.toFixed(1)} {isEn ? 'kWp' : 'kWc'} (~{Math.round(arraySizeKw * 5.2)} m²)
                  </span>
                </div>
                <input
                  id="pv-size-slider"
                  type="range"
                  min={1}
                  max={50}
                  step={0.5}
                  value={arraySizeKw}
                  onChange={(e) => setArraySizeKw(Number(e.target.value))}
                  className="helioscope-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pr-slider" className="text-slate-300">
                    {isEn ? 'Performance ratio (Inverter + Thermal)' : 'Ratio de performance (Onduleur + Thermique)'}
                  </label>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {(performanceRatio * 100).toFixed(0)} %
                  </span>
                </div>
                <input
                  id="pr-slider"
                  type="range"
                  min={0.65}
                  max={0.9}
                  step={0.01}
                  value={performanceRatio}
                  onChange={(e) => setPerformanceRatio(Number(e.target.value))}
                  className="helioscope-slider mt-2 w-full"
                />
              </div>
            </div>

            {/* Monthly NASA Satellite Irradiance Distribution */}
            {nasaSolar && nasaSolar.monthly.length === 12 && (
              <div>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-200">
                    {isEn
                      ? 'Monthly Satellite Solar Climatology (kWh/m²/day)'
                      : 'Climatologie mensuelle d’ensoleillement par satellite (kWh/m²/jour)'}
                  </span>
                  <div className="flex items-center gap-4 font-mono text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 bg-amber-500" />
                      {isEn ? 'All-sky (clouds included)' : 'Ciel réel (nuages inclus)'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 border border-cyan-400 bg-cyan-500/20" />
                      {isEn ? 'Clear-sky ceiling' : 'Plafond ciel clair'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 gap-2 border border-slate-800 bg-[#07090E] p-4 sm:grid-cols-12">
                  {nasaSolar.monthly.map((m, idx) => {
                    const monthLabel = MONTH_LABELS_BY_LANG[lang][idx] ?? m.month;
                    const clearPct = Math.round((m.clearSkyKwhM2Day / maxMonthlyVal) * 100);
                    const allPct = Math.round((m.allSkyKwhM2Day / maxMonthlyVal) * 100);
                    return (
                      <div key={m.month} className="flex flex-col items-center">
                        <div className="relative flex h-28 w-full items-end justify-center">
                          <div
                            className="absolute bottom-0 w-4/5 border border-cyan-400/50 bg-cyan-500/15"
                            style={{ height: `${clearPct}%` }}
                            title={`${monthLabel} ${isEn ? 'Clear sky:' : 'Ciel clair :'} ${m.clearSkyKwhM2Day.toFixed(2)} kWh/m²`}
                          />
                          <div
                            className="relative z-10 w-3/5 bg-amber-500/90"
                            style={{ height: `${allPct}%` }}
                            title={`${monthLabel} ${isEn ? 'All sky:' : 'Ciel réel :'} ${m.allSkyKwhM2Day.toFixed(2)} kWh/m² (Kt ${(
                              m.clearnessIndex * 100
                            ).toFixed(0)}%)`}
                          />
                        </div>
                        <span className="mt-1.5 font-mono text-[10px] text-slate-400">{monthLabel}</span>
                        <span className="font-mono text-[10px] tabular-nums text-amber-300">
                          {m.allSkyKwhM2Day.toFixed(1)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ENVIRONMENT MONITORING MODE (Open-Meteo Satellite Radiation + Weather + Air Quality / AOD)
  const curr = envData?.current;
  const aq = aqData?.current;
  const aqiMeta = classifyUsAqi(aq?.us_aqi, lang);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Real-Time Satellite Radiation & Atmospheric Telemetry */}
      <div className="flex flex-col justify-between space-y-5 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {isEn
                ? 'Real-Time Satellite Radiometry & Weather'
                : 'Radiométrie satellitaire et météo en temps réel'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {curr
                ? `${describeWmoWeatherCode(curr.weather_code, lang)} · ${
                    isEn ? 'Cloud cover' : 'Nébulosité'
                  } ${curr.cloud_cover}% · Open-Meteo`
                : isEn
                ? 'Live global, direct, and diffuse solar irradiance'
                : 'Flux solaire global, direct et diffus en direct'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#07090E] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
          >
            <RefreshCw className={`h-3 w-3 ${envStatus === 'loading' ? 'animate-spin' : ''}`} />
            {isEn ? 'Sync' : 'Synchro'}
          </button>
        </div>

        {envStatus === 'loading' && (
          <div className="grid grid-cols-2 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-20 animate-pulse border border-slate-800 bg-slate-900/60" />
            ))}
          </div>
        )}

        {envStatus === 'ok' && curr ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Global Irradiance (GHI)' : 'Irradiance globale (GHI)'}
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                {Math.round(curr.shortwave_radiation)}
                <span className="ml-1 text-xs font-normal text-slate-400">W/m²</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                DNI {Math.round(curr.direct_normal_irradiance)} W/m²
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Direct / Diffuse' : 'Direct / Diffus'}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-cyan-300">
                {Math.round(curr.direct_radiation)}
                <span className="mx-1 text-xs text-slate-500">/</span>
                {Math.round(curr.diffuse_radiation)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                W/m² · {isEn ? 'Clouds' : 'Nuages'} {curr.cloud_cover}%
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Air Temperature' : 'Température de l’air'}
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                {curr.temperature_2m.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-slate-400">°C</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                {isEn ? 'Dew point' : 'Rosée'} {curr.dew_point_2m.toFixed(1)}°C
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Relative Humidity' : 'Humidité relative'}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {curr.relative_humidity_2m}
                <span className="ml-1 text-xs font-normal text-slate-400">%</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                {isEn ? 'Feels like' : 'Ressenti'} {curr.apparent_temperature.toFixed(1)}°C
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Wind Vector' : 'Vecteur vent'}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {curr.wind_speed_10m.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-slate-400">km/h</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                {Math.round(curr.wind_direction_10m)}° {azimuthToCompass(curr.wind_direction_10m, lang)}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">
                {isEn ? 'Surface Pressure' : 'Pression au sol'}
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {Math.round(curr.surface_pressure)}
                <span className="ml-1 text-xs font-normal text-slate-400">hPa</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                {isEn ? 'Air mass' : 'Masse d’air'}{' '}
                {solarPosition.airMass !== null
                  ? solarPosition.airMass.toFixed(2)
                  : isEn
                  ? 'Night'
                  : 'Nuit'}
              </div>
            </div>
          </div>
        ) : (
          envStatus !== 'loading' && (
            <div className="border border-slate-800 bg-[#07090E] p-4 text-xs text-slate-400">
              {envMessage ||
                (isEn
                  ? 'Real-time weather feed unavailable at this coordinate.'
                  : 'Flux météo en temps réel indisponible à cette coordonnée.')}
            </div>
          )
        )}
      </div>

      {/* Air Quality, UV Index & Aerosol Optical Depth (CAMS / Open-Meteo) */}
      <div className="flex flex-col justify-between space-y-5 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {isEn
                ? 'Air Quality & Aerosol Optical Depth'
                : 'Qualité de l’air et épaisseur optique des aérosols'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isEn
                ? 'Copernicus CAMS atmospheric telemetry: particulates, UV & haze'
                : 'Télémétrie atmosphérique Copernicus CAMS : particules, UV et brume'}
            </p>
          </div>
          {aq && (
            <div className={`font-mono text-xs font-semibold ${aqiMeta.tone}`}>
              {aqiMeta.symbol} {aqiMeta.label}
            </div>
          )}
        </div>

        {aqStatus === 'loading' && (
          <div className="space-y-3">
            <div className="h-20 animate-pulse border border-slate-800 bg-slate-900/60" />
            <div className="h-24 animate-pulse border border-slate-800 bg-slate-900/60" />
          </div>
        )}

        {aqStatus === 'ok' && aq ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="border border-slate-800 bg-[#07090E] p-3">
                <div className="text-[11px] text-slate-400">
                  {isEn ? 'US AQI Index' : 'Indice IQA (US)'}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                  {aq.us_aqi ?? '--'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-3">
                <div className="text-[11px] text-slate-400">
                  {isEn ? 'Aerosols (AOD)' : 'Aérosols (AOD)'}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-cyan-300">
                  {aq.aerosol_optical_depth !== undefined ? aq.aerosol_optical_depth.toFixed(2) : '--'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-3">
                <div className="text-[11px] text-slate-400">
                  {isEn ? 'UV Index (Live)' : 'Indice UV (Direct)'}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                  {aq.uv_index !== undefined ? aq.uv_index.toFixed(1) : '--'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                { label: isEn ? 'PM2.5' : 'PM2,5', val: aq.pm2_5, unit: 'µg/m³' },
                { label: 'PM10', val: aq.pm10, unit: 'µg/m³' },
                { label: 'Ozone (O₃)', val: aq.ozone, unit: 'µg/m³' },
                { label: 'NO₂', val: aq.nitrogen_dioxide, unit: 'µg/m³' },
                { label: 'SO₂', val: aq.sulphur_dioxide, unit: 'µg/m³' },
                { label: isEn ? 'Dust' : 'Poussières', val: aq.dust, unit: 'µg/m³' },
              ].map((p) => (
                <div key={p.label} className="border border-slate-800/80 bg-[#07090E] px-3 py-2">
                  <div className="text-[11px] text-slate-400">{p.label}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-100">
                    {p.val !== undefined ? p.val.toFixed(1) : '--'}
                    <span className="ml-1 text-[10px] font-normal text-slate-400">{p.unit}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          aqStatus !== 'loading' && (
            <div className="border border-slate-800 bg-[#07090E] p-4 text-xs text-slate-400">
              {aqMessage ||
                (isEn
                  ? 'Air quality telemetry unavailable at this coordinate.'
                  : 'Télémétrie qualité de l’air indisponible à cette coordonnée.')}
            </div>
          )
        )}
      </div>
    </div>
  );
};
