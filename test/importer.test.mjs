import test from 'node:test';
import assert from 'node:assert/strict';

import { parseImport } from '../js/importer.js';

const TAKEOUT = JSON.stringify([
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.414483, 37.776579] },
    properties: {
      Title: 'Blue Bottle Coffee',
      'Google Maps URL': 'https://www.google.com/maps/place/Blue+Bottle/@37.7766,-122.4147',
      Comment: 'Get the waffle'
    }
  },
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.393517, 37.79555] },
    properties: { Title: 'Ferry Building', address: '1 Ferry Building' }
  }
]);

test('parses Google Takeout Saved Places JSON (lng,lat order)', () => {
  const result = parseImport(TAKEOUT);
  assert.equal(result.format, 'json');
  assert.equal(result.places.length, 2);
  assert.equal(result.places[0].name, 'Blue Bottle Coffee');
  assert.equal(result.places[0].lat, 37.776579);
  assert.equal(result.places[0].lng, -122.414483);
  assert.equal(result.places[0].note, 'Get the waffle');
  assert.equal(result.places[1].address, '1 Ferry Building');
});

test('accepts a GeoJSON FeatureCollection', () => {
  const result = parseImport(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [2.2945, 48.8584] }, properties: { name: 'Eiffel Tower' } }
      ]
    })
  );
  assert.equal(result.places.length, 1);
  assert.equal(result.places[0].name, 'Eiffel Tower');
  assert.equal(result.places[0].lat, 48.8584);
  assert.equal(result.places[0].lng, 2.2945);
});

test('parses KML placemarks', () => {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark>
      <name><![CDATA[Tartine Bakery]]></name>
      <description><![CDATA[<p>600 Guerrero St</p>]]></description>
      <Point><coordinates>-122.424049,37.761423,0</coordinates></Point>
    </Placemark>
    <Placemark><name>Dolores Park</name><Point><coordinates>-122.427003,37.759636</coordinates></Point></Placemark>
  </Document></kml>`;
  const result = parseImport(kml);
  assert.equal(result.format, 'kml');
  assert.equal(result.places.length, 2);
  assert.equal(result.places[0].name, 'Tartine Bakery');
  assert.equal(result.places[0].lat, 37.761423);
  assert.match(result.places[0].note, /600 Guerrero St/);
});

test('parses CSV with a header', () => {
  const csv = 'name,latitude,longitude,address\nCoit Tower,37.802389,-122.405806,1 Telegraph Hill Blvd\nDolores Park,37.759636,-122.427003,';
  const result = parseImport(csv);
  assert.equal(result.places.length, 2);
  assert.equal(result.places[0].name, 'Coit Tower');
  assert.equal(result.places[0].lat, 37.802389);
});

test('parses Google My Maps CSV with a WKT column', () => {
  const csv = 'WKT,Name,description\n"POINT (-122.405806 37.802389)",Coit Tower,"Telegraph Hill"\n"POINT (-122.427003 37.759636)",Dolores Park,';
  const result = parseImport(csv);
  assert.equal(result.places.length, 2);
  assert.equal(result.places[0].name, 'Coit Tower');
  assert.equal(result.places[0].lat, 37.802389);
  assert.equal(result.places[0].lng, -122.405806);
});

test('parses pasted links and coordinate lines, with warnings for skips', () => {
  const text = `https://www.google.com/maps/place/Blue+Bottle/@37.7766,-122.4147,17z
Ferry Building, 37.79555, -122.393517
37.759636,-122.427003 Dolores Park
This line is only a note`;
  const result = parseImport(text);
  assert.equal(result.format, 'text');
  assert.equal(result.places.length, 3);
  assert.equal(result.places[0].name, 'Blue Bottle');
  assert.equal(result.places[1].name, 'Ferry Building');
  assert.equal(result.places[2].name, 'Dolores Park');
  assert.ok(result.warnings.some((warning) => /skipped/i.test(warning)));
});

test('deduplicates identical coordinates', () => {
  const text = `One, 37.5, -122.5\nTwo, 37.500000, -122.500000`;
  const result = parseImport(text);
  assert.equal(result.places.length, 1);
});

test('falls back to a generated name when none is present', () => {
  const result = parseImport('37.5, -122.5');
  assert.equal(result.places.length, 1);
  assert.match(result.places[0].name, /^Saved place 37\.5000/);
});

test('reports KMZ archives instead of failing silently', () => {
  const result = parseImport('PK\u0003\u0004 some zipped payload');
  assert.equal(result.places.length, 0);
  assert.ok(result.warnings.some((warning) => /KMZ/i.test(warning)));
});

test('reports malformed JSON', () => {
  const result = parseImport('{ not valid json');
  assert.equal(result.places.length, 0);
  assert.ok(result.warnings.some((warning) => /JSON/i.test(warning)));
});

test('returns an empty result for blank input', () => {
  const result = parseImport('   ');
  assert.equal(result.format, 'empty');
  assert.equal(result.places.length, 0);
});

test('explains that shared list links cannot be opened directly', () => {
  const result = parseImport('https://maps.app.goo.gl/AbCdEf123');
  assert.equal(result.places.length, 0);
  assert.ok(result.warnings.some((warning) => /Google Maps list|Takeout|signed-in/i.test(warning)));
});
