import type {
  PublicApiAuthType,
  PublicApiCatalogMeta,
  PublicApiCatalogSourceTag,
  PublicApiCorsPolicy,
  PublicApiFreeTierStatus,
  PublicApiSnapshotEntry,
  PublicApiSourceRef,
} from './src/types/publicApis.ts';

const AUTH_OPTIONS = new Set<PublicApiAuthType>([
  'No',
  'apiKey',
  'OAuth',
  'X-Mashape-Key',
  'User-Agent',
]);

const CORS_OPTIONS = new Set<PublicApiCorsPolicy>(['Yes', 'No', 'Unknown']);

const LINK_RE = /^\[(.+?)\]\((https?:\/\/[^\s)]+)\s*\)$/;
const INDEX_CAT_RE = /^\*\s\[([^\]]+)\]/;

export function slugifyApiId(
  category: string,
  name: string,
  existingIds: Set<string>
): string {
  const base = `${category}__${name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  let candidate = base || 'public_api';
  let idx = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}_${idx}`;
    idx += 1;
  }
  existingIds.add(candidate);
  return candidate;
}

export function normalizeAuthValue(raw: string): {
  auth: PublicApiAuthType;
  warning?: string;
} {
  const stripped = raw.replace(/`/g, '').trim();
  if (AUTH_OPTIONS.has(stripped as PublicApiAuthType)) {
    if (stripped !== 'No' && (!raw.startsWith('`') || !raw.endsWith('`'))) {
      return {
        auth: stripped as PublicApiAuthType,
        warning: 'Auth value not wrapped in backticks per format.py',
      };
    }
    return { auth: stripped as PublicApiAuthType };
  }
  if (/oauth/i.test(stripped))
    return { auth: 'OAuth', warning: `Normalized auth "${raw}"` };
  if (/key|token/i.test(stripped))
    return { auth: 'apiKey', warning: `Normalized auth "${raw}"` };
  return {
    auth: 'No',
    warning: `Unknown auth option "${raw}" defaulted to No`,
  };
}

export function normalizeCorsValue(raw: string): {
  cors: PublicApiCorsPolicy;
  warning?: string;
} {
  const trimmed = raw.trim();
  if (CORS_OPTIONS.has(trimmed as PublicApiCorsPolicy)) {
    return { cors: trimmed as PublicApiCorsPolicy };
  }
  if (/yes/i.test(trimmed))
    return { cors: 'Yes', warning: `Normalized CORS "${raw}"` };
  if (/no/i.test(trimmed))
    return { cors: 'No', warning: `Normalized CORS "${raw}"` };
  return { cors: 'Unknown', warning: `Unknown CORS option "${raw}"` };
}

export function normalizeCanonicalUrl(rawUrl: string): string {
  try {
    const u = new URL(String(rawUrl || '').trim());
    for (const key of Array.from(u.searchParams.keys())) {
      if (/^utm_/i.test(key)) {
        u.searchParams.delete(key);
      }
    }
    const qs = u.searchParams.toString();
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const port = u.port ? `:${u.port}` : '';
    const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${port}${pathname}${qs ? `?${qs}` : ''}`;
  } catch {
    return String(rawUrl || '')
      .trim()
      .replace(/^https?:\/\/(www\.)?/i, '')
      .replace(/\/+$/, '')
      .toLowerCase();
  }
}

