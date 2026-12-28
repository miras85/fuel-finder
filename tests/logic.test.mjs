import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_VEHICLES,
  applyStationOverride,
  buildReportLinks,
  evaluateStation,
  matchStation,
  normalizeText
} from '../js/config.js';
import { buildNavUrl, distanceKm, formatDistance, isInPoland } from '../js/geo.js';

test('default vehicles are assigned to cards', () => {
  assert.equal(DEFAULT_VEHICLES.dkv, 'KGM Actyon');
  assert.equal(DEFAULT_VEHICLES.routex, 'Audi Q3');
});

test('normalizeText removes Polish diacritics and punctuation', () => {
  assert.equal(normalizeText('PKN Orlen — Stacja Łódź'), 'pkn orlen stacja lodz');
  assert.equal(normalizeText('AB Pieprzyk!'), 'ab pieprzyk');
});

test('DKV Poland matches Tier 1 and Tier 2 brands accurately', () => {
  const tier1Samples = [
    { brand: 'MOYA' },
    { name: 'Dyskont Paliwowy Citronex' },
    { operator: 'AB Pieprzyk' },
    { brand: 'Watis' },
    { brand: 'Amic Energy' }
  ];

  for (const tags of tier1Samples) {
    const res = matchStation(tags, 'dkv', 'pl');
    assert.ok(res, `Expected match for ${JSON.stringify(tags)}`);
    assert.equal(res.tier, 1);
  }

  const tier2Samples = [
    { brand: 'Circle K' },
    { brand: 'MOL' },
    { brand: 'Lotos' }, // alias for MOL
    { brand: 'PKN Orlen' },
    { brand: 'BP' }
  ];

  for (const tags of tier2Samples) {
    const res = matchStation(tags, 'dkv', 'pl');
    assert.ok(res, `Expected match for ${JSON.stringify(tags)}`);
    assert.equal(res.tier, 2);
  }

  // Non-preferred in Poland for DKV
  assert.equal(matchStation({ brand: 'Shell' }, 'dkv', 'pl'), null);
  assert.equal(matchStation({ brand: 'Auchan' }, 'dkv', 'pl'), null);
});

test('DKV Europe matches EU Tier 1 and Tier 2 brands accurately', () => {
  for (const tags of [{ brand: 'Shell' }, { brand: 'Aral' }, { name: 'Tankpool24 Autohof' }]) {
    const res = matchStation(tags, 'dkv', 'eu');
    assert.ok(res, `Expected EU Tier 1 for ${JSON.stringify(tags)}`);
    assert.equal(res.tier, 1);
  }

  for (const tags of [
    { brand: 'Circle K' },
    { brand: 'Orlen' },
    { brand: 'JET' },
    { brand: 'Eni' },
    { brand: 'Agip' },
    { brand: 'Enilive' },
    { brand: 'HEM' },
    { brand: 'Tamoil' }
  ]) {
    const res = matchStation(tags, 'dkv', 'eu');
    assert.ok(res, `Expected EU Tier 2 for ${JSON.stringify(tags)}`);
    assert.equal(res.tier, 2);
  }

  assert.equal(matchStation({ brand: 'Moya' }, 'dkv', 'eu'), null);
});

test('Routex matches BP/Aral, Circle K, OMV, Enilive/Eni/Agip', () => {
  for (const tags of [
    { brand: 'BP' },
    { brand: 'Aral' },
    { brand: 'Circle K' },
    { brand: 'OMV' },
    { brand: 'Enilive' },
    { brand: 'Eni' },
    { brand: 'Agip' }
  ]) {
    const res = matchStation(tags, 'routex', 'pl');
    assert.ok(res, `Expected Routex match for ${JSON.stringify(tags)}`);
    assert.equal(res.tier, 1);
  }

  // Routex always uses Poland profile even if regionKey is 'eu'
  assert.equal(matchStation({ brand: 'Shell' }, 'routex', 'eu'), null);
  assert.equal(matchStation({ brand: 'Orlen' }, 'routex', 'pl'), null);
  assert.equal(matchStation({ brand: 'Moya' }, 'routex', 'pl'), null);
});

test('word-boundary protection prevents false positives on short brand names', () => {
  const trickyNonMatches = [
    { name: 'Stacja Benzyna 24h' }, // contains "eni" / "en"
    { name: 'Chemia Paliwa' },       // contains "hem"
    { name: 'Dynamic Fuel' },        // contains "amic"
    { name: 'Projekt Paliwa' },      // contains "jet"
    { name: 'Stacja Smolna' },       // contains "mol"
    { name: 'ABP Paliwa' }           // contains "bp"
  ];

  for (const tags of trickyNonMatches) {
    assert.equal(matchStation(tags, 'dkv', 'pl'), null, `False positive DKV PL: ${tags.name}`);
    assert.equal(matchStation(tags, 'dkv', 'eu'), null, `False positive DKV EU: ${tags.name}`);
    assert.equal(matchStation(tags, 'routex', 'pl'), null, `False positive Routex: ${tags.name}`);
  }
});

