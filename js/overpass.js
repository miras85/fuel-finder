/**
 * Free OpenStreetMap Overpass API client with multi-mirror fallback,
 * localStorage caching, and Nominatim place search.
 */

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter'
];

const CACHE_PREFIX = 'ff_overpass_v1_';
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const MAX_CACHE_ENTRIES = 16;

function makeCacheKey(lat, lng, radiusKm) {
  // Round to ~2 km grid so nearby refreshes hit cache
  const rLat = (Math.round(lat * 50) / 50).toFixed(2);
  const rLng = (Math.round(lng * 50) / 50).toFixed(2);
  return `${CACHE_PREFIX}${rLat}_${rLng}_${radiusKm}`;
}

function readCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - parsed.ts > CACHE_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  try {
    // Prune old cache entries if we have too many
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    if (keys.length >= MAX_CACHE_ENTRIES) {
      keys.sort();
      for (let i = 0; i < keys.length - MAX_CACHE_ENTRIES + 1; i++) {
        localStorage.removeItem(keys[i]);
      }
    }
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Storage full or private mode — silently ignore
  }
}

function formatAddress(tags) {
  if (!tags) return '';
  const street = tags['addr:street'] || '';
  const house = tags['addr:housenumber'] || '';
  const city = tags['addr:city'] || tags['addr:town'] || tags['addr:village'] || '';
  const streetPart = [street, house].filter(Boolean).join(' ');
  const parts = [streetPart, city].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  if (tags['addr:full']) return tags['addr:full'];
  if (tags.ref) return `Droga ${tags.ref}`;
  return '';
}

function parseElements(elements) {
  const seen = new Map();

  for (const el of elements || []) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const tags = el.tags || {};
    // Deduplicate nearby duplicate nodes/ways (~40m) with same brand/name
    const dedupeKey = `${Math.round(lat * 2000)}_${Math.round(lng * 2000)}`;
    if (seen.has(dedupeKey)) continue;

    seen.set(dedupeKey, {
      id: `${el.type}_${el.id}`,
      lat,
      lng,
      tags,
      rawName: tags.name || tags.brand || tags.operator || 'Stacja paliw',
      address: formatAddress(tags),
      openingHours: tags.opening_hours || ''
    });
  }

  return Array.from(seen.values());
}

/**
 * Fetch all fuel stations within radiusKm of (lat, lng).
 * Uses cache first unless forceRefresh is true, then tries Overpass mirrors.
 */
export async function fetchFuelStations(lat, lng, radiusKm, { forceRefresh = false, signal } = {}) {
  const cacheKey = makeCacheKey(lat, lng, radiusKm);
  if (!forceRefresh) {
    const cached = readCache(cacheKey);
    if (cached) {
      return { stations: cached, fromCache: true };
    }
  }

  const radiusMeters = Math.round(radiusKm * 1000);
  const query = `[out:json][timeout:18];(node["amenity"="fuel"](around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)});way["amenity"="fuel"](around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)}););out center tags;`;

  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 16000);

    const onOuterAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', onOuterAbort, { once: true });
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json'
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onOuterAbort);

      if (!response.ok) {
        lastError = new Error(`Overpass HTTP ${response.status}`);
        continue;
      }

      const json = await response.json();
      const stations = parseElements(json.elements);
      writeCache(cacheKey, stations);
      return { stations, fromCache: false };
    } catch (err) {
      clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
      if (signal?.aborted) throw err;
      lastError = err;
    }
  }

  throw lastError || new Error('Nie udało się pobrać stacji paliw.');
}

/**
 * Search a city or place using free OpenStreetMap Nominatim.
 */
export async function searchPlace(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=pl&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json'
    }
  });
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const items = await res.json();
  return items.map((item) => ({
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon),
    name: item.name || item.display_name.split(',')[0],
    subtitle: item.display_name
  }));
}
