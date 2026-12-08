import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Crosshair,
  LocateFixed,
  MapPin,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { searchLocationsOpenMeteo } from '../services/remoteSensingApi';
import type { GeocodingResult, GeoLocation, Language } from '../types/helioscope';
import { computeQibla, KAABA_LAT, KAABA_LNG } from '../utils/prayerMath';
import { azimuthToCompass, computeSolarPosition, destinationPoint } from '../utils/solarMath';

type PickerBaseLayer = 'hybrid' | 'satellite' | 'plan' | 'topo';

interface MapPositionPickerProps {
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  initialLocation: GeoLocation;
  canCancel?: boolean;
  onCancel?: () => void;
  onConfirmPosition: (location: GeoLocation) => void;
}

const QUICK_PRESETS_FR: GeoLocation[] = [
  { lat: 48.8566, lng: 2.3522, name: 'Paris, France', elevationMeters: 35 },
  { lat: 14.7167, lng: -17.4677, name: 'Dakar, Sénégal', elevationMeters: 22 },
  { lat: 21.4225, lng: 39.8262, name: 'La Mecque, Arabie saoudite', elevationMeters: 277 },
  { lat: 33.5731, lng: -7.5898, name: 'Casablanca, Maroc', elevationMeters: 50 },
  { lat: 45.5017, lng: -73.5673, name: 'Montréal, Canada', elevationMeters: 36 },
  { lat: 51.5074, lng: -0.1278, name: 'Londres, Royaume-Uni', elevationMeters: 15 },
];

const QUICK_PRESETS_EN: GeoLocation[] = [
  { lat: 48.8566, lng: 2.3522, name: 'Paris, France', elevationMeters: 35 },
  { lat: 14.7167, lng: -17.4677, name: 'Dakar, Senegal', elevationMeters: 22 },
  { lat: 21.4225, lng: 39.8262, name: 'Makkah, Saudi Arabia', elevationMeters: 277 },
  { lat: 33.5731, lng: -7.5898, name: 'Casablanca, Morocco', elevationMeters: 50 },
  { lat: 45.5017, lng: -73.5673, name: 'Montreal, Canada', elevationMeters: 36 },
  { lat: 51.5074, lng: -0.1278, name: 'London, United Kingdom', elevationMeters: 15 },
];

function formatCoordinateLabel(lat: number, lng: number, lang: Language): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const eo = lng >= 0 ? 'E' : lang === 'en' ? 'W' : 'O';
  return `Point (${Math.abs(lat).toFixed(4)}°${ns}, ${Math.abs(lng).toFixed(4)}°${eo})`;
}

/**
 * Generates an interpolated great-circle polyline from (lat1, lng1) to (lat2, lng2)
 * so the Qibla axis renders with geodesic fidelity across continental zoom levels.
 */
function buildGeodesicPoints(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  steps = 36
): Array<[number, number]> {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const phi1 = lat1 * toRad;
  const lam1 = lng1 * toRad;
  const phi2 = lat2 * toRad;
  const lam2 = lng2 * toRad;

  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.pow(Math.sin((phi2 - phi1) / 2), 2) +
          Math.cos(phi1) * Math.cos(phi2) * Math.pow(Math.sin((lam2 - lam1) / 2), 2)
      )
    );

  if (d < 1e-6) return [[lat1, lng1]];

  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(phi1) * Math.cos(lam1) + B * Math.cos(phi2) * Math.cos(lam2);
    const y = A * Math.cos(phi1) * Math.sin(lam1) + B * Math.cos(phi2) * Math.sin(lam2);
    const z = A * Math.sin(phi1) + B * Math.sin(phi2);
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
    const lng = Math.atan2(y, x) * toDeg;
    pts.push([lat, lng]);
  }
  return pts;
}

