export const GITHUB_REPO = 'miras85/fuel-finder';

/**
 * Local overrides for stations whose OSM tags are outdated (e.g. rebranded).
 * Key format: `${osmType}_${osmId}` (e.g. `node_3705695147`).
 */
export const STATION_OVERRIDES = {
  node_3705695147: {
    brand: 'Circle K',
    name: 'Circle K',
    operator: 'Circle K',
    address: '3 Maja 589, Ropczyce'
  }
};

export function applyStationOverride(station) {
  if (!station) return station;
  const override = STATION_OVERRIDES[station.id];
  if (!override) return station;
  return {
    ...station,
    tags: {
      ...(station.tags || {}),
      ...(override.brand ? { brand: override.brand } : {}),
      ...(override.name ? { name: override.name } : {}),
      ...(override.operator ? { operator: override.operator } : {})
    },
    rawName: override.name || override.brand || station.rawName,
    address: override.address || station.address
  };
}

/**
 * Build direct OpenStreetMap link and pre-filled GitHub Issue URL for reporting
 * an outdated brand or a missing fuel station.
 */
export function buildReportLinks({ station = null, lat, lng, card = 'dkv', region = 'pl' }) {
  const safeLat = Number.isFinite(lat) ? lat.toFixed(6) : '';
  const safeLng = Number.isFinite(lng) ? lng.toFixed(6) : '';

  let osmUrl = `https://www.openstreetmap.org/#map=17/${safeLat}/${safeLng}`;
  let title = 'Zgłoszenie: brakująca stacja paliw';
  let bodyLines = [
    '### Zgłoszenie brakującej lub błędnej stacji',
    `- **Współrzędne:** ${safeLat}, ${safeLng}`,
    `- **Aktywna karta:** ${card.toUpperCase()} (${region.toUpperCase()})`,
    `- **Mapa OSM:** ${osmUrl}`,
    '',
    '**Poprawna sieć (np. Circle K, Moya, BP):** ',
    '**Adres / opis:** '
  ];

  if (station) {
    const [osmType, osmId] = String(station.id || '').split('_');
    if ((osmType === 'node' || osmType === 'way' || osmType === 'relation') && osmId) {
      osmUrl = `https://www.openstreetmap.org/${osmType}/${osmId}`;
    }
    title = `Korekta stacji: ${station.brandName || station.rawName} (${station.id})`;
    bodyLines = [
      '### Zgłoszenie błędu danych stacji',
      `- **ID OSM:** \`${station.id}\``,
      `- **Obecnie wyświetlana sieć:** ${station.brandName || station.rawName}`,
      `- **Adres:** ${station.address || 'brak'}`,
      `- **Współrzędne:** ${safeLat}, ${safeLng}`,
      `- **Link do edycji w OSM:** ${osmUrl}`,
      '',
      '**Poprawna sieć (np. Circle K, Moya, Orlen):** ',
      '**Dodatkowe uwagi:** '
    ];
  }

  const githubUrl =
    `https://github.com/${GITHUB_REPO}/issues/new?` +
    `title=${encodeURIComponent(title)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;

  return { osmUrl, githubUrl };
}

export const DEFAULT_VEHICLES = {
  dkv: 'KGM Actyon',
  routex: 'Audi Q3'
};

export const RADIUS_OPTIONS_KM = [5, 15, 30, 50];

export const DEFAULT_CENTER = {
  lat: 52.2297,
  lng: 21.0122,
  label: 'Warszawa'
};

/**
 * Brand definitions with normalized regex patterns (word-boundary safe so
 * short names like BP, MOL, Jet, Eni, HEM never match unrelated words).
 */
export const BRANDS = {
  moya: {
    id: 'moya',
    name: 'Moya',
    short: 'MOYA',
    patterns: [/\bmoya\b/]
  },
  citronex: {
    id: 'citronex',
    name: 'Citronex',
    short: 'CITRO',
    patterns: [/\bcitronex\b/]
  },
  pieprzyk: {
    id: 'pieprzyk',
    name: 'Pieprzyk',
    short: 'PIEPRZ',
    patterns: [/\bpieprzyk\b/]
  },
  watis: {
    id: 'watis',
    name: 'Watis',
    short: 'WATIS',
    patterns: [/\bwatis\b/]
  },
  amic: {
    id: 'amic',
    name: 'Amic',
    short: 'AMIC',
    patterns: [/\bamic\b/]
  },
  circle_k: {
    id: 'circle_k',
    name: 'Circle K',
    short: 'CK',
    patterns: [/\bcircle\s*k\b/, /\bcirclek\b/]
  },
  mol: {
    id: 'mol',
    name: 'MOL',
    short: 'MOL',
    patterns: [/\bmol\b/, /\blotos\b/]
  },
  orlen: {
    id: 'orlen',
    name: 'Orlen',
    short: 'ORLEN',
    patterns: [/\borlen\b/]
  },
  bp: {
    id: 'bp',
    name: 'BP',
    short: 'BP',
    patterns: [/\bbp\b/]
  },
  bp_with_aral: {
    id: 'bp_with_aral',
    name: 'BP / Aral',
    short: 'BP',
    patterns: [/\bbp\b/, /\baral\b/]
  },
  omv: {
    id: 'omv',
    name: 'OMV',
    short: 'OMV',
    patterns: [/\bomv\b/]
  },
  enilive: {
    id: 'enilive',
    name: 'Enilive',
    short: 'ENI',
    patterns: [/\benilive\b/, /\beni\s+live\b/, /\beni\b/, /\bagip\b/]
  },
  eni_agip: {
    id: 'eni_agip',
    name: 'Eni / Agip',
    short: 'ENI',
    patterns: [/\benilive\b/, /\beni\s+live\b/, /\beni\b/, /\bagip\b/]
  },
  shell: {
    id: 'shell',
    name: 'Shell',
    short: 'SHELL',
    patterns: [/\bshell\b/]
  },
  aral: {
    id: 'aral',
    name: 'Aral',
    short: 'ARAL',
    patterns: [/\baral\b/]
  },
  tankpool24: {
    id: 'tankpool24',
    name: 'Tankpool24',
    short: 'TP24',
    patterns: [/\btankpool\s*24\b/, /\btankpool\b/, /\btp24\b/]
  },
  jet: {
    id: 'jet',
    name: 'Jet',
    short: 'JET',
    patterns: [/\bjet\b/]
  },
  hem_tamoil: {
    id: 'hem_tamoil',
    name: 'HEM / Tamoil',
    short: 'HEM',
    patterns: [/\bhem\b/, /\btamoil\b/]
  }
};

export const CARD_PROFILES = {
  dkv: {
    id: 'dkv',
    name: 'DKV',
    supportsEu: true,
    regions: {
      pl: {
        label: 'Polska',
        tier1Label: 'Max rabat',
        tier2Label: '2. kolejność',
        tier1: ['moya', 'citronex', 'pieprzyk', 'watis', 'amic'],
        tier2: ['circle_k', 'mol', 'orlen', 'bp']
      },
      eu: {
        label: 'Europa',
        tier1Label: 'Preferowane EU',
        tier2Label: '2. kolejność EU',
        tier1: ['shell', 'aral', 'tankpool24'],
        tier2: ['circle_k', 'orlen', 'jet', 'eni_agip', 'hem_tamoil']
      }
    }
  },
  routex: {
    id: 'routex',
    name: 'Routex',
    supportsEu: false,
    regions: {
      pl: {
        label: 'Polska',
        tier1Label: 'Preferowane',
        tier2Label: '',
        tier1: ['bp_with_aral', 'circle_k', 'omv', 'enilive'],
        tier2: []
      }
    }
  }
};

/**
 * Normalize text for reliable brand matching: lowercase, strip diacritics,
 * replace punctuation with spaces.
 */
export function normalizeText(value) {
  if (!value || typeof value !== 'string') return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Match OSM tags against the active card + region rules.
 * Returns { brandId, brandName, short, tier, tierLabel } or null if not preferred.
 */
export function matchStation(tags, cardId, regionKey) {
  const profile = CARD_PROFILES[cardId];
  if (!profile) return null;

  const effectiveRegion = profile.supportsEu && profile.regions[regionKey] ? regionKey : 'pl';
  const rules = profile.regions[effectiveRegion];
  if (!rules) return null;

  const fields = [
    normalizeText(tags?.brand),
    normalizeText(tags?.name),
    normalizeText(tags?.operator),
    normalizeText(tags?.['brand:en']),
    normalizeText(tags?.short_name)
  ].filter(Boolean);

  if (fields.length === 0) return null;

  // Check brand/name first, then operator, always preferring Tier 1 over Tier 2
  const findInList = (brandIds) => {
    for (const field of fields) {
      for (const brandId of brandIds) {
        const brand = BRANDS[brandId];
        if (!brand) continue;
        if (brand.patterns.some((rx) => rx.test(field))) {
          return brand;
        }
      }
    }
    return null;
  };

  const t1 = findInList(rules.tier1);
  if (t1) {
    return {
      brandId: t1.id,
      brandName: t1.name,
      short: t1.short,
      tier: 1,
      tierLabel: rules.tier1Label
    };
  }

  const t2 = findInList(rules.tier2);
  if (t2) {
    return {
      brandId: t2.id,
      brandName: t2.name,
      short: t2.short,
      tier: 2,
      tierLabel: rules.tier2Label
    };
  }

  return null;
}

export function getRegionRules(cardId, regionKey) {
  const profile = CARD_PROFILES[cardId] || CARD_PROFILES.dkv;
  const effectiveRegion = profile.supportsEu && profile.regions[regionKey] ? regionKey : 'pl';
  return {
    regionKey: effectiveRegion,
    ...profile.regions[effectiveRegion],
    tier1Brands: profile.regions[effectiveRegion].tier1.map((id) => BRANDS[id]),
    tier2Brands: profile.regions[effectiveRegion].tier2.map((id) => BRANDS[id])
  };
}

/**
 * Evaluate a station using its actual geographic location (in Poland vs EU).
 * Guarantees Polish stations NEVER receive EU rules (e.g. Shell in Poland is
 * always excluded even if the user manually selects the EU filter).
 */
export function evaluateStation(tags, cardId, regionMode, stationInPoland) {
  const profile = CARD_PROFILES[cardId];
  if (!profile) return null;

  // Routex is used strictly in Poland
  if (!profile.supportsEu) {
    if (!stationInPoland) return null;
    return matchStation(tags, cardId, 'pl');
  }

  // DKV supports PL and EU with strict geographic separation
  if (regionMode === 'pl' && !stationInPoland) return null;
  if (regionMode === 'eu' && stationInPoland) return null;

  const stationRegion = stationInPoland ? 'pl' : 'eu';
  return matchStation(tags, cardId, stationRegion);
}
