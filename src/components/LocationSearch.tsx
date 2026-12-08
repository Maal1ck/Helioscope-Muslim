import React, { useEffect, useState } from 'react';
import { Bookmark, MapPin, Search, X } from 'lucide-react';
import { searchLocationsOpenMeteo } from '../services/remoteSensingApi';
import type { GeocodingResult, GeoLocation } from '../types/helioscope';

interface LocationSearchProps {
  currentLocation: GeoLocation;
  savedSites: GeoLocation[];
  onSelectLocation: (loc: GeoLocation) => void;
  onSaveSite: (loc: GeoLocation) => void;
  onDeleteSite: (name: string) => void;
}

export const LocationSearch: React.FC<LocationSearchProps> = ({
  currentLocation,
  savedSites,
  onSelectLocation,
  onSaveSite,
  onDeleteSite,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const [coordMode, setCoordMode] = useState(false);
  const [latInput, setLatInput] = useState(currentLocation.lat.toFixed(5));
  const [lngInput, setLngInput] = useState(currentLocation.lng.toFixed(5));
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setError(null);
      try {
        const items = await searchLocationsOpenMeteo(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setResults(items);
          setIsLoading(false);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError('Unable to reach geocoding service.');
        setResults([]);
        setIsLoading(false);
      }
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleSelectResult = (item: GeocodingResult) => {
    const labelParts = [item.name, item.admin1, item.country].filter(Boolean);
    onSelectLocation({
      lat: item.latitude,
      lng: item.longitude,
      name: labelParts.slice(0, 2).join(', '),
      elevationMeters: typeof item.elevation === 'number' ? Math.max(0, Math.round(item.elevation)) : undefined,
    });
    setLatInput(item.latitude.toFixed(5));
    setLngInput(item.longitude.toFixed(5));
    setQuery('');
    setResults([]);
    setIsOpen(false);
  };

  const handleApplyCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(latInput);
    const lng = Number(lngInput);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setCoordError('Latitude must be between -90° and +90°.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setCoordError('Longitude must be between -180° and +180°.');
      return;
    }
    setCoordError(null);
    onSelectLocation({
      lat,
      lng,
      name: `${lat >= 0 ? lat.toFixed(4) + '°N' : Math.abs(lat).toFixed(4) + '°S'}, ${
        lng >= 0 ? lng.toFixed(4) + '°E' : Math.abs(lng).toFixed(4) + '°W'
      }`,
    });
    setCoordMode(false);
  };

  const isAlreadySaved = savedSites.some(
    (s) => Math.abs(s.lat - currentLocation.lat) < 0.001 && Math.abs(s.lng - currentLocation.lng) < 0.001
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-400">Earth Position</span>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => {
              setLatInput(currentLocation.lat.toFixed(5));
              setLngInput(currentLocation.lng.toFixed(5));
              setCoordMode((v) => !v);
            }}
            className="text-slate-400 underline-offset-4 transition-colors hover:text-slate-100 hover:underline whitespace-nowrap"
          >
            {coordMode ? 'Search city' : 'Enter Lat/Lng'}
          </button>
          <button
            type="button"
            onClick={() => onSaveSite(currentLocation)}
            disabled={isAlreadySaved}
            className="inline-flex items-center gap-1 text-amber-400 transition-colors hover:text-amber-300 disabled:text-slate-600 whitespace-nowrap"
          >
            <Bookmark className="h-3 w-3" />
            {isAlreadySaved ? 'Saved' : 'Save Site'}
          </button>
        </div>
      </div>

      {!coordMode ? (
        <div className="relative">
          <div className="flex items-center border border-slate-800 bg-[#07090E] px-3 focus-within:border-amber-500/60">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <input
              type="text"
              value={query}
              onFocus={() => setIsOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpen(true);
              }}
              placeholder="Search any city on Earth..."
              aria-label="Search location on Earth"
              className="w-full bg-transparent py-2 pl-2.5 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                }}
                aria-label="Clear search"
                className="text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {isOpen && (results.length > 0 || isLoading || error) && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto border border-slate-700 bg-[#0C111C] shadow-lg">
              {isLoading && (
                <div className="px-3 py-2 text-xs text-slate-400">Searching global gazetteer...</div>
              )}
              {error && <div className="px-3 py-2 text-xs text-amber-300">{error}</div>}
              {results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectResult(item)}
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
      ) : (
        <form onSubmit={handleApplyCoords} className="space-y-2 border border-slate-800 bg-[#07090E] p-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400">Latitude (°)</label>
              <input
                type="number"
                step="0.0001"
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                className="mt-1 w-full border border-slate-800 bg-[#0B0F17] px-2 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Longitude (°)</label>
              <input
                type="number"
                step="0.0001"
                value={lngInput}
                onChange={(e) => setLngInput(e.target.value)}
                className="mt-1 w-full border border-slate-800 bg-[#0B0F17] px-2 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-amber-500/60 focus:outline-none"
              />
            </div>
          </div>
          {coordError && <p className="text-[11px] text-rose-400">{coordError}</p>}
          <button
            type="submit"
            className="w-full bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400"
          >
            Apply Coordinates
          </button>
        </form>
      )}

      {savedSites.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] text-slate-500">Saved Locations</div>
          <div className="flex flex-wrap gap-1.5">
            {savedSites.map((site) => {
              const active =
                Math.abs(site.lat - currentLocation.lat) < 0.002 &&
                Math.abs(site.lng - currentLocation.lng) < 0.002;
              return (
                <div
                  key={site.name}
                  className={`inline-flex items-center border text-xs ${
                    active
                      ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                      : 'border-slate-800 bg-[#07090E] text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectLocation(site)}
                    className="max-w-[140px] truncate px-2 py-1 text-left hover:text-white"
                    title={site.name}
                  >
                    {site.name}
                  </button>
                  {savedSites.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteSite(site.name)}
                      aria-label={`Remove ${site.name}`}
                      className="border-l border-slate-800 px-1.5 py-1 text-slate-500 hover:text-rose-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