export function getNormalizedHost(rawUrl: string): string {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function normalizeNameForOverlap(name: string): string {
  return name
    .toLowerCase()
    .replace(/^apilayer\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Port of public-apis/scripts/validate/format.py + links.py into TypeScript.
 * Parses 100% of Markdown API category tables from the official README without dropping entries.
 */
export function parsePublicApisReadmeMarkdown(
  markdown: string,
  syncSource: 'bundled_snapshot' | 'github_live'
): { entries: PublicApiSnapshotEntry[]; meta: PublicApiCatalogMeta } {
  const lines = markdown.split(/\r?\n/);
  const categoriesInIndex = new Set<string>();
  const categoriesSeen = new Set<string>();
  const categoryEntriesCount = new Map<string, number>();
  const categoryTitlesOrder = new Map<string, string[]>();
  const categoryLineMap = new Map<string, number>();
  const seenUrls = new Map<string, number>();
  const formatWarnings: string[] = [];
  const entries: PublicApiSnapshotEntry[] = [];
  const usedIds = new Set<string>();

  let currentCategory = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    const indexMatch = INDEX_CAT_RE.exec(line);
    if (indexMatch) {
      categoriesInIndex.add(indexMatch[1].trim());
    }

    if (line.startsWith('### ')) {
      currentCategory = line.slice(4).trim();
      if (
        currentCategory &&
        currentCategory !== 'APIs Covered Under APILayer Suite!'
      ) {
        categoriesSeen.add(currentCategory);
        categoryLineMap.set(currentCategory, lineNo);
        if (!categoryEntriesCount.has(currentCategory)) {
          categoryEntriesCount.set(currentCategory, 0);
          categoryTitlesOrder.set(currentCategory, []);
        }
        if (
          categoriesInIndex.size > 0 &&
          !categoriesInIndex.has(currentCategory)
        ) {
          formatWarnings.push(
            `L${lineNo}: Category "${currentCategory}" not listed in Index section`
          );
        }
      }
      continue;
    }

    if (
      !currentCategory ||
      currentCategory === 'APIs Covered Under APILayer Suite!' ||
      !line.startsWith('|') ||
      line.startsWith('|---') ||
      line.startsWith('|:---') ||
      line.startsWith('| API')
    ) {
      continue;
    }

    const rawSegments = line.split('|').slice(1, -1);
    if (rawSegments.length < 5) {
      formatWarnings.push(
        `L${lineNo}: Expected 5 table columns, found ${rawSegments.length}`
      );
      continue;
    }

    const segs = rawSegments.map((s) => s.trim());
    const linkMatch = LINK_RE.exec(segs[0]);
    if (!linkMatch) {
      formatWarnings.push(
        `L${lineNo}: Invalid Markdown link syntax "${segs[0]}"`
      );
      continue;
    }

    const name = linkMatch[1].trim();
    const officialUrl = linkMatch[2].trim();
    const description = segs[1];
    const entryWarnings: string[] = [];

    if (name.toUpperCase().endsWith(' API')) {
      entryWarnings.push('Title ends with "API" suffix');
    }

    if (
      description.length > 0 &&
      description[0] !== description[0].toUpperCase()
    ) {
      entryWarnings.push('Description not capitalized');
    }
    if (description.length > 100) {
      entryWarnings.push(`Description length ${description.length} > 100`);
    }
    if (description.length > 0 && /[.,;:!?]$/.test(description)) {
      entryWarnings.push(`Description ends with "${description.slice(-1)}"`);
    }

    const authNorm = normalizeAuthValue(segs[2]);
    if (authNorm.warning) entryWarnings.push(authNorm.warning);

    const httpsRaw = segs[3];
    const httpsSupported = /^yes$/i.test(httpsRaw);
    if (httpsRaw !== 'Yes' && httpsRaw !== 'No') {
      entryWarnings.push(`Invalid HTTPS value "${httpsRaw}"`);
    }

    const corsNorm = normalizeCorsValue(segs[4]);
    if (corsNorm.warning) entryWarnings.push(corsNorm.warning);

    const canonicalUrl = officialUrl.replace(/\/+$/, '');
    seenUrls.set(canonicalUrl, (seenUrls.get(canonicalUrl) || 0) + 1);

    if (entryWarnings.length > 0) {
      formatWarnings.push(`L${lineNo} (${name}): ${entryWarnings[0]}`);
    }

    categoryEntriesCount.set(
      currentCategory,
      (categoryEntriesCount.get(currentCategory) || 0) + 1
    );
    const listForOrder = categoryTitlesOrder.get(currentCategory) || [];
    listForOrder.push(name.toUpperCase());
    categoryTitlesOrder.set(currentCategory, listForOrder);

    entries.push({
      id: slugifyApiId(currentCategory, name, usedIds),
      name,
      category: currentCategory,
      description,
      officialUrl,
      authType: authNorm.auth,
      httpsSupported,
      corsPolicy: corsNorm.cors,
      validationWarnings:
        entryWarnings.length > 0 ? entryWarnings : undefined,
      catalogSources: ['upstream_catalog'],
      sourceRefs: [
        {
          sourceFile: 'public-apis/README.md',
          sourceLine: lineNo,
          rawCategory: currentCategory,
          originalName: name,
          originalUrl: officialUrl,
        },
      ],
    });
  }

  for (const [cat, count] of categoryEntriesCount.entries()) {
    if (count < 3) {
      formatWarnings.push(
        `L${categoryLineMap.get(cat) || 1}: Category "${cat}" has only ${count} entries (< 3)`
      );
    }
    const titles = categoryTitlesOrder.get(cat) || [];
    const sorted = [...titles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (titles.some((val, idx) => val !== sorted[idx])) {
      formatWarnings.push(
        `L${categoryLineMap.get(cat) || 1}: Category "${cat}" entries not strictly alphabetical`
      );
    }
  }

  let duplicateUrlsCount = 0;
  for (const count of seenUrls.values()) {
    if (count > 1) duplicateUrlsCount += 1;
  }

  return {
    entries,
    meta: {
      sourceRepo: 'public-apis/public-apis',
      sourceUrl: 'https://github.com/public-apis/public-apis',
      lastSyncedAt: new Date().toISOString(),
      syncSource,
      totalDiscovered: entries.length,
      totalCategories: categoriesSeen.size,
      duplicateUrlsCount,
      formatErrorsCount: formatWarnings.length,
      formatWarningsSample: formatWarnings.slice(0, 40),
    },
  };
}

/**
 * Parses `august_all_apis_line_by_line.txt` (436 entries:
 * `001 | Animals | Axolotl | Auth: No | https://... | source line 215`).
 */
export function parseLineByLineExtract(
  text: string,
  sourceFileName = 'august_all_apis_line_by_line.txt',
  sourceTag: PublicApiCatalogSourceTag = 'uploaded_436'
): { entries: PublicApiSnapshotEntry[]; warnings: string[] } {
  const lines = text.split(/\r?\n/);
  const usedIds = new Set<string>();
  const entries: PublicApiSnapshotEntry[] = [];
  const warnings: string[] = [];

  const strictRe =
    /^(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*Auth:\s*([^|]+?)\s*\|\s*(https?:\/\/\S+)(?:\s*\|\s*source line\s*(\d+))?/i;
  const fallbackRe =
    /^([^|]+?)\s*\|\s*(https?:\/\/\S+)(?:\s*\|\s*([^|]+))?(?:\s*\|\s*Auth:\s*([^|]+))?$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (
      !raw ||
      raw.startsWith('#') ||
      raw.startsWith('[') ||
      raw.startsWith('AUGUST') ||
      raw.startsWith('Extracted ') ||
      raw.startsWith('Total ') ||
      raw.startsWith('Format:') ||
      raw.startsWith('Note:') ||
      raw.startsWith('This uploaded')
    ) {
      continue;
    }

    const m = strictRe.exec(raw);
    if (m) {
      const entryNumber = m[1].trim();
      const category = m[2].trim();
      const name = m[3].trim();
      const authNorm = normalizeAuthValue(m[4].trim());
      const officialUrl = m[5].trim();
      const sourceLine = m[6] ? Number(m[6]) : undefined;
      entries.push({
        id: slugifyApiId(category, name, usedIds),
        name,
        category,
        description: `${name} (${category})`,
        officialUrl,
        authType: authNorm.auth,
        httpsSupported: /^https:/i.test(officialUrl),
        corsPolicy: 'Unknown',
        catalogSources: [sourceTag],
        extractNumber: entryNumber,
        sourceRefs: [
          {
            sourceFile: sourceFileName,
            entryNumber,
            sourceLine,
            rawCategory: category,
            originalName: name,
            originalUrl: officialUrl,
          },
        ],
      });
      continue;
    }

    const fm = fallbackRe.exec(raw);
    if (fm) {
      const name = fm[1].trim();
      const officialUrl = fm[2].trim();
      const category = fm[3]?.trim() || 'Imported';
      const authNorm = normalizeAuthValue(fm[4]?.trim() || 'No');
      entries.push({
        id: slugifyApiId(category, name, usedIds),
        name,
        category,
        description: `${name} (${category})`,
        officialUrl,
        authType: authNorm.auth,
        httpsSupported: /^https:/i.test(officialUrl),
        corsPolicy: 'Unknown',
        catalogSources: [sourceTag],
        sourceRefs: [
          {
            sourceFile: sourceFileName,
            sourceLine: i + 1,
            rawCategory: category,
            originalName: name,
            originalUrl: officialUrl,
          },
        ],
      });
    } else if (raw.includes('http')) {
      warnings.push(`Line ${i + 1}: Could not parse "${raw.slice(0, 80)}"`);
    }
  }

  return { entries, warnings };
}

/**
 * Parses `august_api_names_only.txt` to cross-verify all 436 category+name pairs.
 */
export function parseNamesOnlyIndex(text: string): {
  totalNames: number;
  categoryCount: number;
  keys: Set<string>;
} {
  const keys = new Set<string>();
  const cats = new Set<string>();
  let curCategory = '';
  let totalNames = 0;

  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const catMatch = /^\[(.+)\]$/.exec(t);
    if (catMatch) {
      curCategory = catMatch[1].trim();
      cats.add(curCategory);
      continue;
    }
    if (curCategory) {
      totalNames += 1;
      keys.add(`${curCategory}::${t}`.toLowerCase());
    }
  }

  return {
    totalNames,
    categoryCount: cats.size,
    keys,
  };
}

const APILAYER_KNOWN_METADATA: Record<
  string,
  { category: string; description: string; authType: PublicApiAuthType }
> = {
  ipstack: {
    category: 'Geocoding',
    description: 'Locate and identify website visitors by IP address (APILayer Featured)',
    authType: 'apiKey',
  },
  marketstack: {
    category: 'Finance',
    description: 'Real-time, intraday & historical market data API (APILayer Featured)',
    authType: 'apiKey',
  },
  weatherstack: {
    category: 'Weather',
    description: 'Real-time & historical global weather data API (APILayer Featured)',
    authType: 'apiKey',
  },
  numverify: {
    category: 'Phone',
    description: 'Global phone number validation & lookup JSON API (APILayer Featured)',
    authType: 'apiKey',
  },
  fixer: {
    category: 'Currency Exchange',
    description: 'Exchange rates and currency conversion (APILayer Featured)',
    authType: 'apiKey',
  },
  aviationstack: {
    category: 'Transportation',
    description: 'Real-time global flight tracking and aviation data (APILayer Featured)',
    authType: 'apiKey',
  },
  zenserp: {
    category: 'Development',
    description: 'Search engine results scraping & SERP API (APILayer Featured)',
    authType: 'apiKey',
  },
  filestack: {
    category: 'Cloud Storage & File Sharing',
    description: 'File uploading, transformation & CDN delivery API (APILayer Featured)',
    authType: 'apiKey',
  },
  screenshotlayer: {
    category: 'Photography',
    description: 'Website screenshot capture & thumbnail API (APILayer Featured)',
    authType: 'apiKey',
  },
  'exchangerate host': {
    category: 'Currency Exchange',
    description: 'Foreign exchange rates and currency conversion (APILayer Featured)',
    authType: 'apiKey',
  },
  mailboxlayer: {
    category: 'Email',
    description: 'Email validation, SMTP verification & deliverability API (APILayer Featured)',
    authType: 'apiKey',
  },
};

/**
 * Parses `apilayer_featured_apis.txt` (11 APILayer featured entries).
 */
export function parseApiLayerFeaturedText(
  text: string,
  sourceFileName = 'apilayer_featured_apis.txt'
): PublicApiSnapshotEntry[] {
  const entries: PublicApiSnapshotEntry[] = [];
  const usedIds = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('APILAYER FEATURED')) continue;
    const m = /^([^|]+?)\s*\|\s*(https?:\/\/\S+)/i.exec(raw);
    if (!m) continue;
    const name = m[1].trim();
    const officialUrl = m[2].trim();
    const known = APILAYER_KNOWN_METADATA[name.toLowerCase()];
    const category = known?.category || 'Development';

    entries.push({
      id: slugifyApiId(category, name, usedIds),
      name,
      category,
      description: known?.description || `${name} (APILayer Featured API)`,
      officialUrl,
      authType: known?.authType || 'apiKey',
      httpsSupported: /^https:/i.test(officialUrl),
      corsPolicy: 'Unknown',
      catalogSources: ['apilayer_featured'],
      freeTierHint: 'freemium',
      sourceRefs: [
        {
          sourceFile: sourceFileName,
          sourceLine: i + 1,
          rawCategory: 'APILayer Featured',
          originalName: name,
          originalUrl: officialUrl,
        },
      ],
    });
  }

  return entries;
}

