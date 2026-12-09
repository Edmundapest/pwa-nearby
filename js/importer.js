/* Import parsers for Google Maps exports: Takeout JSON, My Maps KML/CSV,
   plain coordinate lists and pasted Google Maps place links. Pure functions. */

import { isCoord, nameFromUrl, parseCoords, parsePlaceInput, splitLines } from './geo.js';

const decodeEntities = (value) =>
  String(value)
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&nbsp;', ' ');

const stripTags = (value) =>
  decodeEntities(String(value))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();

const cleanText = (value) => (typeof value === 'string' ? decodeEntities(value).trim() : '');

const dedupe = (places) => {
  const seen = new Set();
  const out = [];
  for (const place of places) {
    if (!place || !isCoord(place.lat, place.lng)) continue;
    const key = `${place.lat.toFixed(6)},${place.lng.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
};

const fallbackName = (place) => `Saved place ${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}`;

const normalizePoint = (point) => ({
  name: cleanText(point.name),
  lat: Number(point.lat),
  lng: Number(point.lng),
  address: cleanText(point.address),
  note: cleanText(point.note),
  source: point.source || 'import'
});

/* --------------------------------------------------------------------------
   GeoJSON / Google Takeout JSON
   -------------------------------------------------------------------------- */

function coordinatesToPoint(coords) {
  if (!Array.isArray(coords)) return null;
  let values = coords;
  while (Array.isArray(values[0])) values = values[0]; // MultiPoint / nested ring
  const a = Number(values[0]);
  const b = Number(values[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // GeoJSON order is [lng, lat]; swap when it does not validate as such.
  let lat = b;
  let lng = a;
  if (!isCoord(lat, lng)) {
    lat = a;
    lng = b;
  }
  return isCoord(lat, lng) ? { lat, lng } : null;
}

function fromJSON(data, warnings) {
  const places = [];

  // Native Nearby backup: { app: 'nearby', places: [...], settings: {...} }
  if (data && data.app === 'nearby' && Array.isArray(data.places)) {
    for (const place of data.places) {
      if (!place) continue;
      const lat = Number(place.lat);
      const lng = Number(place.lng);
      if (!isCoord(lat, lng)) continue;
      places.push(
        normalizePoint({
          name: place.name,
          lat,
          lng,
          address: place.address,
          note: place.note,
          source: 'backup'
        })
      );
    }
    if (!places.length) warnings.push('This Nearby backup did not contain any places with coordinates.');
    return places;
  }

  const addFeature = (feature) => {
    if (!feature || typeof feature !== 'object') return;
    const geometry = feature.geometry || {};
    const props = feature.properties || feature;

    let point = null;
    if (feature.lat != null && (feature.lng != null || feature.lon != null)) {
      point = { lat: Number(feature.lat), lng: Number(feature.lng ?? feature.lon) };
    } else if (props.lat != null && (props.lng != null || props.lon != null || props.longitude != null)) {
      point = {
        lat: Number(props.lat ?? props.latitude),
        lng: Number(props.lng ?? props.lon ?? props.longitude)
      };
    } else if (geometry.coordinates) {
      point = coordinatesToPoint(geometry.coordinates);
    } else if (feature.coordinates) {
      point = coordinatesToPoint(feature.coordinates);
    } else if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
      for (const item of geometry.geometries) {
        point = coordinatesToPoint(item.coordinates);
        if (point) break;
      }
    }

    const mapsUrl =
      props['Google Maps URL'] || props.googleMapsUrl || props.url || props.URL || feature.url || '';
    if (!point && mapsUrl) {
      const parsed = parseCoords(mapsUrl);
      if (parsed) point = parsed;
    }
    if (!point || !isCoord(point.lat, point.lng)) return;

    const location = props.Location && typeof props.Location === 'object' ? props.Location : {};
    const name =
      props.Title ||
      props.title ||
      props.name ||
      props.Name ||
      location.name ||
      feature.name ||
      nameFromUrl(mapsUrl) ||
      '';
    const address = props.address || props.Address || location.address || props.location || '';
    const note = props.Comment || props.comment || props.note || props.Notes || props.description || '';

    places.push(
      normalizePoint({ name, lat: point.lat, lng: point.lng, address, note, source: 'takeout' })
    );
  };

  if (Array.isArray(data)) {
    data.forEach(addFeature);
  } else if (data && Array.isArray(data.features)) {
    data.features.forEach(addFeature);
  } else if (data && Array.isArray(data.items)) {
    data.items.forEach(addFeature);
  } else if (data && data.type === 'Feature') {
    addFeature(data);
  } else if (data && typeof data === 'object') {
    // A single place object or an object keyed by place name.
    const keys = Object.keys(data);
    const looksLikePlace = keys.some((key) => /^(lat|latitude)$/i.test(key));
    if (looksLikePlace) addFeature(data);
    else keys.forEach((key) => {
      const value = data[key];
      if (value && typeof value === 'object') addFeature({ ...value, name: value.name || key });
    });
  }

  if (!places.length) warnings.push('No points with coordinates were found in that JSON.');
  return places;
}

/* --------------------------------------------------------------------------
   KML (Google My Maps export)
   -------------------------------------------------------------------------- */

function tagValue(block, tag) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!match) return '';
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function fromKML(text, warnings) {
  const blocks = text.match(/<Placemark\b[\s\S]*?<\/Placemark>/gi) || [];
  if (!blocks.length) {
    warnings.push('No <Placemark> entries were found in that KML file.');
    return [];
  }
  const places = [];
  for (const block of blocks) {
    const coordinateText = tagValue(block, 'coordinates');
    const first = coordinateText.trim().split(/\s+/)[0];
    if (!first) continue;
    const parts = first.split(',').map(Number);
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
    const lng = parts[0];
    const lat = parts[1];
    if (!isCoord(lat, lng)) continue;

    const name = stripTags(tagValue(block, 'name'));
    const description = stripTags(tagValue(block, 'description'));
    const address = (description.match(/\d[^\n]*(?:street|st|road|rd|avenue|ave|blvd|drive|dr|lane|ln|way)[^\n]*/i) || [''])[0];
    places.push(
      normalizePoint({ name, lat, lng, address, note: description.slice(0, 400), source: 'kml' })
    );
  }
  if (!places.length) warnings.push('KML placemarks did not contain usable coordinates.');
  return places;
}

/* --------------------------------------------------------------------------
   CSV / TSV (including Google My Maps "Export to CSV" with a WKT column)
   -------------------------------------------------------------------------- */

function parseDelimitedRow(line, delimiter) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === delimiter) {
      cells.push(cell);
      cell = '';
      continue;
    }
    cell += char;
  }
  cells.push(cell);
  return cells.map((value) => value.trim());
}

const LAT_KEYS = ['lat', 'latitude', 'y', 'ycoord', 'y_coord'];
const LNG_KEYS = ['lng', 'lon', 'long', 'longitude', 'x', 'xcoord', 'x_coord'];
const NAME_KEYS = ['name', 'title', 'place', 'place name', 'label', 'location'];
const ADDRESS_KEYS = ['address', 'formatted_address', 'street', 'location address'];
const NOTE_KEYS = ['description', 'note', 'notes', 'comment'];
const WKT_KEYS = ['wkt', 'geometry', 'the_geom'];

const findIndex = (header, keys) => header.findIndex((cell) => keys.includes(String(cell).toLowerCase().trim()));

function fromCSV(text, warnings) {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) {
    warnings.push('The CSV needs a header row plus at least one data row.');
    return [];
  }
  const headerLine = lines[0];
  const delimiter = headerLine.includes('\t') ? '\t' : headerLine.includes(';') ? ';' : ',';
  const header = parseDelimitedRow(headerLine, delimiter);
  const latIndex = findIndex(header, LAT_KEYS);
  const lngIndex = findIndex(header, LNG_KEYS);
  const wktIndex = findIndex(header, WKT_KEYS);
  const nameIndex = findIndex(header, NAME_KEYS);
  const addressIndex = findIndex(header, ADDRESS_KEYS);
  const noteIndex = findIndex(header, NOTE_KEYS);

  if (latIndex < 0 && lngIndex < 0 && wktIndex < 0) {
    // No recognisable header — treat every line as free text.
    return fromText(text, warnings, 'csv');
  }

  const places = [];
  for (const line of lines.slice(1)) {
    const cells = parseDelimitedRow(line, delimiter);
    let lat = latIndex >= 0 ? Number(cells[latIndex]) : NaN;
    let lng = lngIndex >= 0 ? Number(cells[lngIndex]) : NaN;
    if (!isCoord(lat, lng) && wktIndex >= 0) {
      const wkt = cells[wktIndex] || '';
      const match = wkt.match(/POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i);
      if (match) {
        lng = Number(match[1]);
        lat = Number(match[2]);
      }
    }
    if (!isCoord(lat, lng)) continue;
    places.push(
      normalizePoint({
        name: nameIndex >= 0 ? cells[nameIndex] : '',
        lat,
        lng,
        address: addressIndex >= 0 ? cells[addressIndex] : '',
        note: noteIndex >= 0 ? cells[noteIndex] : '',
        source: 'csv'
      })
    );
  }
  return places;
}

/* --------------------------------------------------------------------------
   Free text: pasted links, "Name, lat, lng", bare pairs
   -------------------------------------------------------------------------- */

function fromText(text, warnings, source = 'text') {
  const places = [];
  const skipped = [];
  for (const line of splitLines(text)) {
    if (/^#/.test(line)) continue;
    if (/^PK\u0003\u0004/.test(line) || /^PK/.test(line)) {
      warnings.push('That looks like a KMZ archive. Unzip it or export KML from Google My Maps instead.');
      return [];
    }
    const parsed = parsePlaceInput(line);
    if (!parsed) {
      if (line.length < 200) skipped.push(line);
      continue;
    }
    places.push(normalizePoint({ ...parsed, source }));
  }
  if (skipped.length) {
    warnings.push(
      `${skipped.length} line${skipped.length === 1 ? '' : 's'} had no coordinates and ${skipped.length === 1 ? 'was' : 'were'} skipped.`
    );
  }
  return places;
}

/* --------------------------------------------------------------------------
   Entry point
   -------------------------------------------------------------------------- */

export function parseImport(text, { format = 'auto' } = {}) {
  const warnings = [];
  let places = [];
  let detected = format;
  let settings = null;

  if (text == null || !String(text).trim()) {
    return { format: 'empty', places: [], warnings: ['Nothing to import yet.'], settings: null };
  }

  const raw = String(text).trim();

  if (detected === 'auto') {
    const firstLine = raw.split(/\r?\n/)[0] || '';
    if (/^\s*[[{]/.test(raw)) detected = 'json';
    else if (/<kml[\s>]|<Placemark/i.test(raw)) detected = 'kml';
    else if (
      /^\s*"?wkt"?\s*[,;\t]/i.test(firstLine) ||
      /^\s*"?(?:name|title|place)"?\s*[,;\t]/i.test(firstLine) ||
      (/[,;\t]/.test(firstLine) && /(?:wkt|latitude|longitude|\blat\b|\blng\b|\blon\b)/i.test(firstLine)) ||
      /^\s*POINT\s*\(/i.test(firstLine)
    ) detected = 'csv';
    else detected = 'text';
  }

  try {
    if (detected === 'json') {
      const data = JSON.parse(raw);
      if (data && data.app === 'nearby' && data.settings && typeof data.settings === 'object') {
        settings = data.settings;
      }
      places = fromJSON(data, warnings);
    } else if (detected === 'kml') {
      places = fromKML(raw, warnings);
    } else if (detected === 'csv') {
      places = fromCSV(raw, warnings);
    } else {
      places = fromText(raw, warnings);
    }
  } catch (error) {
    warnings.push(`Could not read that ${detected.toUpperCase()} data: ${error.message}`);
    return { format: detected, places: [], warnings, settings: null };
  }

  places = dedupe(places).map((place) => ({ ...place, name: place.name || fallbackName(place) }));

  if (!places.length && detected === 'text' && /(?:maps\.app\.goo\.gl|\/maps\/placelists\/|google\.[a-z.]+\/maps\/)/i.test(raw)) {
    warnings.push(
      'That is a Google Maps list or short share link. A static app cannot open it without a signed-in session — export the list with Google Takeout or My Maps, paste a place link containing coordinates, or use the proxy option below.'
    );
  }

  if (!places.length && !warnings.length) {
    warnings.push('No places with coordinates were found. Paste Google Maps links or "name, lat, lng" lines.');
  }

  return { format: detected, places, warnings, settings };
}

/**
 * Fetch a Google Maps list through an optional CORS proxy template.
 * The proxy URL must include {url} (encoded automatically).
 */
export async function fetchListViaProxy(listUrl, proxyTemplate, fetchImpl = fetch) {
  if (!proxyTemplate || !proxyTemplate.includes('{url}')) {
    throw new Error('Add a proxy URL that contains {url}, for example https://r.jina.ai/{url}.');
  }
  const target = proxyTemplate.replace('{url}', encodeURIComponent(listUrl));
  const response = await fetchImpl(target, { headers: { Accept: 'text/plain,text/html,application/json' } });
  if (!response.ok) throw new Error(`Proxy responded ${response.status}`);
  const body = await response.text();
  if (!body.trim()) throw new Error('The proxy returned an empty document.');
  return body;
}

/** Format labels used by the import sheet. */
export const FORMAT_LABELS = {
  json: 'Google Takeout / GeoJSON',
  kml: 'KML (Google My Maps)',
  csv: 'CSV',
  text: 'Links or coordinates',
  empty: 'Empty'
};
