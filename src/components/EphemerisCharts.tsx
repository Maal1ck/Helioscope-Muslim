import React, { useState } from 'react';
import { Download } from 'lucide-react';
import type {
  DailySolarSchedule,
  GeoLocation,
  Language,
  SolarPosition,
  TimeZoneInfo,
  TrajectoryPoint,
} from '../types/helioscope';
import { formatDurationMinutes, formatMinutesAsClock } from '../utils/solarMath';

interface EphemerisChartsProps {
  lang: Language;
  location: GeoLocation;
  dateIso: string;
  localMinutes: number;
  timeZone: TimeZoneInfo;
  solarPosition: SolarPosition;
  schedule: DailySolarSchedule;
  dailyTrajectory: TrajectoryPoint[];
  summerTrajectory: TrajectoryPoint[];
  winterTrajectory: TrajectoryPoint[];
  onScrubMinutes: (minutes: number) => void;
}

export const EphemerisCharts: React.FC<EphemerisChartsProps> = ({
  lang,
  location,
  dateIso,
  localMinutes,
  timeZone,
  solarPosition,
  schedule,
  dailyTrajectory,
  summerTrajectory,
  winterTrajectory,
  onScrubMinutes,
}) => {
  const isEn = lang === 'en';
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Elevation & Irradiance SVG geometry
  const W = 720;
  const H = 240;
  const padL = 44;
  const padR = 44;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minAlt = -30;
  const maxAlt = 90;
  const xOfMin = (m: number) => padL + (m / 1440) * plotW;
  const yOfAlt = (a: number) => {
    const clamped = Math.max(minAlt, Math.min(maxAlt, a));
    return padT + ((maxAlt - clamped) / (maxAlt - minAlt)) * plotH;
  };
  const yOfGhi = (ghi: number) => {
    const clamped = Math.max(0, Math.min(1200, ghi));
    return padT + ((1200 - clamped) / 1200) * plotH;
  };

  const buildAltPath = (pts: TrajectoryPoint[]) =>
    pts
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOfMin(pt.minutesLocal).toFixed(1)} ${yOfAlt(pt.altitude).toFixed(1)}`)
      .join(' ');

  const buildGhiPath = (pts: TrajectoryPoint[]) =>
    pts
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOfMin(pt.minutesLocal).toFixed(1)} ${yOfGhi(pt.ghi).toFixed(1)}`)
      .join(' ');

  const horizonY = yOfAlt(0);
  const currentX = xOfMin(localMinutes);
  const currentY = yOfAlt(solarPosition.altitude);
  const hoveredPt = hoverIdx !== null ? dailyTrajectory[hoverIdx] : null;

  // Polar stereographic sun-path projection helper
  const polarR = 112;
  const polarCx = 140;
  const polarCy = 140;
  const polarCoords = (azDeg: number, altDeg: number) => {
    const r = ((90 - Math.max(0, altDeg)) / 90) * polarR;
    const rad = ((azDeg - 90) * Math.PI) / 180;
    return {
      x: polarCx + r * Math.cos(rad),
      y: polarCy + r * Math.sin(rad),
    };
  };

  const buildPolarArc = (pts: TrajectoryPoint[]) => {
    const above = pts.filter((p) => p.altitude >= 0);
    if (above.length < 2) return '';
    return above
      .map((p, i) => {
        const c = polarCoords(p.azimuth, p.altitude);
        return `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
      })
      .join(' ');
  };

  const exportCsv = () => {
    const header = (
      isEn
        ? ['LocalTime', 'Altitude_Deg', 'Azimuth_Deg', 'ClearSky_GHI_Wm2', 'ClearSky_DNI_Wm2']
        : ['HeureLocale', 'Hauteur_Deg', 'Azimut_Deg', 'GHI_CielClair_Wm2', 'DNI_CielClair_Wm2']
    ).join(',');
    const rows = dailyTrajectory.map((pt) =>
      [
        formatMinutesAsClock(pt.minutesLocal),
        pt.altitude.toFixed(3),
        pt.azimuth.toFixed(3),
        pt.ghi.toFixed(1),
        pt.dni.toFixed(1),
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helioscope-${isEn ? 'ephemeris' : 'ephemerides'}-${dateIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const scheduleRows = [
    { label: isEn ? 'Astronomical Dawn (-18°)' : 'Aube astronomique (-18°)', ev: schedule.astronomicalDawn },
    { label: isEn ? 'Nautical Dawn (-12°)' : 'Aube nautique (-12°)', ev: schedule.nauticalDawn },
    { label: isEn ? 'Civil Dawn / Blue Hour (-6°)' : 'Aube civile / Heure bleue (-6°)', ev: schedule.civilDawn },
    { label: isEn ? 'Sunrise (-0.83°)' : 'Lever du soleil (-0,83°)', ev: schedule.sunrise, highlight: true },
    { label: isEn ? 'Morning Golden Hour End (+6°)' : 'Fin heure dorée matin (+6°)', ev: schedule.goldenHourEndAm },
    {
      label: isEn ? 'Solar Noon (Culmination)' : 'Midi solaire (Culmination)',
      ev: { minutesLocal: schedule.solarNoon.minutesLocal, azimuth: schedule.solarNoon.azimuth },
      extra: `${isEn ? 'peak' : 'pic'} ${schedule.solarNoon.altitude.toFixed(2)}°`,
      highlight: true,
    },
    { label: isEn ? 'Evening Golden Hour Start (+6°)' : 'Début heure dorée soir (+6°)', ev: schedule.goldenHourStartPm },
    { label: isEn ? 'Sunset (-0.83°)' : 'Coucher du soleil (-0,83°)', ev: schedule.sunset, highlight: true },
    { label: isEn ? 'Civil Dusk (-6°)' : 'Crépuscule civil (-6°)', ev: schedule.civilDusk },
    { label: isEn ? 'Nautical Dusk (-12°)' : 'Crépuscule nautique (-12°)', ev: schedule.nauticalDusk },
    { label: isEn ? 'Astronomical Dusk (-18°)' : 'Crépuscule astronomique (-18°)', ev: schedule.astronomicalDusk },
  ];

  const livePolarSun =
    solarPosition.altitude >= 0 ? polarCoords(solarPosition.azimuth, solarPosition.altitude) : null;

  return (
    <div className="space-y-6">
      {/* Row 1: 24-Hour Elevation/Irradiance Chart + Polar Sun-Path Dial */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* 24-Hour Dual-Axis Elevation & Clear-Sky GHI Chart */}
        <div className="border border-slate-800 bg-[#0B0F17] p-5 xl:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {isEn
                  ? '24-Hour Solar Elevation & Clear-Sky Irradiance'
                  : 'Hauteur solaire et irradiance ciel clair sur 24 heures'}
              </h2>
              <p className="text-xs text-slate-400">
                {isEn
                  ? 'Click curve to jump to exact time · Solid: Elevation (°) · Dashed: GHI (W/m²)'
                  : 'Cliquez sur la courbe pour fixer l’heure exacte · Trait plein : Hauteur (°) · Pointillés : GHI (W/m²)'}
              </p>
            </div>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#07090E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {isEn ? 'Export CSV' : 'Exporter CSV'}
            </button>
          </div>

          <div className="relative w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full min-w-[520px] cursor-crosshair select-none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / rect.width) * W;
                const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
                const idx = Math.round(frac * (dailyTrajectory.length - 1));
                setHoverIdx(idx);
              }}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => {
                if (hoveredPt) onScrubMinutes(hoveredPt.minutesLocal);
              }}
            >
              {/* Night shading below 0° horizon */}
              <rect
                x={padL}
                y={horizonY}
                width={plotW}
                height={padT + plotH - horizonY}
                fill="rgba(15, 23, 42, 0.45)"
              />

              {/* Horizontal altitude gridlines */}
              {[-30, 0, 30, 60, 90].map((deg) => (
                <g key={deg}>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={yOfAlt(deg)}
                    y2={yOfAlt(deg)}
                    stroke={deg === 0 ? 'rgba(245, 158, 11, 0.45)' : 'rgba(51, 65, 85, 0.45)'}
                    strokeWidth={deg === 0 ? 1.2 : 1}
                  />
                  <text
                    x={padL - 6}
                    y={yOfAlt(deg) + 3.5}
                    textAnchor="end"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {deg}°
                  </text>
                </g>
              ))}

              {/* Right axis GHI labels */}
              {[0, 400, 800, 1200].map((w) => (
                <text
                  key={w}
                  x={padL + plotW + 6}
                  y={yOfGhi(w) + 3.5}
                  textAnchor="start"
                  fill="#22D3EE"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {w}W
                </text>
              ))}

              {/* Vertical time ticks every 3 hours */}
              {[0, 180, 360, 540, 720, 900, 1080, 1260, 1440].map((m) => (
                <g key={m}>
                  <line
                    x1={xOfMin(m)}
                    x2={xOfMin(m)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="rgba(51, 65, 85, 0.32)"
                    strokeWidth={1}
                  />
                  <text
                    x={xOfMin(m)}
                    y={H - 8}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {m === 1440 ? '24:00' : formatMinutesAsClock(m)}
                  </text>
                </g>
              ))}

              {/* Solstice reference curves */}
              <path
                d={buildAltPath(summerTrajectory)}
                fill="none"
                stroke="rgba(251, 191, 36, 0.2)"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <path
                d={buildAltPath(winterTrajectory)}
                fill="none"
                stroke="rgba(56, 189, 248, 0.22)"
                strokeWidth="1"
                strokeDasharray="3 4"
              />

              {/* Clear-Sky GHI dashed curve */}
              <path
                d={buildGhiPath(dailyTrajectory)}
                fill="none"
                stroke="#06B6D4"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />

              {/* Primary Solar Elevation curve */}
              <path d={buildAltPath(dailyTrajectory)} fill="none" stroke="#F59E0B" strokeWidth="2.2" />

              {/* Hover crosshair */}
              {hoveredPt && (
                <g>
                  <line
                    x1={xOfMin(hoveredPt.minutesLocal)}
                    x2={xOfMin(hoveredPt.minutesLocal)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="rgba(226, 232, 240, 0.45)"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={xOfMin(hoveredPt.minutesLocal)}
                    cy={yOfAlt(hoveredPt.altitude)}
                    r={4}
                    fill="#F8FAFC"
                  />
                </g>
              )}

              {/* Selected active time marker */}
              <line
                x1={currentX}
                x2={currentX}
                y1={padT}
                y2={padT + plotH}
                stroke="#F59E0B"
                strokeWidth="1.2"
                strokeOpacity="0.8"
              />
              <circle
                cx={currentX}
                cy={currentY}
                r={5.5}
                fill="#F59E0B"
                stroke="#07090E"
                strokeWidth="2"
              />
            </svg>

            {hoveredPt && (
              <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-slate-800/80 pt-2 font-mono text-xs tabular-nums text-slate-300">
                <span>
                  {isEn ? 'Probe' : 'Sonde'} {formatMinutesAsClock(hoveredPt.minutesLocal)}
                </span>
                <span className="text-amber-300">
                  {isEn ? 'Alt' : 'Haut.'} {hoveredPt.altitude >= 0 ? '+' : ''}
                  {hoveredPt.altitude.toFixed(2)}°
                </span>
                <span>Az {hoveredPt.azimuth.toFixed(1)}°</span>
                <span className="text-cyan-300">GHI {Math.round(hoveredPt.ghi)} W/m²</span>
                <span className="text-slate-400">DNI {Math.round(hoveredPt.dni)} W/m²</span>
              </div>
            )}
          </div>
        </div>

        {/* Polar Stereographic Sun-Path Dial */}
        <div className="flex flex-col items-center justify-between border border-slate-800 bg-[#0B0F17] p-5 xl:col-span-4">
          <div className="w-full">
            <h2 className="text-base font-semibold text-slate-100">
              {isEn ? 'Polar Sun-Path Dial' : 'Cadran polaire de trajectoire'}
            </h2>
            <p className="text-xs text-slate-400">
              {isEn
                ? 'Stereographic sky projection · Zenith at center'
                : 'Projection stéréographique du ciel · Zénith au centre'}
            </p>
          </div>

          <svg viewBox="0 0 280 280" className="my-2 h-64 w-64">
            {/* Elevation rings (0°, 30°, 60°) */}
            {[0, 30, 60].map((alt) => (
              <circle
                key={alt}
                cx={polarCx}
                cy={polarCy}
                r={((90 - alt) / 90) * polarR}
                fill="none"
                stroke={alt === 0 ? '#334155' : '#1E293B'}
                strokeWidth={alt === 0 ? 1.5 : 1}
              />
            ))}

            {/* Cardinal cross axes */}
            {[0, 45, 90, 135].map((deg) => {
              const p1 = polarCoords(deg, 0);
              const p2 = polarCoords(deg + 180, 0);
              return (
                <line
                  key={deg}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#1E293B"
                  strokeWidth={deg % 90 === 0 ? 1.2 : 0.8}
                />
              );
            })}

            {/* Cardinal labels */}
            {[
              { label: 'N', x: polarCx, y: polarCy - polarR - 8 },
              { label: 'E', x: polarCx + polarR + 12, y: polarCy + 4 },
              { label: 'S', x: polarCx, y: polarCy + polarR + 16 },
              { label: isEn ? 'W' : 'O', x: polarCx - polarR - 12, y: polarCy + 4 },
            ].map((c) => (
              <text
                key={c.label}
                x={c.x}
                y={c.y}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="11"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {c.label}
              </text>
            ))}

            {/* Solstice arcs */}
            <path
              d={buildPolarArc(summerTrajectory)}
              fill="none"
              stroke="rgba(251, 191, 36, 0.35)"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            <path
              d={buildPolarArc(winterTrajectory)}
              fill="none"
              stroke="rgba(56, 189, 248, 0.4)"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />

            {/* Today's sun arc */}
            <path d={buildPolarArc(dailyTrajectory)} fill="none" stroke="#F59E0B" strokeWidth="2.4" />

            {/* Live Sun vector line & orb */}
            {livePolarSun && (
              <g>
                <line
                  x1={polarCx}
                  y1={polarCy}
                  x2={livePolarSun.x}
                  y2={livePolarSun.y}
                  stroke="#F59E0B"
                  strokeOpacity="0.5"
                  strokeWidth="1"
                />
                <circle
                  cx={livePolarSun.x}
                  cy={livePolarSun.y}
                  r={6}
                  fill="#FBBF24"
                  stroke="#07090E"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>

          <div className="flex w-full items-center justify-between border-t border-slate-800 pt-2.5 font-mono text-[11px] tabular-nums text-slate-400">
            <span>
              {isEn ? 'Day' : 'Jour'} {formatDurationMinutes(schedule.dayLengthMinutes)}
            </span>
            <span>
              Δ {schedule.dayLengthDeltaSeconds >= 0 ? '+' : ''}
              {schedule.dayLengthDeltaSeconds}s/{isEn ? 'day' : 'jour'}
            </span>
          </div>
        </div>
      </div>

      {/* Row 2: Complete Astronomical Parameters & Daily Twilight Schedule */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Complete Ephemeris Parameters Table */}
        <div className="border border-slate-800 bg-[#0B0F17] p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            {isEn
              ? 'Exact Astronomical & Orbital Parameters'
              : 'Paramètres astronomiques et orbitaux exacts'}
          </h3>
          <div className="divide-y divide-slate-800/70 text-xs">
            {[
              {
                k: isEn ? 'Apparent Solar Altitude (Refracted)' : 'Hauteur solaire apparente (réfractée)',
                v: `${solarPosition.altitude >= 0 ? '+' : ''}${solarPosition.altitude.toFixed(4)}°`,
              },
              {
                k: isEn ? 'Geometric Solar Altitude (True)' : 'Hauteur solaire géométrique (vraie)',
                v: `${solarPosition.trueAltitude >= 0 ? '+' : ''}${solarPosition.trueAltitude.toFixed(4)}°`,
              },
              {
                k: isEn ? 'Solar Azimuth (from True North)' : 'Azimut solaire (depuis le Nord vrai)',
                v: `${solarPosition.azimuth.toFixed(4)}° (${solarPosition.compassDirection})`,
              },
              {
                k: isEn ? 'Solar Zenith Angle' : 'Angle zénithal solaire',
                v: `${solarPosition.zenith.toFixed(4)}°`,
              },
              {
                k: isEn ? 'Solar Declination (δ)' : 'Déclinaison solaire (δ)',
                v: `${solarPosition.declination >= 0 ? '+' : ''}${solarPosition.declination.toFixed(4)}°`,
              },
              {
                k: isEn ? 'Right Ascension (α)' : 'Ascension droite (α)',
                v: `${solarPosition.rightAscension.toFixed(4)}°`,
              },
              {
                k: isEn ? 'Local Hour Angle (H)' : 'Angle horaire local (H)',
                v: `${solarPosition.hourAngle >= 0 ? '+' : ''}${solarPosition.hourAngle.toFixed(3)}°`,
              },
              {
                k: isEn ? 'Equation of Time (EoT)' : 'Équation du temps (ÉdT)',
                v: `${solarPosition.equationOfTimeMinutes >= 0 ? '+' : ''}${solarPosition.equationOfTimeMinutes.toFixed(
                  2
                )} min`,
              },
              {
                k: isEn ? 'True Solar Time (TST)' : 'Temps solaire vrai (TSV)',
                v: formatMinutesAsClock(solarPosition.trueSolarTimeMinutes, true),
              },
              {
                k: isEn ? 'Julian Ephemeris Day (JD)' : 'Jour julien des éphémérides (JJ)',
                v: solarPosition.julianDay.toFixed(5),
              },
              {
                k: isEn ? 'Optical Air Mass (AM)' : 'Masse d’air optique (AM)',
                v:
                  solarPosition.airMass !== null
                    ? solarPosition.airMass.toFixed(3)
                    : isEn
                    ? 'Below horizon'
                    : 'Sous l’horizon',
              },
              {
                k: isEn ? 'Clear-Sky Direct / Global / Diffuse' : 'Ciel clair Direct / Global / Diffus',
                v: `${Math.round(solarPosition.clearSkyDni)} / ${Math.round(
                  solarPosition.clearSkyGhi
                )} / ${Math.round(solarPosition.clearSkyDhi)} W/m²`,
              },
              {
                k: isEn ? 'Shadow Length Ratio / Azimuth' : 'Ratio de longueur d’ombre / Azimut',
                v:
                  solarPosition.shadowRatio !== null
                    ? `${solarPosition.shadowRatio.toFixed(2)}× · ${solarPosition.shadowAzimuth.toFixed(1)}°`
                    : isEn
                    ? 'No direct shadow'
                    : 'Pas d’ombre directe',
              },
              {
                k: isEn ? 'Earth Position & Time Zone' : 'Position terrestre et fuseau horaire',
                v: `${location.lat.toFixed(5)}°, ${location.lng.toFixed(5)}° · ${timeZone.timeZoneId}`,
              },
            ].map((row) => (
              <div key={row.k} className="flex items-center justify-between gap-4 py-2">
                <span className="text-slate-400">{row.k}</span>
                <span className="font-mono font-medium tabular-nums text-slate-100 text-right">
                  {row.v}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Daily Solar & Twilight Event Schedule */}
        <div className="border border-slate-800 bg-[#0B0F17] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              {isEn
                ? `Daily Solar & Twilight Schedule (${dateIso})`
                : `Calendrier solaire et crépuscules (${dateIso})`}
            </h3>
            <span className="font-mono text-xs text-slate-400">{timeZone.timeZoneName}</span>
          </div>
          <div className="divide-y divide-slate-800/70 text-xs">
            {scheduleRows.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span className={row.highlight ? 'font-medium text-slate-100' : 'text-slate-400'}>
                  {row.label}
                </span>
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  {row.extra && <span className="text-amber-300">{row.extra}</span>}
                  {row.ev.azimuth !== null && !row.extra && (
                    <span className="text-slate-500">{row.ev.azimuth.toFixed(1)}°</span>
                  )}
                  <button
                    type="button"
                    disabled={row.ev.minutesLocal === null}
                    onClick={() => {
                      if (row.ev.minutesLocal !== null) onScrubMinutes(row.ev.minutesLocal);
                    }}
                    className={`min-w-[54px] text-right transition-colors ${
                      row.ev.minutesLocal !== null
                        ? row.highlight
                          ? 'font-semibold text-amber-300 hover:underline'
                          : 'text-slate-200 hover:text-amber-300 hover:underline'
                        : 'text-slate-600'
                    }`}
                    title={
                      row.ev.minutesLocal !== null
                        ? isEn
                          ? 'Jump to this time'
                          : 'Aller à cet instant'
                        : undefined
                    }
                  >
                    {formatMinutesAsClock(row.ev.minutesLocal)}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
