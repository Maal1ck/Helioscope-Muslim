import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { describeWmoWeatherCode } from '../services/remoteSensingApi';
import type {
  DailySolarSchedule,
  NasaPowerSolarData,
  OpenMeteoAirQualityData,
  OpenMeteoEnvironmentData,
  SolarPosition,
} from '../types/helioscope';
import { azimuthToCompass } from '../utils/solarMath';

interface RemoteSensingPanelProps {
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

function classifyUsAqi(aqi?: number): { label: string; tone: string; symbol: string } {
  if (aqi === undefined) return { label: 'Unavailable', tone: 'text-slate-400', symbol: '—' };
  if (aqi <= 50) return { label: 'Good Air Quality', tone: 'text-emerald-400', symbol: '●' };
  if (aqi <= 100) return { label: 'Moderate', tone: 'text-amber-400', symbol: '▲' };
  if (aqi <= 150) return { label: 'Sensitive Groups', tone: 'text-orange-400', symbol: '▲' };
  return { label: 'Unhealthy', tone: 'text-rose-400', symbol: '✖' };
}

export const RemoteSensingPanel: React.FC<RemoteSensingPanelProps> = ({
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
  // Interactive PV array sizing simulator (kW DC)
  const [arraySizeKw, setArraySizeKw] = useState<number>(6.0);
  const [performanceRatio, setPerformanceRatio] = useState<number>(0.8);

  if (mode === 'solar') {
    // NASA POWER annual mean or fallback to daily clear-sky estimate
    const avgKwhM2Day = nasaSolar?.annualAllSkyKwhM2Day ?? schedule.dailyClearSkyInsolationKwhM2 * 0.72;
    const annualSunHoursEquiv = avgKwhM2Day * 365;
    const annualPvYieldKwh = arraySizeKw * annualSunHoursEquiv * performanceRatio;
    const annualCo2OffsetTons = (annualPvYieldKwh * 0.42) / 1000; // Global avg grid factor ~0.42 kg CO2/kWh
    const optimalFixedTiltDeg = Math.min(60, Math.max(5, Math.round(Math.abs(latitude) * 0.87)));
    const optimalAzimuth = latitude >= 0 ? '180° (True South)' : '0° (True North)';

    const maxMonthlyVal = nasaSolar
      ? Math.max(...nasaSolar.monthly.map((m) => Math.max(m.clearSkyKwhM2Day, m.allSkyKwhM2Day)), 1)
      : 8;

    return (
      <div className="space-y-6 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              NASA POWER Satellite Solar Potential Analysis
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {nasaSolar
                ? `CERES / MERRA-2 30-Year Satellite Radiometry · Clearness Index Kt ${(
                    nasaSolar.annualClearnessIndex * 100
                  ).toFixed(0)}% · Optimal Tilt ${optimalFixedTiltDeg}° facing ${optimalAzimuth}`
                : 'Global satellite insolation & photovoltaic yield model'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#07090E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${nasaStatus === 'loading' ? 'animate-spin' : ''}`} />
            Refresh Scan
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
                <div className="text-xs text-slate-400">Mean Daily Solar Flux</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                  {avgKwhM2Day.toFixed(2)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">kWh/m²/d</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  Clear-sky: {(nasaSolar?.annualClearSkyKwhM2Day ?? schedule.dailyClearSkyInsolationKwhM2).toFixed(2)} kWh/m²/d
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">Peak Sun Hours / Year</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                  {Math.round(annualSunHoursEquiv).toLocaleString()}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">hrs/yr</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  Optimal tilt: {optimalFixedTiltDeg}° {latitude >= 0 ? 'South' : 'North'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">Estimated Annual Yield</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-cyan-300">
                  {Math.round(annualPvYieldKwh).toLocaleString()}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">kWh/yr</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  {Math.round(annualPvYieldKwh / 12).toLocaleString()} kWh/mo ({arraySizeKw.toFixed(1)} kW DC)
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-4">
                <div className="text-xs text-slate-400">Annual CO₂ Offset</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
                  {annualCo2OffsetTons.toFixed(2)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">t CO₂/yr</span>
                </div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                  PR {(performanceRatio * 100).toFixed(0)}% · ~{Math.round(arraySizeKw / 0.4)} × 400W panels
                </div>
              </div>
            </div>

            {/* Interactive PV Array Size & Efficiency Simulator */}
            <div className="grid grid-cols-1 gap-4 border border-slate-800 bg-[#07090E] p-4 md:grid-cols-2">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pv-size-slider" className="text-slate-300">
                    Photovoltaic Array Capacity
                  </label>
                  <span className="font-mono tabular-nums text-amber-300">
                    {arraySizeKw.toFixed(1)} kW DC (~{Math.round(arraySizeKw * 5.2)} m²)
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
                    System Performance Ratio (Inverter + Thermal)
                  </label>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {(performanceRatio * 100).toFixed(0)}%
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
                    Monthly Satellite Insolation Climatology (kWh/m²/day)
                  </span>
                  <div className="flex items-center gap-4 font-mono text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 bg-amber-500" />
                      All-Sky (Cloud-Adjusted)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2.5 w-2.5 border border-cyan-400 bg-cyan-500/20" />
                      Clear-Sky Ceiling
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 gap-2 border border-slate-800 bg-[#07090E] p-4 sm:grid-cols-12">
                  {nasaSolar.monthly.map((m) => {
                    const clearPct = Math.round((m.clearSkyKwhM2Day / maxMonthlyVal) * 100);
                    const allPct = Math.round((m.allSkyKwhM2Day / maxMonthlyVal) * 100);
                    return (
                      <div key={m.month} className="flex flex-col items-center">
                        <div className="relative flex h-28 w-full items-end justify-center">
                          <div
                            className="absolute bottom-0 w-4/5 border border-cyan-400/50 bg-cyan-500/15"
                            style={{ height: `${clearPct}%` }}
                            title={`${m.month} Clear-Sky: ${m.clearSkyKwhM2Day.toFixed(2)} kWh/m²/day`}
                          />
                          <div
                            className="relative z-10 w-3/5 bg-amber-500/90"
                            style={{ height: `${allPct}%` }}
                            title={`${m.month} All-Sky: ${m.allSkyKwhM2Day.toFixed(2)} kWh/m²/day (Kt ${(
                              m.clearnessIndex * 100
                            ).toFixed(0)}%)`}
                          />
                        </div>
                        <span className="mt-1.5 font-mono text-[10px] text-slate-400">{m.month}</span>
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
  const aqiMeta = classifyUsAqi(aq?.us_aqi);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Real-Time Satellite Radiation & Atmospheric Telemetry */}
      <div className="flex flex-col justify-between space-y-5 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Real-Time Satellite Radiometry & Weather
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {curr
                ? `${describeWmoWeatherCode(curr.weather_code)} · Cloud Cover ${curr.cloud_cover}% · Open-Meteo`
                : 'Live shortwave, direct, and diffuse solar flux'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#07090E] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
          >
            <RefreshCw className={`h-3 w-3 ${envStatus === 'loading' ? 'animate-spin' : ''}`} />
            Sync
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
              <div className="text-[11px] text-slate-400">Live Shortwave GHI</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                {Math.round(curr.shortwave_radiation)}
                <span className="ml-1 text-xs font-normal text-slate-400">W/m²</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                DNI {Math.round(curr.direct_normal_irradiance)} W/m²
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">Direct / Diffuse Split</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-cyan-300">
                {Math.round(curr.direct_radiation)}
                <span className="mx-1 text-xs text-slate-500">/</span>
                {Math.round(curr.diffuse_radiation)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                W/m² · Clouds {curr.cloud_cover}%
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">Air Temperature</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                {curr.temperature_2m.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-slate-400">°C</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Dew {curr.dew_point_2m.toFixed(1)}°C
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">Relative Humidity</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {curr.relative_humidity_2m}
                <span className="ml-1 text-xs font-normal text-slate-400">%</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Feels {curr.apparent_temperature.toFixed(1)}°C
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">Wind Vector</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {curr.wind_speed_10m.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-slate-400">km/h</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                {Math.round(curr.wind_direction_10m)}° {azimuthToCompass(curr.wind_direction_10m)}
              </div>
            </div>

            <div className="border border-slate-800 bg-[#07090E] p-3">
              <div className="text-[11px] text-slate-400">Surface Pressure</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {Math.round(curr.surface_pressure)}
                <span className="ml-1 text-xs font-normal text-slate-400">hPa</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Air Mass {solarPosition.airMass !== null ? solarPosition.airMass.toFixed(2) : 'Night'}
              </div>
            </div>
          </div>
        ) : (
          envStatus !== 'loading' && (
            <div className="border border-slate-800 bg-[#07090E] p-4 text-xs text-slate-400">
              {envMessage || 'Real-time weather feed unavailable at this coordinate.'}
            </div>
          )
        )}
      </div>

      {/* Air Quality, UV Index & Aerosol Optical Depth (CAMS / Open-Meteo) */}
      <div className="flex flex-col justify-between space-y-5 border border-slate-800 bg-[#0B0F17] p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Air Quality & Aerosol Optical Depth
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Copernicus CAMS atmospheric particulate, UV & haze telemetry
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
                <div className="text-[11px] text-slate-400">US AQI</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-100">
                  {aq.us_aqi ?? '--'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-3">
                <div className="text-[11px] text-slate-400">Aerosol Depth (AOD)</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-cyan-300">
                  {aq.aerosol_optical_depth !== undefined ? aq.aerosol_optical_depth.toFixed(2) : '--'}
                </div>
              </div>

              <div className="border border-slate-800 bg-[#07090E] p-3">
                <div className="text-[11px] text-slate-400">UV Index (Live)</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-300">
                  {aq.uv_index !== undefined ? aq.uv_index.toFixed(1) : '--'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                { label: 'PM2.5', val: aq.pm2_5, unit: 'µg/m³' },
                { label: 'PM10', val: aq.pm10, unit: 'µg/m³' },
                { label: 'Ozone (O₃)', val: aq.ozone, unit: 'µg/m³' },
                { label: 'NO₂', val: aq.nitrogen_dioxide, unit: 'µg/m³' },
                { label: 'SO₂', val: aq.sulphur_dioxide, unit: 'µg/m³' },
                { label: 'Surface Dust', val: aq.dust, unit: 'µg/m³' },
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
              {aqMessage || 'Air quality telemetry unavailable for this coordinate.'}
            </div>
          )
        )}
      </div>
    </div>
  );
};