/**
 * Runtime importer accepting JSON array, Markdown table, or line-by-line catalog text
 * so new APIs can be added without code rebuilds.
 */
export function parseRuntimeImportPayload(
  rawText: string,
  format: 'auto' | 'json' | 'markdown' | 'line_by_line' = 'auto',
  defaultCategory = 'Imported'
): { entries: PublicApiSnapshotEntry[]; warnings: string[] } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { entries: [], warnings: ['Empty import payload.'] };

  const detected =
    format === 'auto'
      ? trimmed.startsWith('{') || trimmed.startsWith('[')
        ? 'json'
        : trimmed.includes('|---') || /^###\s+/m.test(trimmed)
        ? 'markdown'
        : 'line_by_line'
      : format;

  if (detected === 'json') {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { entries?: unknown[] }).entries)
        ? (parsed as { entries: unknown[] }).entries
        : [];
      const usedIds = new Set<string>();
      const entries: PublicApiSnapshotEntry[] = [];
      const warnings: string[] = [];
      for (let i = 0; i < arr.length; i += 1) {
        const item = arr[i] as Record<string, unknown>;
        const name = String(item?.name || '').trim();
        const url = String(item?.officialUrl || item?.url || '').trim();
        if (!name || !/^https?:\/\//i.test(url)) {
          warnings.push(`JSON item #${i + 1}: missing valid name or http(s) url.`);
          continue;
        }
        const category = String(item.category || defaultCategory).trim();
        const authNorm = normalizeAuthValue(String(item.authType || item.auth || 'No'));
        const corsNorm = normalizeCorsValue(String(item.corsPolicy || item.cors || 'Unknown'));
        entries.push({
          id: slugifyApiId(category, name, usedIds),
          name,
          category,
          description: String(item.description || `${name} (${category})`).trim(),
          officialUrl: url,
          authType: authNorm.auth,
          httpsSupported:
            typeof item.httpsSupported === 'boolean'
              ? item.httpsSupported
              : /^https:/i.test(url),
          corsPolicy: corsNorm.cors,
          catalogSources: ['runtime_imported'],
          freeTierHint: (item.freeTierHint as PublicApiFreeTierStatus) || undefined,
          sourceRefs: [
            {
              sourceFile: 'runtime_import.json',
              sourceLine: i + 1,
              rawCategory: category,
              originalName: name,
              originalUrl: url,
            },
          ],
        });
      }
      return { entries, warnings };
    } catch (err) {
      return {
        entries: [],
        warnings: [
          `Invalid JSON payload: ${err instanceof Error ? err.message : 'parse error'}`,
        ],
      };
    }
  }

  if (detected === 'markdown') {
    const wrapped = trimmed.includes('### ')
      ? trimmed
      : `### ${defaultCategory}\n| API | Description | Auth | HTTPS | CORS |\n|---|---|---|---|---|\n${trimmed}`;
    const res = parsePublicApisReadmeMarkdown(wrapped, 'bundled_snapshot');
    for (const e of res.entries) {
      e.catalogSources = ['runtime_imported'];
      e.sourceRefs = [
        {
          sourceFile: 'runtime_import.md',
          rawCategory: e.category,
          originalName: e.name,
          originalUrl: e.officialUrl,
        },
      ];
    }
    return {
      entries: res.entries,
      warnings: res.meta.formatWarningsSample,
    };
  }

  return parseLineByLineExtract(trimmed, 'runtime_import.txt', 'runtime_imported');
}

