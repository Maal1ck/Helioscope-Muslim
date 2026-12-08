import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

function parseCoordinate(value: unknown, min: number, max: number): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'HelioscopeObservatory/1.0' },
      signal: controller.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // 1. Open-Meteo Global Geocoding API (free, no API key)
  app.get('/api/geocode', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2 || q.length > 120) {
      res.json({ results: [] });
      return;
    }

    try {
      const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
      url.searchParams.set('name', q);
      url.searchParams.set('count', '6');
      url.searchParams.set('language', 'en');
      url.searchParams.set('format', 'json');

      const upstream = await fetchJsonWithTimeout(url.toString(), 8000);
      res.status(upstream.status).json(upstream.data);
    } catch (err) {
      console.error('Geocode proxy error:', err);
      res.status(502).json({ error: 'Geocoding service unavailable', results: [] });
    }
  });

  // 2. Open-Meteo Weather, Time Zone & Satellite Solar Radiation API
  app.get('/api/environment', async (req: Request, res: Response) => {
    const lat = parseCoordinate(req.query.lat, -90, 90);
    const lng = parseCoordinate(req.query.lng, -180, 180);
    if (lat === null || lng === null) {
      res.status(400).json({ error: 'Invalid lat or lng parameters' });
      return;
    }

    try {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', lat.toFixed(5));
      url.searchParams.set('longitude', lng.toFixed(5));
      url.searchParams.set('timezone', 'auto');
      url.searchParams.set(
        'current',
        [
          'temperature_2m',
          'relative_humidity_2m',
          'apparent_temperature',
          'dew_point_2m',
          'cloud_cover',
          'surface_pressure',
          'wind_speed_10m',
          'wind_direction_10m',
          'weather_code',
          'is_day',
          'shortwave_radiation',
          'direct_radiation',
          'direct_normal_irradiance',
          'diffuse_radiation',
          'terrestrial_radiation',
        ].join(',')
      );
      url.searchParams.set(
        'daily',
        ['shortwave_radiation_sum', 'sunshine_duration', 'uv_index_max', 'temperature_2m_max', 'temperature_2m_min'].join(',')
      );
      url.searchParams.set('forecast_days', '7');

      const upstream = await fetchJsonWithTimeout(url.toString(), 9000);
      res.status(upstream.status).json(upstream.data);
    } catch (err) {
      console.error('Open-Meteo environment proxy error:', err);
      res.status(502).json({ error: 'Atmospheric forecast service unavailable' });
    }
  });

  // 3. Open-Meteo Air Quality & Aerosol Optical Depth API
  app.get('/api/air-quality', async (req: Request, res: Response) => {
    const lat = parseCoordinate(req.query.lat, -90, 90);
    const lng = parseCoordinate(req.query.lng, -180, 180);
    if (lat === null || lng === null) {
      res.status(400).json({ error: 'Invalid lat or lng parameters' });
      return;
    }

    try {
      const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
      url.searchParams.set('latitude', lat.toFixed(5));
      url.searchParams.set('longitude', lng.toFixed(5));
      url.searchParams.set('timezone', 'auto');
      url.searchParams.set(
        'current',
        [
          'european_aqi',
          'us_aqi',
          'pm10',
          'pm2_5',
          'carbon_monoxide',
          'nitrogen_dioxide',
          'sulphur_dioxide',
          'ozone',
          'aerosol_optical_depth',
          'dust',
          'uv_index',
          'uv_index_clear_sky',
        ].join(',')
      );

      const upstream = await fetchJsonWithTimeout(url.toString(), 9000);
      res.status(upstream.status).json(upstream.data);
    } catch (err) {
      console.error('Open-Meteo air quality proxy error:', err);
      res.status(502).json({ error: 'Air quality telemetry service unavailable' });
    }
  });

  // 4. NASA POWER Satellite Solar Climatology (CERES/MERRA-2 30-year monthly solar flux)
  app.get('/api/solar-climatology', async (req: Request, res: Response) => {
    const lat = parseCoordinate(req.query.lat, -90, 90);
    const lng = parseCoordinate(req.query.lng, -180, 180);
    if (lat === null || lng === null) {
      res.status(400).json({ error: 'Invalid lat or lng parameters' });
      return;
    }

    try {
      const url = new URL('https://power.larc.nasa.gov/api/temporal/climatology/point');
      url.searchParams.set('parameters', 'ALLSKY_SFC_SW_DWN,CLRSKY_SFC_SW_DWN,ALLSKY_KT,T2M');
      url.searchParams.set('community', 'RE');
      url.searchParams.set('longitude', lng.toFixed(4));
      url.searchParams.set('latitude', lat.toFixed(4));
      url.searchParams.set('format', 'JSON');

      const upstream = await fetchJsonWithTimeout(url.toString(), 12000);
      res.status(upstream.status).json(upstream.data);
    } catch (err) {
      console.error('NASA POWER proxy error:', err);
      res.status(502).json({ error: 'NASA POWER satellite climatology service temporarily unavailable' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Helioscope server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
