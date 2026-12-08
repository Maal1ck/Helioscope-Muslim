import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, Compass, Crosshair, Eye, Layers, Mountain } from 'lucide-react';
import type {
  AnalemmaPoint,
  DailySolarSchedule,
  Language,
  SolarPosition,
  TrajectoryPoint,
} from '../types/helioscope';
import { azimuthToCompass, formatMinutesAsClock } from '../utils/solarMath';

interface AROverlayStageProps {
  lang: Language;
  solarPosition: SolarPosition;
  dailyTrajectory: TrajectoryPoint[];
  summerTrajectory: TrajectoryPoint[];
  winterTrajectory: TrajectoryPoint[];
  analemma: AnalemmaPoint[];
  schedule: DailySolarSchedule;
  qiblaBearingDeg: number;
  qiblaDistanceKm: number;
  obstacleElevationDeg: number;
  onObstacleElevationChange: (deg: number) => void;
  locationLabel: string;
  localClockDisplay: string;
}

const DEG2RAD = Math.PI / 180;

function projectCelestialPoint(
  targetAzDeg: number,
  targetAltDeg: number,
  camAzDeg: number,
  camPitchDeg: number,
  fovDeg: number,
  width: number,
  height: number
): { x: number; y: number; visible: boolean; forwardDot: number } {
  const tAz = targetAzDeg * DEG2RAD;
  const tAlt = targetAltDeg * DEG2RAD;
  const tx = Math.cos(tAlt) * Math.sin(tAz);
  const ty = Math.cos(tAlt) * Math.cos(tAz);
  const tz = Math.sin(tAlt);

  const cAz = camAzDeg * DEG2RAD;
  const cPitch = camPitchDeg * DEG2RAD;
  const fx = Math.cos(cPitch) * Math.sin(cAz);
  const fy = Math.cos(cPitch) * Math.cos(cAz);
  const fz = Math.sin(cPitch);

  const rx = Math.cos(cAz);
  const ry = -Math.sin(cAz);
  const rz = 0;

  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const forwardDot = tx * fx + ty * fy + tz * fz;
  const rightDot = tx * rx + ty * ry + tz * rz;
  const upDot = tx * ux + ty * uy + tz * uz;

  if (forwardDot <= 0.08) {
    return { x: 0, y: 0, visible: false, forwardDot };
  }

  const focalLength = height / 2 / Math.tan((fovDeg * DEG2RAD) / 2);
  const x = width / 2 + (rightDot / forwardDot) * focalLength;
  const y = height / 2 - (upDot / forwardDot) * focalLength;

  const visible = x >= -80 && x <= width + 80 && y >= -80 && y <= height + 80;
  return { x, y, visible, forwardDot };
}

function shortestAngleDelta(target: number, current: number): number {
  return ((((target - current) % 360) + 540) % 360) - 180;
}