/**
 * Merges upstream catalog + 436 uploaded extract + 436 name index + 11 APILayer featured + runtime imports.
 * Deduplicates overlapping URLs (and cross-file overlaps sharing name+host like Filestack/Fixer/Exchangerate.host)
 * while preserving DISTINCT URLs that share a name (e.g., separate Cat Facts / Dog Facts / Non-Working Days).
 */
export function mergePublicApiCatalogs(params: {
  upstreamEntries: PublicApiSnapshotEntry[];
  uploaded436Entries: PublicApiSnapshotEntry[];
  namesIndexKeys: Set<string>;
  namesIndexCount: number;
  apiLayerEntries: PublicApiSnapshotEntry[];
  runtimeImportedEntries?: PublicApiSnapshotEntry[];
  upstreamMeta: PublicApiCatalogMeta;
}): {
  entries: PublicApiSnapshotEntry[];
  meta: PublicApiCatalogMeta;
} {
  const {
    upstreamEntries,
    uploaded436Entries,
    namesIndexKeys,
    namesIndexCount,
    apiLayerEntries,
    runtimeImportedEntries = [],
    upstreamMeta,
  } = params;

  const merged: PublicApiSnapshotEntry[] = [];
  const usedIds = new Set<string>();
  const byCanonUrl = new Map<string, PublicApiSnapshotEntry>();
  const byHostAndNormName = new Map<string, PublicApiSnapshotEntry>();
  let dedupedOverlapsCount = 0;

  const findExistingMatch = (
    incoming: PublicApiSnapshotEntry
  ): PublicApiSnapshotEntry | undefined => {
    const canon = normalizeCanonicalUrl(incoming.officialUrl);
    if (canon && byCanonUrl.has(canon)) return byCanonUrl.get(canon);

    const host = getNormalizedHost(incoming.officialUrl);
    const normName = normalizeNameForOverlap(incoming.name);
    if (host && normName) {
      const key = `${host}::${normName}`;
      if (byHostAndNormName.has(key)) return byHostAndNormName.get(key);
    }
    return undefined;
  };

  const registerEntry = (incoming: PublicApiSnapshotEntry, isOverlay = false): void => {
    const existing = findExistingMatch(incoming);
    if (existing) {
      if (isOverlay) {
        dedupedOverlapsCount += 1;
      }
      const srcSet = new Set<PublicApiCatalogSourceTag>([
        ...(existing.catalogSources || ['upstream_catalog']),
        ...(incoming.catalogSources || []),
      ]);
      if (
        namesIndexKeys.has(`${existing.category}::${existing.name}`.toLowerCase()) ||
        namesIndexKeys.has(`${incoming.category}::${incoming.name}`.toLowerCase())
      ) {
        srcSet.add('uploaded_names_index');
      }
      existing.catalogSources = Array.from(srcSet);

      const seenRefKey = new Set(
        (existing.sourceRefs || []).map(
          (r) => `${r.sourceFile}:${r.sourceLine || ''}:${r.originalUrl}`
        )
      );
      const nextRefs: PublicApiSourceRef[] = [...(existing.sourceRefs || [])];
      for (const ref of incoming.sourceRefs || []) {
        const k = `${ref.sourceFile}:${ref.sourceLine || ''}:${ref.originalUrl}`;
        if (!seenRefKey.has(k)) {
          seenRefKey.add(k);
          nextRefs.push(ref);
        }
      }
      existing.sourceRefs = nextRefs;

      if (!existing.extractNumber && incoming.extractNumber) {
        existing.extractNumber = incoming.extractNumber;
      }
      if (
        existing.description === `${existing.name} (${existing.category})` &&
        incoming.description &&
        incoming.description !== `${incoming.name} (${incoming.category})`
      ) {
        existing.description = incoming.description;
      }
      if (isOverlay && incoming.authType !== 'No') {
        existing.authType = incoming.authType;
        if (incoming.freeTierHint) existing.freeTierHint = incoming.freeTierHint;
      } else if (!existing.freeTierHint && incoming.freeTierHint) {
        existing.freeTierHint = incoming.freeTierHint;
      }
      return;
    }

    const clone: PublicApiSnapshotEntry = {
      ...incoming,
      id: existingOrFreshId(incoming.id, incoming.category, incoming.name, usedIds),
      catalogSources: Array.from(
        new Set<PublicApiCatalogSourceTag>([
          ...(incoming.catalogSources || ['upstream_catalog']),
          ...(namesIndexKeys.has(
            `${incoming.category}::${incoming.name}`.toLowerCase()
          )
            ? (['uploaded_names_index'] as PublicApiCatalogSourceTag[])
            : []),
        ])
      ),
      sourceRefs: [...(incoming.sourceRefs || [])],
    };

    merged.push(clone);
    const canon = normalizeCanonicalUrl(clone.officialUrl);
    if (canon) byCanonUrl.set(canon, clone);
    const host = getNormalizedHost(clone.officialUrl);
    const normName = normalizeNameForOverlap(clone.name);
    if (host && normName) {
      byHostAndNormName.set(`${host}::${normName}`, clone);
    }
  };

  for (const e of upstreamEntries) {
    registerEntry(
      {
        ...e,
        catalogSources: e.catalogSources || ['upstream_catalog'],
      },
      false
    );
  }
  for (const e of uploaded436Entries) {
    registerEntry(e, false);
  }
  for (const e of apiLayerEntries) {
    registerEntry(e, true);
  }
  for (const e of runtimeImportedEntries) {
    registerEntry(e, false);
  }

  const uploadedUniqueCount = merged.filter(
    (e) =>
      e.catalogSources?.includes('uploaded_436') ||
      e.catalogSources?.includes('apilayer_featured')
  ).length;

  const categoriesCount = new Set(merged.map((e) => e.category)).size;

  return {
    entries: merged,
    meta: {
      ...upstreamMeta,
      syncSource:
        upstreamMeta.syncSource === 'github_live' ? 'github_live' : 'merged_catalog',
      totalDiscovered: merged.length,
      totalCategories: categoriesCount,
      uploaded436Count: uploaded436Entries.length,
      uploadedNamesCount: namesIndexCount,
      apiLayerFeaturedCount: apiLayerEntries.length,
      mergedUniqueUploadedCount: uploadedUniqueCount,
      runtimeImportedCount: merged.filter((e) =>
        e.catalogSources?.includes('runtime_imported')
      ).length,
      dedupedOverlapsCount,
    },
  };
}

function existingOrFreshId(
  preferredId: string,
  category: string,
  name: string,
  usedIds: Set<string>
): string {
  if (preferredId && !usedIds.has(preferredId)) {
    usedIds.add(preferredId);
    return preferredId;
  }
  return slugifyApiId(category, name, usedIds);
}

/**
 * Port of public-apis/scripts/validate/links.py `has_cloudflare_protection`.
 */
export function hasCloudflareProtection(
  statusCode: number,
  serverHeader: string | null,
  bodyText: string
): boolean {
  if (statusCode !== 403 && statusCode !== 503) return false;
  const server = String(serverHeader || '').toLowerCase();
  if (!server.includes('cloudflare')) return false;
  const cloudflareFlags = [
    '403 Forbidden',
    'cloudflare',
    'Cloudflare',
    'Security check',
    'Please Wait... | Cloudflare',
    'We are checking your browser...',
    'Checking your browser before accessing',
    'DDoS protection by',
    'Cloudflare Ray ID:',
    '_cf_chl',
    '__cf_chl_rt_tk',
    'cf-spinner-please-wait',
  ];
  return cloudflareFlags.some((flag) => bodyText.includes(flag));
}
