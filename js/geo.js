/* Geodesy, coordinate parsing and display formatting. Pure functions, no DOM. */

export const EARTH_RADIUS = 6371008.8;
export const METERS_PER_DEG_LAT = 110574;
export const metersPerDegLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

export const toRad = (deg) => (deg * Math.PI) / 180;
export const toDeg = (rad) => (rad * 180) / Math.PI;
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export const normalizeLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
export const isCoord = (lat, lng) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Great-circle distance in meters. */
export function haversine(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north. */
export function bearing(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Point `meters` away from origin along `bearingDeg`. */
export function destination(origin, bearingDeg, meters) {
  const d = meters / EARTH_RADIUS;
  const brg = toRad(bearingDeg);
  const lat1 = toRad(origin.lat);
  const lng1 = toRad(origin.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
  const lng2 =
    lng1 +
    Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: toDeg(lat2), lng: normalizeLng(toDeg(lng2)) };
}

/** Local flat plane around `origin`, in meters east/north. */
export function toLocal(origin, point) {
  return {
    east: normalizeLng(point.lng - origin.lng) * metersPerDegLng(origin.lat),
    north: (point.lat - origin.lat) * METERS_PER_DEG_LAT
  };
}

/** Inverse of toLocal. */
export function fromLocal(origin, { east, north }) {
  return {
    lat: clamp(origin.lat + north / METERS_PER_DEG_LAT, -90, 90),
    lng: normalizeLng(origin.lng + east / metersPerDegLng(origin.lat))
  };
}

export const moveLocal = (origin, east, north) => fromLocal(origin, { east, north });

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassPoint = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

/* --------------------------------------------------------------------------
   Formatting
   -------------------------------------------------------------------------- */

export function formatDistance(meters, units = 'metric') {
  if (!Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    const feet = meters * 3.28084;
    if (feet < 1000) return `${Math.round(feet)} ft`;
    const miles = meters / 1609.344;
    return `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

export function formatRadius(meters, units = 'metric') {
  if (!Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    const feet = meters * 3.28084;
    if (feet < 1000) return `${Math.round(feet)} ft`;
    return `${(meters / 1609.344).toFixed(2)} mi`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;
}

export const formatLatLng = ({ lat, lng }, dp = 5) =>
  `${Number(lat).toFixed(dp)}, ${Number(lng).toFixed(dp)}`;

export function formatAge(timestamp, now = Date.now()) {
  if (!timestamp) return 'never';
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return `${hours}h ago`;
}

export function formatClock(timestamp) {
  if (!timestamp) return '—';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '—';
  }
}

export const formatSpeed = (metersPerSecond, units = 'metric') =>
  units === 'imperial'
    ? `${(metersPerSecond * 2.23694).toFixed(1)} mph`
    : `${(metersPerSecond * 3.6).toFixed(1)} km/h`;

/* --------------------------------------------------------------------------
   Coordinate parsing — handles plain pairs, Google/Apple Maps links, geo: URIs
   -------------------------------------------------------------------------- */

const NUM = String.raw`-?\d{1,3}(?:\.\d+)?`;
const PAIR = new RegExp(String.raw`(${NUM})\s*[,;\s]\s*(${NUM})`, 'i');

const decode = (value) => {
  try {
    return decodeURIComponent(String(value).replaceAll('+', ' '));
  } catch (_) {
    return String(value).replaceAll('+', ' ');
  }
};

/** Best-effort place name from a Google/Apple Maps URL. */
export function nameFromUrl(rawUrl) {
  const url = String(rawUrl);
  const place = url.match(/\/maps\/place\/([^/@?]+)/i) || url.match(/[?&](?:q|query|destination)=([^&]+)/i);
  if (!place) return '';
  const cleaned = decode(place[1].replace(/\+/g, ' ')).replace(/\s*-\s*$/, '').trim();
  if (!cleaned || /^-?\d/.test(cleaned)) return '';
  return cleaned.replace(/\s+/g, ' ');
}

/**
 * Extract a coordinate pair from free text, a maps URL or a geo: URI.
 * Returns { lat, lng } or null.
 */
export function parseCoords(input) {
  if (input == null) return null;
  const text = String(input).trim();
  if (!text) return null;

  const patterns = [
    // Google Maps pin data: !3d37.7766!4d-122.4147
    new RegExp(String.raw`!3d(${NUM})!4d(${NUM})`, 'i'),
    // Google Maps viewport: @37.7766,-122.4147,17z
    new RegExp(String.raw`@(${NUM}),(${NUM})`),
    // Query params: ?q= / ?ll= / ?center= / &daddr= / ?destination=
    new RegExp(String.raw`[?&#](?:ll|sll|q|query|center|daddr|destination|coordinate|viewpoint)=(${NUM})(?:%2C|,)\s*(${NUM})`, 'i'),
    // Hash map form: #map=17/37.7766/-122.4147
    new RegExp(String.raw`#map=[\d.]+/(${NUM})/(${NUM})`, 'i'),
    // geo:37.7766,-122.4147
    new RegExp(String.raw`geo:(${NUM}),(${NUM})`, 'i'),
    // Plain pair anywhere in the text
    PAIR
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    let a = Number(match[1]);
    let b = Number(match[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    let lat = a;
    let lng = b;
    if (!isCoord(lat, lng)) {
      // Tolerate lng,lat ordering when the first value cannot be a latitude.
      lat = b;
      lng = a;
      if (!isCoord(lat, lng)) continue;
    }
    return { lat, lng };
  }
  return null;
}

/**
 * Parse one free-form place entry: a Maps URL, "Name, 37.7, -122.4",
 * "37.7,-122.4 Name", or a bare coordinate pair.
 * Returns { name, lat, lng } or null.
 */
export function parsePlaceInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  const urlMatch = text.match(/https?:\/\/\S+/i);
  if (urlMatch) {
    const coords = parseCoords(urlMatch[0]);
    if (!coords) return null;
    const name = nameFromUrl(urlMatch[0]) || text.replace(urlMatch[0], '').replace(/[|,;\s]+$/, '').trim();
    return { ...coords, name };
  }

  const coords = parseCoords(text);
  if (!coords) return null;

  let name = '';
  const pairMatch = text.match(PAIR);
  if (pairMatch) {
    const before = text.slice(0, pairMatch.index).replace(/[\s|,;:–-]+$/, '').trim();
    const after = text.slice(pairMatch.index + pairMatch[0].length).replace(/^[\s|,;:–-]+/, '').trim();
    name = after.length > before.length ? after : before;
  }
  return { ...coords, name: name || '' };
}

/** Split a pasted blob into one entry per non-empty line. */
export const splitLines = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** Bounding box of a place list, or null. */
export function boundsOf(points) {
  const valid = points.filter((p) => isCoord(p.lat, p.lng));
  if (!valid.length) return null;
  return valid.reduce(
    (box, p) => ({
      minLat: Math.min(box.minLat, p.lat),
      maxLat: Math.max(box.maxLat, p.lat),
      minLng: Math.min(box.minLng, p.lng),
      maxLng: Math.max(box.maxLng, p.lng)
    }),
    { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 }
  );
}