test('isInPoland distinguishes Polish cities from European cities', () => {
  assert.equal(isInPoland(52.2297, 21.0122), true);  // Warszawa
  assert.equal(isInPoland(50.0647, 19.9450), true);  // Kraków
  assert.equal(isInPoland(54.3520, 18.6466), true);  // Gdańsk
  assert.equal(isInPoland(51.1079, 17.0385), true);  // Wrocław

  assert.equal(isInPoland(52.5200, 13.4050), false); // Berlin
  assert.equal(isInPoland(50.0755, 14.4378), false); // Praga
  assert.equal(isInPoland(48.2082, 16.3738), false); // Wiedeń
  assert.equal(isInPoland(48.1351, 11.5820), false); // Monachium
  assert.equal(isInPoland(45.4642, 9.1900), false);  // Mediolan
});

test('evaluateStation never shows Shell in Poland even when EU filter is selected', () => {
  const shellTags = { brand: 'Shell' };
  const moyaTags = { brand: 'MOYA' };
  const aralTags = { brand: 'Aral' };

  // Shell inside Poland is ALWAYS excluded for DKV regardless of regionMode
  assert.equal(evaluateStation(shellTags, 'dkv', 'auto', true), null);
  assert.equal(evaluateStation(shellTags, 'dkv', 'pl', true), null);
  assert.equal(evaluateStation(shellTags, 'dkv', 'eu', true), null);

  // Shell outside Poland (EU) is Tier 1 in auto and eu, excluded in pl
  assert.equal(evaluateStation(shellTags, 'dkv', 'auto', false)?.tier, 1);
  assert.equal(evaluateStation(shellTags, 'dkv', 'eu', false)?.tier, 1);
  assert.equal(evaluateStation(shellTags, 'dkv', 'pl', false), null);

  // Border scenario in auto mode: Polish Moya + German Aral both Tier 1
  assert.equal(evaluateStation(moyaTags, 'dkv', 'auto', true)?.tier, 1);
  assert.equal(evaluateStation(aralTags, 'dkv', 'auto', false)?.tier, 1);

  // Moya inside Poland is excluded when user filters strictly to EU
  assert.equal(evaluateStation(moyaTags, 'dkv', 'eu', true), null);

  // Routex strictly includes only stations inside Poland
  assert.equal(evaluateStation({ brand: 'BP' }, 'routex', 'auto', true)?.tier, 1);
  assert.equal(evaluateStation({ brand: 'BP' }, 'routex', 'auto', false), null);
});

test('applyStationOverride corrects Ropczyce node_3705695147 from Orlen to Circle K', () => {
  const osmStation = {
    id: 'node_3705695147',
    lat: 50.0304454,
    lng: 21.5704131,
    tags: { amenity: 'fuel', brand: 'Orlen', operator: 'Orlen' },
    rawName: 'Orlen',
    address: ''
  };

  const fixed = applyStationOverride(osmStation);
  assert.equal(fixed.tags.brand, 'Circle K');
  assert.equal(fixed.address, '3 Maja 589, Ropczyce');

  const routexMatch = evaluateStation(fixed.tags, 'routex', 'auto', true);
  assert.equal(routexMatch?.brandName, 'Circle K');
  assert.equal(routexMatch?.tier, 1);

  const dkvMatch = evaluateStation(fixed.tags, 'dkv', 'auto', true);
  assert.equal(dkvMatch?.brandName, 'Circle K');
  assert.equal(dkvMatch?.tier, 2);
});

test('buildReportLinks generates valid GitHub Issue and OSM links', () => {
  const stationLinks = buildReportLinks({
    station: { id: 'node_3705695147', brandName: 'Circle K', address: '3 Maja 589, Ropczyce' },
    lat: 50.030445,
    lng: 21.570413
  });
  assert.equal(stationLinks.osmUrl, 'https://www.openstreetmap.org/node/3705695147');
  assert.match(stationLinks.githubUrl, /^https:\/\/github\.com\/miras85\/fuel-finder\/issues\/new\?/);
  assert.match(stationLinks.githubUrl, /node_3705695147/);

  const missingLinks = buildReportLinks({ lat: 50.05, lng: 21.60, card: 'routex', region: 'pl' });
  assert.equal(missingLinks.osmUrl, 'https://www.openstreetmap.org/#map=17/50.050000/21.600000');
  assert.match(missingLinks.githubUrl, /50\.050000/);
});

test('distanceKm, formatDistance, and buildNavUrl work properly', () => {
  const wawKrk = distanceKm(52.2297, 21.0122, 50.0647, 19.9450);
  assert.ok(wawKrk > 245 && wawKrk < 260);

  assert.equal(formatDistance(0.45), '450 m');
  assert.equal(formatDistance(2.34), '2,3 km');
  assert.equal(formatDistance(18.7), '19 km');

  assert.match(buildNavUrl('apple', 52.23, 21.01, 'Moya'), /^https:\/\/maps\.apple\.com\/\?daddr=52\.230000,21\.010000/);
  assert.match(buildNavUrl('google', 52.23, 21.01, 'Moya'), /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=52\.230000,21\.010000/);
  assert.match(buildNavUrl('waze', 52.23, 21.01, 'Moya'), /^https:\/\/waze\.com\/ul\?ll=52\.230000,21\.010000/);
});