export const AROverlayStage: React.FC<AROverlayStageProps> = ({
  lang,
  solarPosition,
  dailyTrajectory,
  summerTrajectory,
  winterTrajectory,
  analemma,
  schedule,
  qiblaBearingDeg,
  qiblaDistanceKm,
  obstacleElevationDeg,
  onObstacleElevationChange,
  locationLabel,
  localClockDisplay,
}) => {
  const isEn = lang === 'en';
  const westLabel = isEn ? 'W' : 'O';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [viewAzimuth, setViewAzimuth] = useState<number>(() => Math.round(solarPosition.azimuth));
  const [viewPitch, setViewPitch] = useState<number>(() =>
    Math.max(5, Math.min(60, Math.round(solarPosition.altitude)))
  );
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gyroActive, setGyroActive] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [showSolstices, setShowSolstices] = useState(true);
  const [showAnalemma, setShowAnalemma] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showObstacleLine, setShowObstacleLine] = useState(true);
  const [showQiblaBeacon, setShowQiblaBeacon] = useState(true);

  const dragStartRef = useRef<{ x: number; y: number; az: number; pitch: number } | null>(null);

  const unshadedHours = useMemo(() => {
    const stepHours = 10 / 60;
    let total = 0;
    for (const pt of dailyTrajectory) {
      if (pt.altitude > obstacleElevationDeg) total += stepHours;
    }
    return total;
  }, [dailyTrajectory, obstacleElevationDeg]);

  const centerOnSun = useCallback(() => {
    setGyroActive(false);
    setViewAzimuth(solarPosition.azimuth);
    setViewPitch(Math.max(-12, Math.min(82, solarPosition.altitude)));
  }, [solarPosition.azimuth, solarPosition.altitude]);

  const centerOnQibla = useCallback(() => {
    setGyroActive(false);
    setViewAzimuth(qiblaBearingDeg);
    setViewPitch(8);
  }, [qiblaBearingDeg]);

  const toggleCamera = useCallback(async () => {
    if (cameraActive) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraActive(false);
      setCameraError(null);
      return;
    }

    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        isEn
          ? 'Camera API unavailable in this browser. Using calibrated synthetic sky dome.'
          : 'API caméra indisponible dans ce navigateur. Utilisation du dôme céleste synthétique.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        isEn
          ? 'Camera access denied or no camera detected. Using calibrated synthetic sky dome.'
          : 'Accès caméra refusé ou aucune caméra détectée. Utilisation du dôme céleste calibré.'
      );
      setCameraActive(false);
    }
  }, [cameraActive, isEn]);

  const toggleGyro = useCallback(async () => {
    if (gyroActive) {
      setGyroActive(false);
      return;
    }

    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DOE?.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          setCameraError(
            isEn
              ? 'Orientation sensor permission denied. Drag the sky dome manually.'
              : 'Autorisation du capteur d’orientation refusée. Faites glisser la vue manuellement.'
          );
          return;
        }
      } catch {
        setCameraError(
          isEn
            ? 'Orientation sensor unavailable. Drag the sky dome manually.'
            : 'Capteur d’orientation indisponible. Faites glisser la vue manuellement.'
        );
        return;
      }
    }
    setGyroActive(true);
  }, [gyroActive, isEn]);

  useEffect(() => {
    if (!gyroActive) return;
    const handleOrientation = (e: DeviceOrientationEvent) => {
      const webkitHeading = (e as unknown as { webkitCompassHeading?: number }).webkitCompassHeading;
      if (typeof webkitHeading === 'number' && Number.isFinite(webkitHeading)) {
        setViewAzimuth(webkitHeading);
      } else if (typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        setViewAzimuth((360 - e.alpha) % 360);
      }
      if (typeof e.beta === 'number' && Number.isFinite(e.beta)) {
        setViewPitch(Math.max(-20, Math.min(85, e.beta - 90)));
      }
    };
    window.addEventListener('deviceorientation', handleOrientation);
    return () => window.removeEventListener('deviceorientation', handleOrientation);
  }, [gyroActive]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setGyroActive(false);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      az: viewAzimuth,
      pitch: viewPitch,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const sensitivity = 0.22;
    const nextAz = (((dragStartRef.current.az - dx * sensitivity) % 360) + 360) % 360;
    const nextPitch = Math.max(-20, Math.min(85, dragStartRef.current.pitch + dy * sensitivity));
    setViewAzimuth(nextAz);
    setViewPitch(nextPitch);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(320, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const fovDeg = 64;

      if (!cameraActive) {
        const alt = solarPosition.altitude;
        const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
        if (alt > 12) {
          skyGrad.addColorStop(0, '#091933');
          skyGrad.addColorStop(0.55, '#13325c');
          skyGrad.addColorStop(0.85, '#254a73');
          skyGrad.addColorStop(1, '#0b101b');
        } else if (alt > -1) {
          skyGrad.addColorStop(0, '#0a1428');
          skyGrad.addColorStop(0.45, '#1f2b49');
          skyGrad.addColorStop(0.75, '#7c3f26');
          skyGrad.addColorStop(0.92, '#c86a28');
          skyGrad.addColorStop(1, '#0c0f16');
        } else if (alt > -12) {
          skyGrad.addColorStop(0, '#050814');
          skyGrad.addColorStop(0.55, '#0d1935');
          skyGrad.addColorStop(0.82, '#2a2a54');
          skyGrad.addColorStop(1, '#07090e');
        } else {
          skyGrad.addColorStop(0, '#03050a');
          skyGrad.addColorStop(0.65, '#070b14');
          skyGrad.addColorStop(1, '#05070c');
        }
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, width, height);

        const horizonPoints: Array<{ x: number; y: number }> = [];
        for (let offset = -55; offset <= 55; offset += 2.5) {
          const az = (viewAzimuth + offset + 360) % 360;
          const p = projectCelestialPoint(az, 0, viewAzimuth, viewPitch, fovDeg, width, height);
          if (p.visible) horizonPoints.push({ x: p.x, y: p.y });
        }
        if (horizonPoints.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(0, height);
          ctx.lineTo(horizonPoints[0].x, horizonPoints[0].y);
          for (const hp of horizonPoints) ctx.lineTo(hp.x, hp.y);
          ctx.lineTo(width, horizonPoints[horizonPoints.length - 1].y);
          ctx.lineTo(width, height);
          ctx.closePath();
          ctx.fillStyle = 'rgba(7, 9, 14, 0.84)';
          ctx.fill();
        }
      } else {
        ctx.fillStyle = 'rgba(7, 9, 14, 0.22)';
        ctx.fillRect(0, 0, width, height);
      }

      if (showGrid) {
        ctx.lineWidth = 1;
        for (let altDeg = -18; altDeg <= 75; altDeg += 15) {
          const actualDeg = altDeg === -18 ? -18 : altDeg;
          ctx.beginPath();
          let started = false;
          for (let offset = -60; offset <= 60; offset += 3) {
            const az = (viewAzimuth + offset + 360) % 360;
            const p = projectCelestialPoint(az, actualDeg, viewAzimuth, viewPitch, fovDeg, width, height);
            if (!p.visible) {
              started = false;
              continue;
            }
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          }
          ctx.strokeStyle =
            actualDeg === 0
              ? 'rgba(245, 158, 11, 0.55)'
              : actualDeg === -18
              ? 'rgba(56, 189, 248, 0.35)'
              : 'rgba(148, 163, 184, 0.16)';
          ctx.setLineDash(actualDeg === 0 ? [] : [4, 6]);
          ctx.stroke();
          ctx.setLineDash([]);

          const labelPt = projectCelestialPoint(
            (viewAzimuth - 26 + 360) % 360,
            actualDeg,
            viewAzimuth,
            viewPitch,
            fovDeg,
            width,
            height
          );
          if (labelPt.visible && labelPt.x > 16 && labelPt.x < width - 70 && labelPt.y > 40 && labelPt.y < height - 30) {
            ctx.font = '500 10px "JetBrains Mono", monospace';
            ctx.fillStyle =
              actualDeg === 0 ? '#FBBF24' : actualDeg === -18 ? '#38BDF8' : 'rgba(148, 163, 184, 0.65)';
            ctx.fillText(
              actualDeg === 0 ? 'HORIZON 0°' : actualDeg === -18 ? 'FAJR / ASTRO -18°' : `${actualDeg > 0 ? '+' : ''}${actualDeg}°`,
              labelPt.x,
              labelPt.y - 4
            );
          }
        }

        for (let azDeg = 0; azDeg < 360; azDeg += 30) {
          ctx.beginPath();
          let started = false;
          for (let altDeg = -18; altDeg <= 85; altDeg += 4) {
            const p = projectCelestialPoint(azDeg, altDeg, viewAzimuth, viewPitch, fovDeg, width, height);
            if (!p.visible) {
              started = false;
              continue;
            }
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          }
          ctx.strokeStyle = azDeg % 90 === 0 ? 'rgba(148, 163, 184, 0.25)' : 'rgba(148, 163, 184, 0.11)';
          ctx.stroke();

          const cardPt = projectCelestialPoint(azDeg, 0, viewAzimuth, viewPitch, fovDeg, width, height);
          if (cardPt.visible && cardPt.x > 20 && cardPt.x < width - 20 && cardPt.y > 28 && cardPt.y < height - 24) {
            const label =
              azDeg === 0 ? 'N' : azDeg === 90 ? 'E' : azDeg === 180 ? 'S' : azDeg === 270 ? westLabel : `${azDeg}°`;
            ctx.font = azDeg % 90 === 0 ? '700 12px "JetBrains Mono", monospace' : '500 10px "JetBrains Mono", monospace';
            ctx.fillStyle = azDeg % 90 === 0 ? '#F8FAFC' : 'rgba(203, 213, 225, 0.72)';
            ctx.textAlign = 'center';
            ctx.fillText(label, cardPt.x, cardPt.y + 16);
            ctx.textAlign = 'left';
          }
        }
      }

      // Obstacle Elevation Mask
      if (showObstacleLine && obstacleElevationDeg > 0) {
        ctx.beginPath();
        let started = false;
        const pts: Array<{ x: number; y: number }> = [];
        for (let offset = -55; offset <= 55; offset += 2.5) {
          const az = (viewAzimuth + offset + 360) % 360;
          const p = projectCelestialPoint(az, obstacleElevationDeg, viewAzimuth, viewPitch, fovDeg, width, height);
          if (p.visible) {
            pts.push({ x: p.x, y: p.y });
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          }
        }
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (pts.length >= 2) {
          const midPt = pts[Math.floor(pts.length / 2)];
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#22D3EE';
          ctx.textAlign = 'center';
          ctx.fillText(
            `${isEn ? 'OBSTRUCTION MASK' : 'MASQUE OBSTACLE'} +${obstacleElevationDeg}°`,
            midPt.x,
            midPt.y - 6
          );
          ctx.textAlign = 'left';
        }
      }

      // Qibla AR Horizon Beacon
      if (showQiblaBeacon) {
        const qBase = projectCelestialPoint(qiblaBearingDeg, 0, viewAzimuth, viewPitch, fovDeg, width, height);
        const qTop = projectCelestialPoint(qiblaBearingDeg, 12, viewAzimuth, viewPitch, fovDeg, width, height);
        if (qBase.visible && qTop.visible && qBase.forwardDot > 0.1) {
          ctx.beginPath();
          ctx.moveTo(qBase.x, qBase.y);
          ctx.lineTo(qTop.x, qTop.y);
          ctx.strokeStyle = '#10B981';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = 'rgba(7, 9, 14, 0.88)';
          ctx.strokeStyle = '#10B981';
          ctx.lineWidth = 1.2;
          const bx = qTop.x - 58;
          const by = qTop.y - 34;
          ctx.fillRect(bx, by, 116, 30);
          ctx.strokeRect(bx, by, 116, 30);

          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = '#34D399';
          ctx.textAlign = 'center';
          ctx.fillText(`QIBLA ${qiblaBearingDeg.toFixed(1)}°`, qTop.x, by + 13);
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '500 9.5px "JetBrains Mono", monospace';
          ctx.fillText(
            `${Math.round(qiblaDistanceKm).toLocaleString(isEn ? 'en-US' : 'fr-FR')} km`,
            qTop.x,
            by + 24
          );
          ctx.textAlign = 'left';
        }
      }

      const drawArc = (
        points: TrajectoryPoint[],
        stroke: string,
        lineWidth: number,
        dashed: boolean,
        showHourNodes: boolean
      ) => {
        ctx.beginPath();
        let started = false;
        for (const pt of points) {
          if (pt.altitude < -18) {
            started = false;
            continue;
          }
          const proj = projectCelestialPoint(pt.azimuth, pt.altitude, viewAzimuth, viewPitch, fovDeg, width, height);
          if (!proj.visible) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(proj.x, proj.y);
            started = true;
          } else {
            ctx.lineTo(proj.x, proj.y);
          }
        }
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.setLineDash(dashed ? [5, 5] : []);
        ctx.stroke();
        ctx.setLineDash([]);

        if (showHourNodes) {
          for (const pt of points) {
            if (pt.minutesLocal % 60 !== 0 || pt.altitude < 0) continue;
            const proj = projectCelestialPoint(pt.azimuth, pt.altitude, viewAzimuth, viewPitch, fovDeg, width, height);
            if (!proj.visible || proj.x < 20 || proj.x > width - 20 || proj.y < 30 || proj.y > height - 20) continue;
            ctx.beginPath();
            ctx.arc(proj.x, proj.y, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#07090E';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#FBBF24';
            ctx.stroke();

            ctx.font = '600 10px "JetBrains Mono", monospace';
            ctx.fillStyle = '#FEF3C7';
            ctx.textAlign = 'center';
            ctx.fillText(formatMinutesAsClock(pt.minutesLocal), proj.x, proj.y - 9);
            ctx.textAlign = 'left';
          }
        }
      };

      if (showSolstices) {
        drawArc(summerTrajectory, 'rgba(251, 191, 36, 0.35)', 1.25, true, false);
        drawArc(winterTrajectory, 'rgba(56, 189, 248, 0.38)', 1.25, true, false);
      }

      if (showAnalemma && analemma.length > 2) {
        ctx.beginPath();
        let started = false;
        for (const pt of analemma) {
          const proj = projectCelestialPoint(pt.azimuth, pt.altitude, viewAzimuth, viewPitch, fovDeg, width, height);
          if (!proj.visible) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(proj.x, proj.y);
            started = true;
          } else {
            ctx.lineTo(proj.x, proj.y);
          }
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      drawArc(dailyTrajectory, '#F59E0B', 2.4, false, true);

      const drawHorizonEvent = (label: string, az: number | null, min: number | null) => {
        if (az === null || min === null) return;
        const p = projectCelestialPoint(az, 0, viewAzimuth, viewPitch, fovDeg, width, height);
        if (!p.visible || p.x < 24 || p.x > width - 24) return;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#F59E0B';
        ctx.fill();
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FDE68A';
        ctx.textAlign = 'center';
        ctx.fillText(`${label} ${formatMinutesAsClock(min)}`, p.x, p.y - 10);
        ctx.textAlign = 'left';
      };
      drawHorizonEvent(isEn ? 'RISE' : 'LEVER', schedule.sunrise.azimuth, schedule.sunrise.minutesLocal);
      drawHorizonEvent(isEn ? 'SET' : 'COUCHER', schedule.sunset.azimuth, schedule.sunset.minutesLocal);

      const sunProj = projectCelestialPoint(
        solarPosition.azimuth,
        solarPosition.altitude,
        viewAzimuth,
        viewPitch,
        fovDeg,
        width,
        height
      );

      if (sunProj.visible && sunProj.forwardDot > 0.1) {
        const isAboveHorizon = solarPosition.altitude >= 0;
        const glowRadius = isAboveHorizon ? 36 : 22;
        const sunGrad = ctx.createRadialGradient(
          sunProj.x,
          sunProj.y,
          2,
          sunProj.x,
          sunProj.y,
          glowRadius
        );
        if (isAboveHorizon) {
          sunGrad.addColorStop(0, 'rgba(255, 251, 235, 1)');
          sunGrad.addColorStop(0.3, 'rgba(251, 191, 36, 0.85)');
          sunGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        } else {
          sunGrad.addColorStop(0, 'rgba(148, 163, 184, 0.8)');
          sunGrad.addColorStop(1, 'rgba(148, 163, 184, 0)');
        }
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(sunProj.x, sunProj.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isAboveHorizon ? '#FBBF24' : '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sunProj.x, sunProj.y, 18, 0, Math.PI * 2);
        ctx.stroke();

        const calloutX = Math.min(width - 156, Math.max(16, sunProj.x + 26));
        const calloutY = Math.min(height - 54, Math.max(46, sunProj.y - 12));
        ctx.fillStyle = 'rgba(7, 9, 14, 0.86)';
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
        ctx.lineWidth = 1;
        ctx.fillRect(calloutX, calloutY - 14, 142, 42);
        ctx.strokeRect(calloutX, calloutY - 14, 142, 42);

        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FBBF24';
        ctx.fillText(
          `ALT ${solarPosition.altitude >= 0 ? '+' : ''}${solarPosition.altitude.toFixed(2)}°`,
          calloutX + 8,
          calloutY + 2
        );
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(
          `AZ  ${solarPosition.azimuth.toFixed(2)}° ${solarPosition.compassDirection}`,
          calloutX + 8,
          calloutY + 18
        );
      } else {
        const dAz = shortestAngleDelta(solarPosition.azimuth, viewAzimuth);
        const dAlt = solarPosition.altitude - viewPitch;
        const angle = Math.atan2(-dAlt, dAz);
        const edgeMargin = 48;
        const indicatorX = width / 2 + Math.cos(angle) * Math.min(width / 2 - edgeMargin, 170);
        const indicatorY = height / 2 + Math.sin(angle) * Math.min(height / 2 - edgeMargin, 115);

        ctx.save();
        ctx.translate(indicatorX, indicatorY);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-8, -7);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-8, 7);
        ctx.closePath();
        ctx.fillStyle = '#F59E0B';
        ctx.fill();
        ctx.restore();

        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FDE68A';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${isEn ? 'SUN' : 'SOLEIL'} ${dAz >= 0 ? '→' : '←'} ${Math.abs(dAz).toFixed(0)}°`,
          indicatorX,
          indicatorY + 20
        );
        ctx.textAlign = 'left';
      }

      // Center Optical Crosshair
      const cx = width / 2;
      const cy = height / 2;
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 18, cy);
      ctx.lineTo(cx - 6, cy);
      ctx.moveTo(cx + 6, cy);
      ctx.lineTo(cx + 18, cy);
      ctx.moveTo(cx, cy - 18);
      ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6);
      ctx.lineTo(cx, cy + 18);
      ctx.stroke();

      // Top Compass Tape Ribbon
      ctx.fillStyle = 'rgba(7, 9, 14, 0.72)';
      ctx.fillRect(0, 0, width, 34);
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.9)';
      ctx.beginPath();
      ctx.moveTo(0, 34);
      ctx.lineTo(width, 34);
      ctx.stroke();

      const pxPerDeg = width / 90;
      for (let offset = -45; offset <= 45; offset += 5) {
        const tickAz = Math.round(viewAzimuth / 5) * 5 + offset;
        const diff = tickAz - viewAzimuth;
        const x = width / 2 + diff * pxPerDeg;
        if (x < 10 || x > width - 10) continue;
        const normAz = ((tickAz % 360) + 360) % 360;
        const isMajor = normAz % 15 === 0;
        ctx.strokeStyle = isMajor ? 'rgba(226, 232, 240, 0.65)' : 'rgba(148, 163, 184, 0.3)';
        ctx.beginPath();
        ctx.moveTo(x, 34);
        ctx.lineTo(x, isMajor ? 24 : 28);
        ctx.stroke();

        if (isMajor) {
          const text =
            normAz === 0
              ? 'N'
              : normAz === 90
              ? 'E'
              : normAz === 180
              ? 'S'
              : normAz === 270
              ? westLabel
              : `${normAz}°`;
          ctx.font = normAz % 90 === 0 ? '700 11px "JetBrains Mono", monospace' : '500 10px "JetBrains Mono", monospace';
          ctx.fillStyle = normAz % 90 === 0 ? '#F59E0B' : '#94A3B8';
          ctx.textAlign = 'center';
          ctx.fillText(text, x, 19);
          ctx.textAlign = 'left';
        }
      }

      // Qibla marker tick on compass tape
      if (showQiblaBeacon) {
        const qDelta = shortestAngleDelta(qiblaBearingDeg, viewAzimuth);
        if (Math.abs(qDelta) <= 44) {
          const qx = width / 2 + qDelta * pxPerDeg;
          ctx.fillStyle = '#10B981';
          ctx.beginPath();
          ctx.arc(qx, 30, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(width / 2, 34);
      ctx.lineTo(width / 2 - 4, 29);
      ctx.lineTo(width / 2 + 4, 29);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    solarPosition,
    dailyTrajectory,
    summerTrajectory,
    winterTrajectory,
    analemma,
    schedule,
    qiblaBearingDeg,
    qiblaDistanceKm,
    viewAzimuth,
    viewPitch,
    cameraActive,
    showSolstices,
    showAnalemma,
    showGrid,
    showObstacleLine,
    showQiblaBeacon,
    obstacleElevationDeg,
    isEn,
    westLabel,
  ]);

  return (
    <div className="flex flex-col border border-slate-800 bg-[#0B0F17]">
      {/* AR Viewport Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
          <span className="font-semibold text-slate-100">
            {isEn ? 'AR Horizon Finder' : 'Viseur Horizon RA'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            {isEn ? 'Heading' : 'Cap'} {viewAzimuth.toFixed(1)}° {azimuthToCompass(viewAzimuth, lang)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            {isEn ? 'Pitch' : 'Inclinaison'} {viewPitch >= 0 ? '+' : ''}
            {viewPitch.toFixed(1)}°
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={centerOnSun}
            className="inline-flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/25 whitespace-nowrap shrink-0"
          >
            <Crosshair className="h-3.5 w-3.5" />
            {isEn ? 'Center Sun' : 'Centrer Soleil'}
          </button>

          <button
            type="button"
            onClick={centerOnQibla}
            className="inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
          >
            <Compass className="h-3.5 w-3.5" />
            {isEn ? 'Aim Qibla' : 'Viser Qibla'}
          </button>

          <button
            type="button"
            onClick={toggleCamera}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              cameraActive
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600'
            }`}
          >
            {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
            {cameraActive
              ? isEn
                ? 'Stop Camera'
                : 'Arrêter caméra'
              : isEn
              ? 'AR Camera'
              : 'Caméra RA'}
          </button>

          <button
            type="button"
            onClick={toggleGyro}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              gyroActive
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            {gyroActive
              ? isEn
                ? 'Gyro Active'
                : 'Gyro actif'
              : isEn
              ? 'Gyro Compass'
              : 'Boussole Gyro'}
          </button>
        </div>
      </div>

      {cameraError && (
        <div className="border-b border-amber-500/30 bg-amber-950/30 px-4 py-2 text-xs text-amber-200">
          {cameraError}
        </div>
      )}

      {/* Main Interactive AR Canvas Stage */}
      <div
        ref={containerRef}
        className="relative h-[430px] w-full overflow-hidden bg-[#050810] select-none sm:h-[490px]"
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        />
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute inset-0 h-full w-full touch-none ${isDragging ? 'cursor-grabbing' : 'cursor-crosshair'}`}
        />

        <div className="pointer-events-none absolute bottom-3 left-3 border border-slate-800/90 bg-[#07090E]/85 px-3 py-2 text-xs">
          <div className="font-medium text-slate-200">{locationLabel}</div>
          <div className="mt-0.5 font-mono tabular-nums text-slate-400">
            {isEn ? 'Local time' : 'Heure locale'} {localClockDisplay} · {isEn ? 'Phase:' : 'Phase :'}{' '}
            {solarPosition.solarPhase}
          </div>
        </div>

        <div className="absolute bottom-3 right-3 flex items-center border border-slate-800 bg-[#07090E]/90">
          {[
            { label: 'N', az: 0 },
            { label: 'E', az: 90 },
            { label: 'S', az: 180 },
            { label: westLabel, az: 270 },
          ].map((dir) => (
            <button
              key={dir.label}
              type="button"
              onClick={() => {
                setGyroActive(false);
                setViewAzimuth(dir.az);
                setViewPitch(18);
              }}
              className="px-2.5 py-1.5 font-mono text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-amber-300 whitespace-nowrap"
            >
              {dir.label}
            </button>
          ))}
        </div>
      </div>

      {/* AR Layer Controls & Horizon Obstruction Analyzer */}
      <div className="grid grid-cols-1 gap-4 border-t border-slate-800 bg-[#090D15] p-4 lg:grid-cols-12 lg:items-center">
        <div className="flex flex-wrap items-center gap-2 lg:col-span-7">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 mr-1">
            <Layers className="h-3.5 w-3.5" />
            {isEn ? 'Layers:' : 'Calques :'}
          </span>
          <button
            type="button"
            onClick={() => setShowSolstices((v) => !v)}
            className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showSolstices
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-800 bg-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Solstices
          </button>
          <button
            type="button"
            onClick={() => setShowAnalemma((v) => !v)}
            className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showAnalemma
                ? 'border-pink-500/40 bg-pink-500/10 text-pink-200'
                : 'border-slate-800 bg-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {isEn ? 'Annual Analemma' : 'Analemme annuel'}
          </button>
          <button
            type="button"
            onClick={() => setShowQiblaBeacon((v) => !v)}
            className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showQiblaBeacon
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-slate-800 bg-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {isEn ? 'Qibla Beacon' : 'Balise Qibla'}
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showGrid
                ? 'border-slate-600 bg-slate-800 text-slate-100'
                : 'border-slate-800 bg-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="mr-1 inline h-3 w-3" />
            {isEn ? 'Grid & -18°' : 'Grille & -18°'}
          </button>
          <button
            type="button"
            onClick={() => setShowObstacleLine((v) => !v)}
            className={`border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showObstacleLine
                ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                : 'border-slate-800 bg-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Obstruction
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-4 lg:pt-0">
          <div className="flex items-center gap-2">
            <Mountain className="h-3.5 w-3.5 text-cyan-400" />
            <label htmlFor="obstacle-slider" className="text-xs text-slate-300 whitespace-nowrap">
              {isEn ? 'Horizon mask' : 'Masque d’horizon'}
            </label>
          </div>
          <input
            id="obstacle-slider"
            type="range"
            min={0}
            max={45}
            step={1}
            value={obstacleElevationDeg}
            onChange={(e) => onObstacleElevationChange(Number(e.target.value))}
            className="helioscope-slider w-28 sm:w-32"
          />
          <div className="font-mono text-xs tabular-nums text-cyan-300 whitespace-nowrap">
            +{obstacleElevationDeg}° · {unshadedHours.toFixed(1)}h {isEn ? 'clear' : 'dégagées'}
          </div>
        </div>
      </div>
    </div>
  );
};