export const MapPositionPicker: React.FC<MapPositionPickerProps> = ({
  lang,
  onLanguageChange,
  initialLocation,
  canCancel = false,
  onCancel,
  onConfirmPosition,
}) => {
  const isEn = lang === 'en';
  const quickPresets = isEn ? QUICK_PRESETS_EN : QUICK_PRESETS_FR;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayersRef = useRef<L.TileLayer[]>([]);
  const markerRef = useRef<L.Marker | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const langRef = useRef<Language>(lang);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const [draft, setDraft] = useState<GeoLocation>(initialLocation);
  const [latInput, setLatInput] = useState<string>(initialLocation.lat.toFixed(5));
  const [lngInput, setLngInput] = useState<string>(initialLocation.lng.toFixed(5));
  const [coordError, setCoordError] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [baseMode, setBaseMode] = useState<PickerBaseLayer>('hybrid');

  // City search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Live solar & Qibla preview for the pinned coordinate
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const previewSolar = useMemo(
    () => computeSolarPosition(nowMs, draft.lat, draft.lng, draft.elevationMeters ?? 0, lang),
    [nowMs, draft.lat, draft.lng, draft.elevationMeters, lang]
  );

  const previewQibla = useMemo(() => computeQibla(draft.lat, draft.lng), [draft.lat, draft.lng]);

  const updateDraftCoords = useCallback(
    (lat: number, lng: number, name?: string, elevationMeters?: number, flyZoom?: number) => {
      const clampedLat = Math.max(-85, Math.min(85, lat));
      const normalizedLng = ((((lng + 180) % 360) + 360) % 360) - 180;
      const next: GeoLocation = {
        lat: clampedLat,
        lng: normalizedLng,
        name: name ?? formatCoordinateLabel(clampedLat, normalizedLng, langRef.current),
        elevationMeters,
      };
      setDraft(next);
      setLatInput(clampedLat.toFixed(5));
      setLngInput(normalizedLng.toFixed(5));
      setCoordError(null);
      setGeoMessage(null);

      if (mapRef.current && flyZoom !== undefined) {
        mapRef.current.flyTo([clampedLat, normalizedLng], flyZoom, { duration: 0.75 });
      }
    },
    []
  );

  // Debounced geocoding search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const items = await searchLocationsOpenMeteo(trimmed, controller.signal, lang);
        if (!controller.signal.aborted) {
          setResults(items);
          setIsSearching(false);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setSearchError(
          lang === 'en' ? 'Geocoding service unavailable.' : 'Service de géocodage indisponible.'
        );
        setResults([]);
        setIsSearching(false);
      }
    }, 280);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, lang]);

  // Initialize interactive Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [initialLocation.lat, initialLocation.lng],
      zoom: 5,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: true,
      worldCopyJump: true,
    });

    const overlayGroup = L.layerGroup().addTo(map);
    overlayGroupRef.current = overlayGroup;

    const pinIcon = L.divIcon({
      className: 'helioscope-picker-pin',
      html: `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
        <div style="position:absolute;inset:0;border:2px solid #F59E0B;border-radius:9999px;background:rgba(245,158,11,0.18);"></div>
        <div style="width:8px;height:8px;border-radius:9999px;background:#F59E0B;border:2px solid #07090E;"></div>
      </div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    const marker = L.marker([initialLocation.lat, initialLocation.lng], {
      draggable: true,
      icon: pinIcon,
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      updateDraftCoords(pos.lat, pos.lng);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      updateDraftCoords(e.latlng.lat, e.latlng.lng);
    });

    markerRef.current = marker;
    mapRef.current = map;

    // Ensure Leaflet recalculates viewport dimensions after flex/iframe layout settles
    const invalidate = () => {
      map.invalidateSize({ animate: false });
    };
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
      markerRef.current = null;
      overlayGroupRef.current = null;
    };
  }, []);

  // Swap tile base layers with automatic fallback if primary imagery host is blocked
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
    } else if (baseMode === 'plan') {
      const osm = L.tileLayer('/api/tiles/osm/{z}/{x}/{y}', {
        maxZoom: 19,
        attribution: '© contributeurs OpenStreetMap',
      }).addTo(map);
      baseLayersRef.current.push(osm);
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

  // Sync draggable marker, Qibla geodesic curve, and local solar azimuth indicator
  useEffect(() => {
    const marker = markerRef.current;
    const group = overlayGroupRef.current;
    if (!marker || !group) return;

    marker.setLatLng([draft.lat, draft.lng]);
    group.clearLayers();

    // Geodesic line toward Kaaba (La Mecque)
    const qiblaArc = buildGeodesicPoints(draft.lat, draft.lng, KAABA_LAT, KAABA_LNG, 36);
    L.polyline(qiblaArc, {
      color: '#10B981',
      weight: 2,
      opacity: 0.8,
      dashArray: '6 5',
      interactive: false,
    }).addTo(group);

    // Subtle Kaaba destination dot
    L.circleMarker([KAABA_LAT, KAABA_LNG], {
      radius: 4.5,
      color: '#10B981',
      weight: 1.5,
      fillColor: '#07090E',
      fillOpacity: 1,
      interactive: false,
    })
      .bindTooltip(isEn ? 'Makkah (Kaaba)' : 'La Mecque (Kaaba)', { direction: 'top', offset: [0, -6] })
      .addTo(group);

    // Local solar direction indicator (short 35 km directional ray visible at regional zoom)
    if (previewSolar.altitude > -6) {
      const sunTip = destinationPoint(draft.lat, draft.lng, previewSolar.azimuth, 35000);
      L.polyline(
        [
          [draft.lat, draft.lng],
          [sunTip.lat, sunTip.lng],
        ],
        {
          color: '#F59E0B',
          weight: 2.5,
          opacity: 0.9,
          interactive: false,
        }
      ).addTo(group);
    }
  }, [draft.lat, draft.lng, previewSolar.azimuth, previewSolar.altitude, isEn]);

  const handleSelectCity = (item: GeocodingResult) => {
    const labelParts = [item.name, item.admin1, item.country].filter(Boolean);
    updateDraftCoords(
      item.latitude,
      item.longitude,
      labelParts.slice(0, 2).join(', '),
      typeof item.elevation === 'number' ? Math.max(0, Math.round(item.elevation)) : undefined,
      11
    );
    setQuery('');
    setResults([]);
    setIsSearchOpen(false);
  };

  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(latInput);
    const lng = Number(lngInput);
    if (!Number.isFinite(lat) || lat < -85 || lat > 85) {
      setCoordError(
        isEn
          ? 'Latitude must be between -85° and +85°.'
          : 'La latitude doit être comprise entre -85° et +85°.'
      );
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setCoordError(
        isEn
          ? 'Longitude must be between -180° and +180°.'
          : 'La longitude doit être comprise entre -180° et +180°.'
      );
      return;
    }
    updateDraftCoords(lat, lng, undefined, undefined, 10);
  };

  const handleUseGps = () => {
    setGeoMessage(null);
    if (!navigator.geolocation) {
      setGeoMessage(
        isEn
          ? 'Geolocation is not supported by this browser.'
          : 'La géolocalisation n’est pas prise en charge par ce navigateur.'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, altitude } = pos.coords;
        updateDraftCoords(
          latitude,
          longitude,
          isEn ? 'My GPS Position' : 'Ma position GPS',
          typeof altitude === 'number' && Number.isFinite(altitude)
            ? Math.max(0, Math.round(altitude))
            : undefined,
          12
        );
      },
      () => {
        setGeoMessage(
          isEn
            ? 'GPS access denied. Click directly on the map or search for a city.'
            : 'Accès GPS refusé. Cliquez directement sur la carte ou recherchez une ville.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#07090E] text-slate-100">
      {/* Compact Top Bar */}
      <header className="border-b border-slate-800 bg-[#07090E]">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap">
              Helioscope
            </span>
            <span aria-hidden="true" className="hidden text-slate-700 sm:inline">
              |
            </span>
            <span className="hidden truncate text-xs text-slate-400 sm:inline">
              {isEn
                ? 'Choose your position on the map to compute solar ephemeris, prayer times, and satellite telemetry'
                : 'Choisissez votre position sur la carte pour calculer les éphémérides solaires, les prières et la télédétection'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Compact FR / EN Switcher */}
            <div
              role="group"
              aria-label={isEn ? 'Language' : 'Langue'}
              className="flex items-center border border-slate-800 bg-[#0B0F17] p-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                onClick={() => onLanguageChange('fr')}
                className={`px-2 py-1 font-semibold transition-colors ${
                  lang === 'fr' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                FR
              </button>
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`px-2 py-1 font-semibold transition-colors ${
                  lang === 'en' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                EN
              </button>
            </div>

            {canCancel && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? 'Back to Dashboard' : 'Retour au tableau de bord'}
              </button>
            ) : (
              <span className="hidden font-mono text-xs tabular-nums text-amber-400 whitespace-nowrap shrink-0 sm:inline">
                {isEn ? 'Step 1 · Earth Position' : 'Étape 1 · Position sur Terre'}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Split: Interactive Map Canvas + Right Calibration & Validation Panel */}
      <div className="flex flex-1 flex-col lg:flex-row">
        {/* Interactive Full-Height Satellite Map */}
        <div className="relative h-[460px] w-full shrink-0 bg-[#0B1220] sm:h-[520px] lg:h-[calc(100vh-56px)] lg:flex-1">
          <div ref={mapContainerRef} className="absolute inset-0 z-0" />

          {/* Top-right Base Layer Switcher */}
          <div className="absolute right-3 top-3 z-[400] flex items-center border border-slate-700 bg-[#07090E]/92 p-0.5 backdrop-blur-sm">
            {(
              [
                { id: 'hybrid', label: isEn ? 'Hybrid' : 'Hybride' },
                { id: 'satellite', label: 'Satellite' },
                { id: 'plan', label: isEn ? 'Map' : 'Plan' },
                { id: 'topo', label: 'Topo' },
              ] as Array<{ id: PickerBaseLayer; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBaseMode(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  baseMode === opt.id
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Bottom-left Map Instruction & Vector Legend */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[400] border border-slate-800 bg-[#07090E]/90 px-3.5 py-2.5 text-xs text-slate-300 backdrop-blur-sm">
            <div className="flex items-center gap-2 font-medium text-slate-100">
              <Crosshair className="h-3.5 w-3.5 text-amber-400" />
              {isEn
                ? 'Click anywhere on the map or drag the pin'
                : 'Cliquez n’importe où sur la carte ou faites glisser le marqueur'}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3.5 bg-amber-500" />
                {isEn ? 'Live sun direction' : 'Direction du soleil'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3.5 border-b-2 border-dashed border-emerald-400" />
                {isEn ? 'Qibla great-circle axis (Makkah)' : 'Axe géodésique Qibla (La Mecque)'}
              </span>
            </div>
          </div>
        </div>

        {/* Right Position Confirmation & Live Preview Panel */}
        <aside className="flex w-full flex-col justify-between border-t border-slate-800 bg-[#0B0F17] p-5 lg:w-[410px] lg:shrink-0 lg:border-l lg:border-t-0 lg:overflow-y-auto lg:h-[calc(100vh-56px)]">
          <div className="space-y-5">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-100">
                {isEn ? 'Observation Position' : 'Position d’observation'}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {isEn
                  ? 'Place the marker on any location on Earth. All solar curves, AR horizon overlays, prayer time schedules, and NASA & Open-Meteo satellite telemetry will compute for this exact coordinate.'
                  : 'Placez le repère sur le lieu à étudier. Toutes les courbes solaires, la vue en réalité augmentée, les horaires de prière et les données satellites NASA & Open-Meteo seront traités pour ce point exact.'}
              </p>
            </div>

            {/* City Search Input */}
            <div className="space-y-1.5">
              <label htmlFor="picker-city-search" className="block text-xs font-medium text-slate-300">
                {isEn ? 'Search a city or place' : 'Rechercher une ville ou un lieu'}
              </label>
              <div className="relative">
                <div className="flex items-center border border-slate-700 bg-[#07090E] px-3 focus-within:border-amber-500/70">
                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <input
                    id="picker-city-search"
                    type="text"
                    value={query}
                    onFocus={() => setIsSearchOpen(true)}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setIsSearchOpen(true);
                    }}
                    placeholder={
                      isEn ? 'Paris, London, Dakar, Montreal...' : 'Paris, Alger, Dakar, Montréal...'
                    }
                    className="w-full bg-transparent py-2.5 pl-2.5 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setResults([]);
                      }}
                      aria-label={isEn ? 'Clear search' : 'Effacer la recherche'}
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {isSearchOpen && (results.length > 0 || isSearching || searchError) && (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto border border-slate-700 bg-[#0C111C] shadow-xl">
                    {isSearching && (
                      <div className="px-3 py-2 text-xs text-slate-400">
                        {isEn ? 'Searching global gazetteer...' : 'Recherche mondiale en cours...'}
                      </div>
                    )}
                    {searchError && <div className="px-3 py-2 text-xs text-amber-300">{searchError}</div>}
                    {results.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectCity(item)}
                        className="flex w-full items-start justify-between gap-2 border-b border-slate-800/80 px-3 py-2 text-left text-xs text-slate-200 transition-colors last:border-b-0 hover:bg-slate-800/70"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-100">{item.name}</div>
                            <div className="truncate text-[11px] text-slate-400">
                              {[item.admin1, item.country].filter(Boolean).join(', ')}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                          {item.latitude.toFixed(2)}°, {item.longitude.toFixed(2)}°
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Location Presets + GPS */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">
                  {isEn ? 'Quick benchmarks' : 'Repères rapides'}
                </span>
                <button
                  type="button"
                  onClick={handleUseGps}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 transition-colors hover:text-amber-300 whitespace-nowrap"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                  {isEn ? 'My GPS position' : 'Ma position GPS'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {quickPresets.map((city) => {
                  const isActive =
                    Math.abs(draft.lat - city.lat) < 0.05 && Math.abs(draft.lng - city.lng) < 0.05;
                  return (
                    <button
                      key={city.name}
                      type="button"
                      onClick={() =>
                        updateDraftCoords(city.lat, city.lng, city.name, city.elevationMeters, 11)
                      }
                      className={`truncate border px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-[#07090E] text-slate-300 hover:border-slate-600 hover:text-white'
                      }`}
                    >
                      {city.name.split(',')[0]}
                    </button>
                  );
                })}
              </div>
              {geoMessage && (
                <p className="border border-amber-500/30 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                  {geoMessage}
                </p>
              )}
            </div>

            {/* Selected Coordinate Fine-Tuning Form */}
            <form
              onSubmit={handleApplyManualCoords}
              className="space-y-2.5 border border-slate-800 bg-[#07090E] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-slate-100" title={draft.name}>
                  {draft.name}
                </span>
                <button
                  type="submit"
                  className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
                >
                  {isEn ? 'Apply Lat/Lng' : 'Appliquer Lat/Lng'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="picker-lat" className="block text-[11px] text-slate-400">
                    Latitude (°)
                  </label>
                  <input
                    id="picker-lat"
                    type="number"
                    step="0.0001"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    className="mt-1 w-full border border-slate-800 bg-[#0B0F17] px-2 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="picker-lng" className="block text-[11px] text-slate-400">
                    Longitude (°)
                  </label>
                  <input
                    id="picker-lng"
                    type="number"
                    step="0.0001"
                    value={lngInput}
                    onChange={(e) => setLngInput(e.target.value)}
                    className="mt-1 w-full border border-slate-800 bg-[#0B0F17] px-2 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
                  />
                </div>
              </div>
              {coordError && <p className="text-[11px] text-rose-400">{coordError}</p>}
            </form>

            {/* Live Instant Astronomical Preview for Selected Pin */}
            <div className="border border-slate-800 bg-[#07090E] p-3.5 space-y-3">
              <div className="text-[11px] font-medium text-slate-400">
                {isEn
                  ? 'Instant astronomical preview at this pin'
                  : 'Aperçu astronomique instantané à cette position'}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Sun className="h-3 w-3 text-amber-400" />
                    {isEn ? 'Live Sun' : 'Soleil en direct'}
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-300">
                    {previewSolar.altitude >= 0 ? '+' : ''}
                    {previewSolar.altitude.toFixed(1)}°
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-400">
                    Az {previewSolar.azimuth.toFixed(1)}° {previewSolar.compassDirection} ·{' '}
                    {previewSolar.solarPhase}
                  </div>
                </div>

                <div className="border-l border-slate-800 pl-3">
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Compass className="h-3 w-3 text-emerald-400" />
                    {isEn ? 'Qibla Bearing' : 'Cap de la Qibla'}
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
                    {previewQibla.bearingDeg.toFixed(1)}°{' '}
                    <span className="text-xs font-medium">
                      {azimuthToCompass(previewQibla.bearingDeg, lang)}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-400">
                    {Math.round(previewQibla.distanceKm).toLocaleString(isEn ? 'en-US' : 'fr-FR')}{' '}
                    {isEn ? 'km to Kaaba' : 'km de la Kaaba'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Confirm & Launch CTA */}
          <div className="mt-6 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onConfirmPosition(draft)}
              className="flex w-full items-center justify-center gap-2 bg-amber-500 px-4 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              {isEn ? 'Confirm & Analyze Position' : 'Valider et analyser cette position'}
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-2 text-center text-[11px] text-slate-500">
              {isEn
                ? 'Computes AR sky trajectory, prayer time shifting, NASA POWER irradiance, and air quality.'
                : 'Traite la trajectoire RA, les décalages de prière, l’ensoleillement NASA POWER et la qualité de l’air.'}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
};
