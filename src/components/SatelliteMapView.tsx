import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Compass, Layers, Radar, SunMedium } from 'lucide-react';
import type { DailySolarSchedule, GeoLocation, Language, SolarPosition } from '../types/helioscope';
import { destinationPoint } from '../utils/solarMath';

type BaseLayerMode = 'hybrid' | 'satellite' | 'topo';
type NasaOverlayMode = 'OFF' | 'MODIS_TRUE_COLOR' | 'MODIS_AEROSOL';

interface SatelliteMapViewProps {
  lang: Language;
  location: GeoLocation;
  solarPosition: SolarPosition;
  schedule: DailySolarSchedule;
  qiblaBearingDeg: number;
  referenceHeightMeters: number;
  onReferenceHeightChange: (meters: number) => void;
  onMapClickLocation: (lat: number, lng: number) => void;
}

/**
 * Returns a recent valid NASA GIBS date (2 days prior to today to guarantee tile availability).
 */
function getRecentNasaGibsDate(): string {
  const d = new Date(Date.now() - 2 * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export const SatelliteMapView: React.FC<SatelliteMapViewProps> = ({
  lang,
  location,
  solarPosition,
  schedule,
  qiblaBearingDeg,
  referenceHeightMeters,
  onReferenceHeightChange,
  onMapClickLocation,
}) => {
  const isEn = lang === 'en';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<L.TileLayer[]>([]);
  const nasaLayerRef = useRef<L.TileLayer | null>(null);
  const vectorGroupRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClickLocation);

  const [baseMode, setBaseMode] = useState<BaseLayerMode>('hybrid');
  const [nasaOverlay, setNasaOverlay] = useState<NasaOverlayMode>('OFF');
  const [showSolarRays, setShowSolarRays] = useState(true);
  const [showQiblaRay, setShowQiblaRay] = useState(true);

  useEffect(() => {
    onClickRef.current = onMapClickLocation;
  }, [onMapClickLocation]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [location.lat, location.lng],
      zoom: 16,
      zoomControl: true,
      attributionControl: true,
    });

    const vectorGroup = L.layerGroup().addTo(map);
    vectorGroupRef.current = vectorGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      onClickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    const invalidate = () => map.invalidateSize({ animate: false });
    const rafId = window.requestAnimationFrame(invalidate);
    const timerId = window.setTimeout(invalidate, 250);
    const ro = new ResizeObserver(invalidate);
    ro.observe(mapContainerRef.current);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      vectorGroupRef.current = null;
    };
  }, []);

  // Pan map smoothly when target coordinate changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([location.lat, location.lng], Math.max(map.getZoom(), 14), { animate: true });
  }, [location.lat, location.lng]);

  // Swap open satellite / hybrid / topographic tile layers with automatic OSM fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    baseLayersRef.current.forEach((l) => map.removeLayer(l));
    baseLayersRef.current = [];

    let fallbackApplied = false;
    let errorCount = 0;

    const attachOsmFallback = (primaryLayer: L.TileLayer) => {
      primaryLayer.on('tileerror', () => {
        errorCount += 1;
        if (errorCount >= 4 && !fallbackApplied && mapRef.current) {
          fallbackApplied = true;
          const osmFallback = L.tileLayer('/api/tiles/osm/{z}/{x}/{y}', {
            maxZoom: 19,
            attribution: '© contributeurs OpenStreetMap',
          }).addTo(mapRef.current);
          baseLayersRef.current.push(osmFallback);
        }
      });
    };

    if (baseMode === 'satellite' || baseMode === 'hybrid') {
      const esriSat = L.tileLayer('/api/tiles/esri/{z}/{x}/{y}', {
        maxZoom: 19,
        attribution: 'Imagerie © Esri, Maxar, Earthstar Geographics',
      }).addTo(map);
      attachOsmFallback(esriSat);
      baseLayersRef.current.push(esriSat);

      if (baseMode === 'hybrid') {
        const labels = L.tileLayer('/api/tiles/carto_labels/{z}/{x}/{y}', {
          maxZoom: 19,
          attribution: '© OpenStreetMap, CARTO',
        }).addTo(map);
        baseLayersRef.current.push(labels);
      }
    } else {
      const topo = L.tileLayer('/api/tiles/topo/{z}/{x}/{y}', {
        maxZoom: 17,
        attribution: '© OpenTopoMap, contributeurs OpenStreetMap',
      }).addTo(map);
      attachOsmFallback(topo);
      baseLayersRef.current.push(topo);
    }

    map.invalidateSize({ animate: false });
  }, [baseMode]);

  // Toggle NASA GIBS Earth Observation Satellite Remote Sensing Layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (nasaLayerRef.current) {
      map.removeLayer(nasaLayerRef.current);
      nasaLayerRef.current = null;
    }

    if (nasaOverlay === 'OFF') return;

    const gibsDate = getRecentNasaGibsDate();
    if (nasaOverlay === 'MODIS_TRUE_COLOR') {
      const layer = L.tileLayer(
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${gibsDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
        {
          maxNativeZoom: 9,
          maxZoom: 18,
          opacity: 0.72,
          attribution: 'NASA GIBS MODIS Terra',
        }
      ).addTo(map);
      nasaLayerRef.current = layer;
      if (map.getZoom() > 9) map.setZoom(7);
    } else if (nasaOverlay === 'MODIS_AEROSOL') {
      const layer = L.tileLayer(
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_Aerosol/default/${gibsDate}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`,
        {
          maxNativeZoom: 6,
          maxZoom: 16,
          opacity: 0.65,
          attribution: 'NASA GIBS Aerosol Optical Depth',
        }
      ).addTo(map);
      nasaLayerRef.current = layer;
      if (map.getZoom() > 6) map.setZoom(5);
    }
  }, [nasaOverlay]);

  // Draw Solar Vectors, Cast Shadow, Qibla Geodesic Line, and Center Pin
  useEffect(() => {
    const group = vectorGroupRef.current;
    if (!group) return;

    group.clearLayers();

    const origin: [number, number] = [location.lat, location.lng];
    const rayDistance = 240; // meters

    // Center observation pin
    L.circleMarker(origin, {
      radius: 7,
      color: '#F59E0B',
      weight: 2.5,
      fillColor: '#07090E',
      fillOpacity: 1,
    })
      .bindTooltip(location.name, { direction: 'top', offset: [0, -8] })
      .addTo(group);

    // Subtle reference radius ring
    L.circle(origin, {
      radius: 120,
      color: '#94A3B8',
      weight: 1,
      opacity: 0.35,
      dashArray: '4 6',
      fill: false,
      interactive: false,
    }).addTo(group);

    if (showSolarRays) {
      // Sunrise bearing
      if (schedule.sunrise.azimuth !== null) {
        const end = destinationPoint(location.lat, location.lng, schedule.sunrise.azimuth, rayDistance);
        L.polyline([origin, [end.lat, end.lng]], {
          color: '#FDE68A',
          weight: 2,
          opacity: 0.75,
          dashArray: '6 6',
          interactive: false,
        }).addTo(group);
      }

      // Sunset bearing
      if (schedule.sunset.azimuth !== null) {
        const end = destinationPoint(location.lat, location.lng, schedule.sunset.azimuth, rayDistance);
        L.polyline([origin, [end.lat, end.lng]], {
          color: '#F97316',
          weight: 2,
          opacity: 0.75,
          dashArray: '6 6',
          interactive: false,
        }).addTo(group);
      }

      // Live Sun azimuth ray
      if (solarPosition.altitude > -6) {
        const end = destinationPoint(location.lat, location.lng, solarPosition.azimuth, rayDistance * 1.15);
        L.polyline([origin, [end.lat, end.lng]], {
          color: solarPosition.altitude >= 0 ? '#F59E0B' : '#94A3B8',
          weight: 3.5,
          opacity: 0.95,
          interactive: false,
        }).addTo(group);

        L.circleMarker([end.lat, end.lng], {
          radius: 5,
          color: '#07090E',
          weight: 1.5,
          fillColor: '#FBBF24',
          fillOpacity: 1,
          interactive: false,
        }).addTo(group);
      }

      // Cast Shadow Vector
      if (solarPosition.shadowRatio !== null && solarPosition.altitude > 0.5) {
        const shadowMeters = Math.min(350, solarPosition.shadowRatio * referenceHeightMeters);
        const end = destinationPoint(location.lat, location.lng, solarPosition.shadowAzimuth, shadowMeters);
        L.polyline([origin, [end.lat, end.lng]], {
          color: '#22D3EE',
          weight: 4,
          opacity: 0.9,
          interactive: false,
        }).addTo(group);
      }
    }

    // Qibla Bearing Vector toward Makkah
    if (showQiblaRay) {
      const endQibla = destinationPoint(location.lat, location.lng, qiblaBearingDeg, rayDistance * 1.25);
      L.polyline([origin, [endQibla.lat, endQibla.lng]], {
        color: '#10B981',
        weight: 2.5,
        opacity: 0.9,
        dashArray: '8 4',
        interactive: false,
      }).addTo(group);

      L.circleMarker([endQibla.lat, endQibla.lng], {
        radius: 4.5,
        color: '#07090E',
        weight: 1.5,
        fillColor: '#10B981',
        fillOpacity: 1,
        interactive: false,
      }).addTo(group);
    }
  }, [
    location.lat,
    location.lng,
    location.name,
    solarPosition.azimuth,
    solarPosition.altitude,
    solarPosition.shadowAzimuth,
    solarPosition.shadowRatio,
    schedule.sunrise.azimuth,
    schedule.sunset.azimuth,
    qiblaBearingDeg,
    referenceHeightMeters,
    showSolarRays,
    showQiblaRay,
  ]);

  const shadowLengthMeters =
    solarPosition.shadowRatio !== null
      ? solarPosition.shadowRatio * referenceHeightMeters
      : null;

  return (
    <div className="flex flex-col border border-slate-800 bg-[#0B0F17]">
      {/* Map Controls Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-slate-100">
            {isEn ? 'Solar & Qibla Satellite Map' : 'Carte satellite solaire et Qibla'}
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="text-slate-400">
            {isEn
              ? 'Esri World Imagery + NASA GIBS · Click map to sample'
              : 'Esri World Imagery + NASA GIBS · Cliquer pour échantillonner'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center border border-slate-800 bg-[#07090E] p-0.5">
            {(
              [
                { id: 'hybrid', label: isEn ? 'Hybrid' : 'Hybride' },
                { id: 'satellite', label: 'Satellite' },
                { id: 'topo', label: 'Topo' },
              ] as Array<{ id: BaseLayerMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBaseMode(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  baseMode === opt.id
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSolarRays((v) => !v)}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showSolarRays
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                : 'border-slate-800 bg-[#07090E] text-slate-400 hover:text-slate-200'
            }`}
          >
            <SunMedium className="h-3.5 w-3.5" />
            {isEn ? 'Sun & Shadow' : 'Soleil & Ombre'}
          </button>

          <button
            type="button"
            onClick={() => setShowQiblaRay((v) => !v)}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showQiblaRay
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-[#07090E] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            {isEn ? 'Qibla Axis' : 'Axe Qibla'}
          </button>
        </div>
      </div>

      {/* Leaflet Satellite Canvas */}
      <div className="relative h-[440px] w-full bg-[#0B1220] sm:h-[500px]">
        <div ref={mapContainerRef} className="absolute inset-0 z-0" />

        {/* Legend HUD Overlay */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] border border-slate-800 bg-[#07090E]/90 px-3 py-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 bg-amber-500" />
              {isEn ? 'Solar azimuth' : 'Azimut solaire'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 bg-cyan-400" />
              {isEn ? 'Shadow' : 'Ombre'} (
              {shadowLengthMeters !== null
                ? `${shadowLengthMeters.toFixed(1)} m`
                : isEn
                ? 'Night'
                : 'Nuit'}
              )
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 border-b-2 border-dashed border-emerald-400" />
              Qibla ({qiblaBearingDeg.toFixed(1)}°)
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Shadow Calibrator & NASA GIBS Satellite Remote Sensing Layer Bar */}
      <div className="grid grid-cols-1 gap-4 border-t border-slate-800 bg-[#090D15] p-4 lg:grid-cols-12 lg:items-center">
        <div className="flex flex-wrap items-center gap-3 lg:col-span-6">
          <label htmlFor="ref-height" className="text-xs text-slate-300 whitespace-nowrap">
            {isEn ? 'Structure height' : 'Hauteur structure'}
          </label>
          <input
            id="ref-height"
            type="range"
            min={2}
            max={60}
            step={1}
            value={referenceHeightMeters}
            onChange={(e) => onReferenceHeightChange(Number(e.target.value))}
            className="helioscope-slider w-28 sm:w-36"
          />
          <span className="font-mono text-xs tabular-nums text-amber-300 whitespace-nowrap">
            {referenceHeightMeters} m → {isEn ? 'Shadow' : 'Ombre'}{' '}
            {shadowLengthMeters !== null
              ? `${shadowLengthMeters.toFixed(1)} m`
              : isEn
              ? 'None'
              : 'Aucune'}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 lg:col-span-6 lg:justify-end lg:border-t-0 lg:border-l lg:pl-4 lg:pt-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap">
            <Radar className="h-3.5 w-3.5 text-cyan-400" />
            {isEn ? 'NASA GIBS Satellite:' : 'Satellite NASA GIBS :'}
          </span>
          <div className="flex items-center border border-slate-800 bg-[#07090E] p-0.5">
            {(
              [
                { id: 'OFF', label: isEn ? 'Off' : 'Désactivé' },
                { id: 'MODIS_TRUE_COLOR', label: isEn ? 'MODIS Clouds/RGB' : 'MODIS Nuages/RVB' },
                { id: 'MODIS_AEROSOL', label: isEn ? 'Aerosols (AOD)' : 'Aérosols (AOD)' },
              ] as Array<{ id: NasaOverlayMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setNasaOverlay(opt.id)}
                className={`px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  nasaOverlay === opt.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
