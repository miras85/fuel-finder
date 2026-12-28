/**
 * Geographic utilities: Haversine distance, Poland boundary check,
 * and zero-cost deep links for Apple Maps, Google Maps, and Waze.
 */

const EARTH_RADIUS_KM = 6371;

export function distanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(km) {
  if (!Number.isFinite(km)) return '—';
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  if (km < 10) {
    return `${km.toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(km)} km`;
}

/**
 * Simplified polygon of Poland (lat, lng) — accurate enough for automatic
 * PL vs EU card rule switching without any external geocoding API calls.
 */
const POLAND_POLYGON = [
  [54.83, 18.30], // Rozewie
  [54.45, 19.65], // Mierzeja Wiślana
  [54.36, 22.80], // Suwalszczyzna NE
  [53.95, 23.51], // Augustów / LT border
  [53.15, 23.90], // Białowieża
  [52.10, 23.62], // Terespol
  [51.50, 23.68], // Włodawa
  [50.87, 24.15], // Hrubieszów (eastmost)
  [49.80, 22.90], // Przemyśl
  [49.00, 22.85], // Bieszczady SE
  [49.30, 21.20], // Beskid Niski
  [49.18, 20.08], // Tatry
  [49.50, 18.85], // Cieszyn
  [50.00, 18.10], // Racibórz
  [50.25, 17.30], // Głuchołazy
  [50.10, 16.65], // Kłodzko
  [50.75, 15.40], // Szklarska Poręba
  [50.87, 14.82], // Bogatynia
  [51.55, 14.75], // Łęknica
  [52.08, 14.70], // Gubin
  [52.35, 14.55], // Słubice
  [52.85, 14.12], // Cedynia (westmost)
  [53.30, 14.35], // Gryfino
  [53.92, 14.22], // Świnoujście
  [54.18, 15.58], // Kołobrzeg
  [54.55, 16.86]  // Ustka
];

/**
 * Ray-casting point-in-polygon check for Poland.
 */
export function isInPoland(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  // Fast bounding-box reject
  if (lat < 48.95 || lat > 54.90 || lng < 14.07 || lng > 24.20) {
    return false;
  }

  let inside = false;
  for (let i = 0, j = POLAND_POLYGON.length - 1; i < POLAND_POLYGON.length; j = i++) {
    const [yi, xi] = POLAND_POLYGON[i];
    const [yj, xj] = POLAND_POLYGON[j];

    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Build a zero-cost navigation deep link for Apple Maps, Google Maps, or Waze.
 */
export function buildNavUrl(provider, lat, lng, label = '') {
  const coords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const encodedLabel = encodeURIComponent(label || 'Stacja paliw');

  switch (provider) {
    case 'google':
      return `https://www.google.com/maps/dir/?api=1&destination=${coords}&travelmode=driving`;
    case 'waze':
      return `https://waze.com/ul?ll=${coords}&navigate=yes`;
    case 'apple':
    default:
      return `https://maps.apple.com/?daddr=${coords}&dirflg=d&q=${encodedLabel}`;
  }
}
