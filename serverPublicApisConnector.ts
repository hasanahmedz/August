import dns from 'dns/promises';
import net from 'net';
import { hasCloudflareProtection } from './serverPublicApisParser.ts';
import type { StoredVaultCredential } from './serverPublicApisVault.ts';
import type {
  PublicApiDiscoveryMetadata,
  PublicApiExecutionRequest,
  PublicApiExecutionResponse,
  PublicApiFreeTierStatus,
  PublicApiHttpMethod,
  PublicApiIntegrationRecord,
} from './src/types/publicApis.ts';

const SENSITIVE_QUERY_KEYS = new Set([
  'apikey',
  'api_key',
  'access_key',
  'key',
  'token',
  'access_token',
  'auth',
  'authorization',
  'secret',
  'client_secret',
  'password',
  'appid',
]);

export function redactSecretsFromUrl(
  rawUrl: string,
  cred?: StoredVaultCredential | null
): string {
  try {
    const parsed = new URL(rawUrl);
    const customParamLower = cred?.paramName?.toLowerCase();
    for (const key of Array.from(parsed.searchParams.keys())) {
      const kl = key.toLowerCase();
      if (
        SENSITIVE_QUERY_KEYS.has(kl) ||
        (customParamLower && kl === customParamLower) ||
        (cred?.secretValue && parsed.searchParams.get(key) === cred.secretValue)
      ) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(
      /([?&](?:api_?key|access_key|appid|token|secret|key|auth)=)[^&\s]+/gi,
      '$1[REDACTED]'
    );
  }
}

export function redactSensitiveText(
  text: string,
  cred?: StoredVaultCredential | null
): string {
  let out = String(text || '').replace(
    /([?&](?:api_?key|access_key|appid|token|secret|key|auth)=)[^&\s]+/gi,
    '$1[REDACTED]'
  );
  if (cred?.secretValue && cred.secretValue.length >= 6) {
    out = out.split(cred.secretValue).join('[REDACTED]');
  }
  if (cred?.password && cred.password.length >= 4) {
    out = out.split(cred.password).join('[REDACTED]');
  }
  return out;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(norm.slice(7));
    }
    return false;
  }
  return true;
}

/**
 * Strict SSRF firewall blocking localhost, private IPv4/IPv6 ranges, link-local,
 * cloud metadata hosts, and non-HTTP(S) schemes before opening any outbound socket.
 */
export async function validatePublicApiOutboundUrl(
  rawUrl: string,
  options?: { skipDns?: boolean }
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'Malformed external API URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: `Disallowed URL protocol "${parsed.protocol}".` };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return { ok: false, error: `Blocked restricted or local host "${host}".` };
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      return { ok: false, error: `Blocked private IP address "${host}".` };
    }
    return { ok: true, url: parsed };
  }

  if (!options?.skipDns) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (records.length === 0) {
        return { ok: false, error: `DNS lookup returned no addresses for ${host}.` };
      }
      for (const rec of records) {
        if (isPrivateOrBlockedIp(rec.address)) {
          return {
            ok: false,
            error: `DNS resolved ${host} to blocked private IP (${rec.address}).`,
          };
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: `DNS resolution failed for ${host}: ${
          err instanceof Error ? err.message : 'ENOTFOUND'
        }`,
      };
    }
  }

  return { ok: true, url: parsed };
}

/**
 * Lightweight, zero-dependency XML/RSS/Atom parser converting XML elements into clean JSON objects.
 */
export function parseXmlToStructuredJson(xmlText: string): unknown {
  const cleaned = xmlText
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) =>
      inner.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    )
    .trim();

  const decodeEntities = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .trim();

  const tagRe = /<\/?([a-zA-Z0-9:_-]+)([^>]*)>/g;
  type NodeObj = Record<string, unknown>;
  const stack: Array<{ tag: string; obj: NodeObj; text: string }> = [
    { tag: '__root__', obj: {}, text: '' },
  ];

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let safetyCounter = 0;

  while ((match = tagRe.exec(cleaned)) !== null && safetyCounter < 4000) {
    safetyCounter += 1;
    const textChunk = cleaned.slice(lastIndex, match.index);
    if (textChunk.trim()) {
      stack[stack.length - 1].text += textChunk;
    }
    lastIndex = tagRe.lastIndex;

    const fullTag = match[0];
    const tagName = match[1];
    const attrRaw = match[2] || '';
    const isClosing = fullTag.startsWith('</');
    const isSelfClosing = fullTag.endsWith('/>');

    if (isClosing) {
      if (stack.length > 1) {
        const popped = stack.pop()!;
        const parent = stack[stack.length - 1].obj;
        const val =
          Object.keys(popped.obj).length > 0
            ? popped.text.trim()
              ? { ...popped.obj, _text: decodeEntities(popped.text) }
              : popped.obj
            : decodeEntities(popped.text);

        if (val !== '') {
          const existing = parent[popped.tag];
          if (existing === undefined) {
            parent[popped.tag] = val;
          } else if (Array.isArray(existing)) {
            existing.push(val);
          } else {
            parent[popped.tag] = [existing, val];
          }
        }
      }
    } else {
      const attrs: NodeObj = {};
      const attrRe = /([a-zA-Z0-9:_-]+)\s*=\s*["']([^"']*)["']/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrRaw)) !== null) {
        attrs[`@${am[1]}`] = decodeEntities(am[2]);
      }

      if (isSelfClosing) {
        const parent = stack[stack.length - 1].obj;
        const existing = parent[tagName];
        const val = Object.keys(attrs).length > 0 ? attrs : '';
        if (existing === undefined) parent[tagName] = val;
        else if (Array.isArray(existing)) existing.push(val);
        else parent[tagName] = [existing, val];
      } else {
        stack.push({ tag: tagName, obj: attrs, text: '' });
      }
    }
  }

  return stack[0].obj;
}

class PerProviderRateLimiter {
  private readonly windows = new Map<string, number[]>();

  public async waitForSlot(apiId: string, requestsPerMinute: number): Promise<void> {
    const cap = Math.max(1, requestsPerMinute);
    const now = Date.now();
    const history = (this.windows.get(apiId) || []).filter((ts) => now - ts < 60_000);
    if (history.length >= cap) {
      const oldest = history[0];
      const waitMs = Math.min(4000, Math.max(50, 60_000 - (now - oldest)));
      await new Promise((r) => setTimeout(r, waitMs));
    }
    const updated = (this.windows.get(apiId) || []).filter((ts) => Date.now() - ts < 60_000);
    updated.push(Date.now());
    this.windows.set(apiId, updated);
  }
}

const rateLimiter = new PerProviderRateLimiter();

function injectAuthIntoRequest(
  urlObj: URL,
  headers: Record<string, string>,
  cred: StoredVaultCredential | null,
  apiName: string
): void {
  if (!cred) {
    if (!headers['User-Agent']) {
      headers['User-Agent'] = `AUGUST-Universal-Connector/1.0 (${apiName.slice(0, 32)})`;
    }
    return;
  }

  if (cred.credentialMode === 'apiKey_query' && cred.secretValue) {
    const param = cred.paramName || 'apiKey';
    urlObj.searchParams.set(param, cred.secretValue);
  } else if (cred.credentialMode === 'apiKey_header' && cred.secretValue) {
    headers[cred.paramName || 'X-Api-Key'] = cred.secretValue;
  } else if (
    (cred.credentialMode === 'bearer' || cred.credentialMode === 'oauth2_token') &&
    cred.secretValue
  ) {
    headers[cred.paramName || 'Authorization'] = cred.secretValue.startsWith('Bearer ')
      ? cred.secretValue
      : `Bearer ${cred.secretValue}`;
  } else if (cred.credentialMode === 'basic' && (cred.username || cred.password)) {
    const token = Buffer.from(`${cred.username || ''}:${cred.password || ''}`).toString('base64');
    headers.Authorization = `Basic ${token}`;
  } else if (cred.credentialMode === 'custom_headers') {
    if (cred.customHeaders) {
      for (const [k, v] of Object.entries(cred.customHeaders)) {
        if (k.trim() && v !== undefined) headers[k.trim()] = String(v);
      }
    } else if (cred.paramName && cred.secretValue) {
      headers[cred.paramName] = cred.secretValue;
    }
  }

  if (!headers['User-Agent']) {
    headers['User-Agent'] = 'AUGUST-Universal-Connector/1.0';
  }
}

function buildTargetUrl(
  record: PublicApiIntegrationRecord,
  req: PublicApiExecutionRequest
): string {
  const base = record.adapterProfile.baseEndpoint.replace(/\/+$/, '');
  const pathPart =
    req.path !== undefined ? req.path : record.adapterProfile.testPath || '';

  let full: string;
  if (/^https?:\/\//i.test(pathPart)) {
    full = pathPart;
  } else if (!pathPart) {
    full = base;
  } else if (pathPart.startsWith('?')) {
    full = `${base}${pathPart}`;
  } else if (pathPart.startsWith('/')) {
    full = `${base}${pathPart}`;
  } else {
    full = `${base}/${pathPart}`;
  }

  const urlObj = new URL(full);
  if (record.adapterProfile.defaultQueryParams) {
    for (const [k, v] of Object.entries(record.adapterProfile.defaultQueryParams)) {
      if (!urlObj.searchParams.has(k)) urlObj.searchParams.set(k, v);
    }
  }
  if (req.queryParams) {
    for (const [k, v] of Object.entries(req.queryParams)) {
      if (v !== undefined && v !== '') urlObj.searchParams.set(k, String(v));
    }
  }
  return urlObj.toString();
}

export async function executeUniversalConnectorCall(params: {
  record: PublicApiIntegrationRecord;
  request: PublicApiExecutionRequest;
  credential: StoredVaultCredential | null;
}): Promise<PublicApiExecutionResponse> {
  const { record, request, credential } = params;
  const startedAt = Date.now();
  const method: PublicApiHttpMethod =
    request.method || record.adapterProfile.defaultMethod || 'GET';

  if (!record.enabled) {
    return {
      ok: false,
      apiId: record.id,
      apiName: record.name,
      category: record.category,
      latencyMs: Date.now() - startedAt,
      error: `${record.name} is disabled by administrator policy.`,
    };
  }

  const requiresSecret = record.authType === 'apiKey' || record.authType === 'OAuth' || record.authType === 'X-Mashape-Key';
  if (requiresSecret && !credential) {
    return {
      ok: false,
      apiId: record.id,
      apiName: record.name,
      category: record.category,
      latencyMs: Date.now() - startedAt,
      error: `${record.name} requires ${record.authType} authentication. Add credentials in the Encrypted Server Vault first.`,
    };
  }

  const isMutating = method !== 'GET' && !(record.adapterProfile.protocol === 'graphql' && !/\bmutation\b/i.test(String(request.graphqlQuery || '')));
  const needsConfirmation =
    requiresSecret || isMutating || record.paidTierSuspected;

  if (needsConfirmation && !request.userConfirmed) {
    return {
      ok: false,
      apiId: record.id,
      apiName: record.name,
      category: record.category,
      requiresConfirmation: true,
      confirmationReason: requiresSecret
        ? `Authenticated ${record.authType} API call requires explicit approval.`
        : isMutating
        ? `Mutating ${method} call requires explicit approval.`
        : `Provider may enforce paid usage limits; confirm before calling.`,
      latencyMs: Date.now() - startedAt,
      method,
    };
  }

  let initialUrl: string;
  try {
    initialUrl = buildTargetUrl(record, request);
  } catch (err) {
    return {
      ok: false,
      apiId: record.id,
      apiName: record.name,
      category: record.category,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Invalid endpoint URL construction.',
    };
  }

  const maxPages = request.paginate ? Math.min(3, Math.max(1, request.maxPages || 2)) : 1;
  const maxRetries = Math.min(2, Math.max(0, record.rateLimitPolicy.maxRetries ?? 1));
  const timeoutMs = Math.min(20_000, Math.max(2_000, record.rateLimitPolicy.timeoutMs || 10_000));

  const aggregatedPages: unknown[] = [];
  let nextUrl: string | null = initialUrl;
  let lastStatusCode = 0;
  let lastContentType = '';
  let lastUrlCalled = initialUrl;
  let pagesFetched = 0;

  while (nextUrl && pagesFetched < maxPages) {
    const ssrf = await validatePublicApiOutboundUrl(nextUrl);
    if (!ssrf.ok) {
      return {
        ok: false,
        apiId: record.id,
        apiName: record.name,
        category: record.category,
        latencyMs: Date.now() - startedAt,
        error: ssrf.error,
      };
    }

    const urlObj = new URL(ssrf.url.toString());
    const reqHeaders: Record<string, string> = {
      Accept:
        record.adapterProfile.responseFormat === 'xml'
          ? 'application/xml, text/xml, application/rss+xml, */*'
          : 'application/json, text/plain, */*',
      ...(record.adapterProfile.defaultHeaders || {}),
      ...(request.headers || {}),
    };

    injectAuthIntoRequest(urlObj, reqHeaders, credential, record.name);

    let fetchBody: string | undefined;
    if (record.adapterProfile.protocol === 'graphql' && method === 'POST') {
      reqHeaders['Content-Type'] = 'application/json';
      fetchBody = JSON.stringify({
        query:
          request.graphqlQuery ||
          record.adapterProfile.sampleGraphqlQuery ||
          '{ __typename }',
        variables: request.graphqlVariables || {},
      });
    } else if (method !== 'GET' && request.body !== undefined) {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      fetchBody =
        typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    }

    lastUrlCalled = redactSecretsFromUrl(urlObj.toString(), credential);

    let responseOk = false;
    let bodyText = '';
    let respServerHeader: string | null = null;
    let lastAttemptErr = '';

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      await rateLimiter.waitForSlot(record.id, record.rateLimitPolicy.requestsPerMinute || 30);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const resp = await fetch(urlObj.toString(), {
          method,
          headers: reqHeaders,
          body: fetchBody,
          signal: ctrl.signal,
          redirect: 'follow',
        });
        clearTimeout(timer);
        lastStatusCode = resp.status;
        lastContentType = resp.headers.get('content-type') || '';
        respServerHeader = resp.headers.get('server');

        // Read bounded up to 256 KB
        const reader = resp.body?.getReader();
        if (reader) {
          const chunks: Uint8Array[] = [];
          let totalBytes = 0;
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              totalBytes += value.byteLength;
              if (totalBytes <= 262_144) {
                chunks.push(value);
              } else {
                const remain = 262_144 - (totalBytes - value.byteLength);
                if (remain > 0) chunks.push(value.subarray(0, remain));
                await reader.cancel().catch(() => {});
                break;
              }
            }
          }
          bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
        } else {
          bodyText = (await resp.text()).slice(0, 262_144);
        }

        if (hasCloudflareProtection(resp.status, respServerHeader, bodyText)) {
          return {
            ok: false,
            apiId: record.id,
            apiName: record.name,
            category: record.category,
            statusCode: resp.status,
            cloudflareBlocked: true,
            urlCalled: lastUrlCalled,
            method,
            latencyMs: Date.now() - startedAt,
            error: `Blocked by Cloudflare challenge (HTTP ${resp.status}).`,
          };
        }

        if (resp.status >= 500 && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
          continue;
        }

        responseOk = resp.ok;
        if (!resp.ok) {
          lastAttemptErr = redactSensitiveText(
            `HTTP ${resp.status}${bodyText ? `: ${bodyText.slice(0, 140).replace(/\s+/g, ' ')}` : ''}`,
            credential
          );
        }
        break;
      } catch (err) {
        clearTimeout(timer);
        lastAttemptErr = redactSensitiveText(
          err instanceof Error ? err.message : 'Outbound network request failed.',
          credential
        );
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
          continue;
        }
      }
    }

    if (!responseOk) {
      return {
        ok: false,
        apiId: record.id,
        apiName: record.name,
        category: record.category,
        statusCode: lastStatusCode || undefined,
        urlCalled: lastUrlCalled,
        method,
        contentType: lastContentType,
        latencyMs: Date.now() - startedAt,
        error: lastAttemptErr || 'External API request failed.',
      };
    }

    pagesFetched += 1;

    // Parse and validate response payload
    let parsedData: unknown = bodyText;
    let validationNote = 'Valid text/HTML response';

    const trimmed = bodyText.trim();
    if (
      lastContentType.includes('application/json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[')
    ) {
      try {
        parsedData = JSON.parse(trimmed);
        validationNote = 'Validated JSON response';
      } catch {
        validationNote = 'Malformed JSON payload received';
      }
    } else if (
      lastContentType.includes('xml') ||
      trimmed.startsWith('<xml') ||
      trimmed.startsWith('<?xml') ||
      trimmed.startsWith('<feed') ||
      trimmed.startsWith('<rss')
    ) {
      parsedData = parseXmlToStructuredJson(trimmed);
      validationNote = 'Parsed XML/RSS feed into structured JSON';
    } else if (lastContentType.includes('text/html')) {
      const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(bodyText);
      parsedData = {
        contentType: 'text/html',
        pageTitle: titleMatch ? titleMatch[1].trim() : record.name,
        excerpt: bodyText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600),
      };
      validationNote = 'Reachable API portal / HTML documentation URL';
    }

    aggregatedPages.push(parsedData);

    // Check next page link if pagination requested
    nextUrl = null;
    if (request.paginate && pagesFetched < maxPages && parsedData && typeof parsedData === 'object') {
      const nextCandidate = (parsedData as Record<string, unknown>).next;
      if (typeof nextCandidate === 'string' && /^https?:\/\//i.test(nextCandidate)) {
        nextUrl = nextCandidate;
      }
    }
  }

  const finalData = aggregatedPages.length === 1 ? aggregatedPages[0] : aggregatedPages;
  const rawPreview =
    typeof finalData === 'string'
      ? finalData.slice(0, 600)
      : JSON.stringify(finalData).slice(0, 600);

  return {
    ok: true,
    apiId: record.id,
    apiName: record.name,
    category: record.category,
    statusCode: lastStatusCode,
    latencyMs: Date.now() - startedAt,
    urlCalled: lastUrlCalled,
    method,
    contentType: lastContentType,
    pagesFetched,
    data: finalData,
    rawPreview,
    validationNote:
      pagesFetched > 1 ? `Fetched ${pagesFetched} pages` : undefined,
  };
}

/**
 * Safe non-destructive readiness check for keyed / OAuth / blocked endpoints.
 * Verifies valid URL, DNS resolution, TLS/TCP reachability without sending bogus credentials
 * or spamming heavy endpoints.
 */
export async function probeEndpointReadiness(
  record: PublicApiIntegrationRecord
): Promise<{
  reachable: boolean;
  statusCode?: number;
  cloudflareBlocked?: boolean;
  latencyMs: number;
  diagnostic: string;
}> {
  const startedAt = Date.now();
  const targetUrl = record.adapterProfile.baseEndpoint || record.officialUrl;
  const ssrf = await validatePublicApiOutboundUrl(targetUrl);
  if (!ssrf.ok) {
    return {
      reachable: false,
      latencyMs: Date.now() - startedAt,
      diagnostic: ssrf.error,
    };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    let resp = await fetch(ssrf.url.toString(), {
      method: 'HEAD',
      headers: { 'User-Agent': 'AUGUST-Readiness-Probe/1.0' },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (resp.status === 405 || resp.status === 400) {
      resp = await fetch(ssrf.url.toString(), {
        method: 'GET',
        headers: { 'User-Agent': 'AUGUST-Readiness-Probe/1.0' },
        signal: ctrl.signal,
        redirect: 'follow',
      });
    }
    if (
      (resp.status === 404 || resp.status === 405 || resp.status === 400) &&
      record.officialUrl &&
      record.officialUrl !== targetUrl
    ) {
      const docsSsrf = await validatePublicApiOutboundUrl(record.officialUrl);
      if (docsSsrf.ok) {
        resp = await fetch(docsSsrf.url.toString(), {
          method: 'HEAD',
          headers: { 'User-Agent': 'AUGUST-Readiness-Probe/1.0' },
          signal: ctrl.signal,
          redirect: 'follow',
        });
        if (resp.status === 405 || resp.status === 400) {
          resp = await fetch(docsSsrf.url.toString(), {
            method: 'GET',
            headers: { 'User-Agent': 'AUGUST-Readiness-Probe/1.0' },
            signal: ctrl.signal,
            redirect: 'follow',
          });
        }
      }
    }
    clearTimeout(timer);
    const serverHdr = resp.headers.get('server');
    if (
      (resp.status === 403 || resp.status === 503) &&
      String(serverHdr || '').toLowerCase().includes('cloudflare')
    ) {
      return {
        reachable: false,
        statusCode: resp.status,
        cloudflareBlocked: true,
        latencyMs: Date.now() - startedAt,
        diagnostic: `Cloudflare challenge active (HTTP ${resp.status})`,
      };
    }
    // 401/403 on an apiKey/OAuth endpoint actually proves the API server is alive and waiting for auth!
    const authAlive =
      (record.authType === 'apiKey' || record.authType === 'OAuth' || record.authType === 'X-Mashape-Key') &&
      (resp.status === 401 || resp.status === 403);
    const alive = (resp.status >= 200 && resp.status < 400) || authAlive;
    return {
      reachable: alive,
      statusCode: resp.status,
      latencyMs: Date.now() - startedAt,
      diagnostic: alive
        ? `Host reachable (HTTP ${resp.status})`
        : `Endpoint returned HTTP ${resp.status}`,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      reachable: false,
      latencyMs: Date.now() - startedAt,
      diagnostic: err instanceof Error ? err.message.slice(0, 120) : 'Connection failed',
    };
  }
}

/**
 * Automatic Documentation & OpenAPI Discovery Inspector.
 * Safely fetches the official documentation URL, detects Swagger/OpenAPI specs,
 * GraphQL endpoints, auth headers, pricing/free-tier hints, rate limits, and 404/410 dead links.
 */
export async function discoverOfficialDocumentation(
  record: PublicApiIntegrationRecord
): Promise<{
  reachable: boolean;
  discontinued: boolean;
  blocked: boolean;
  statusCode?: number;
  latencyMs: number;
  metadata: PublicApiDiscoveryMetadata;
  inferredFreeTier?: PublicApiFreeTierStatus;
  diagnostic: string;
}> {
  const startedAt = Date.now();
  const docTarget = record.docsUrl || record.officialUrl;
  const ssrf = await validatePublicApiOutboundUrl(docTarget);
  const nowIso = new Date().toISOString();

  if (!ssrf.ok) {
    return {
      reachable: false,
      discontinued: false,
      blocked: true,
      latencyMs: Date.now() - startedAt,
      metadata: {
        discoveredAt: nowIso,
        docsReachable: false,
        note: ssrf.error,
      },
      diagnostic: ssrf.error,
    };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const resp = await fetch(ssrf.url.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': 'AUGUST-Doc-Discovery/1.0',
        Accept: 'application/json, text/html, application/yaml, text/plain, */*',
      },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    clearTimeout(timer);

    const statusCode = resp.status;
    const serverHdr = resp.headers.get('server');
    const cType = (resp.headers.get('content-type') || '').toLowerCase();

    const reader = resp.body?.getReader();
    let bodyText = '';
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total <= 196_608) {
            chunks.push(value);
          } else {
            await reader.cancel().catch(() => {});
            break;
          }
        }
      }
      bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    } else {
      bodyText = (await resp.text()).slice(0, 196_608);
    }

    if (statusCode === 404 || statusCode === 410) {
      return {
        reachable: false,
        discontinued: true,
        blocked: false,
        statusCode,
        latencyMs: Date.now() - startedAt,
        metadata: {
          discoveredAt: nowIso,
          docsReachable: false,
          docsStatusCode: statusCode,
          note: `Official documentation URL returned HTTP ${statusCode} (Discontinued/Not Found).`,
        },
        diagnostic: `HTTP ${statusCode} — endpoint/docs not found`,
      };
    }

    if (hasCloudflareProtection(statusCode, serverHdr, bodyText)) {
      return {
        reachable: false,
        discontinued: false,
        blocked: true,
        statusCode,
        latencyMs: Date.now() - startedAt,
        metadata: {
          discoveredAt: nowIso,
          docsReachable: false,
          docsStatusCode: statusCode,
          note: `Cloudflare bot challenge active (HTTP ${statusCode}).`,
        },
        diagnostic: `Cloudflare challenge active (HTTP ${statusCode})`,
      };
    }

    const titleMatch = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(bodyText);
    const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : undefined;
    const lowerText = bodyText.toLowerCase();

    // Check if the URL itself serves OpenAPI / Swagger JSON
    let openApiUrl: string | undefined;
    let openApiPathsCount: number | undefined;
    if (
      (cType.includes('json') || bodyText.trim().startsWith('{')) &&
      (bodyText.includes('"openapi"') || bodyText.includes('"swagger"'))
    ) {
      openApiUrl = ssrf.url.toString();
      try {
        const spec = JSON.parse(bodyText) as { paths?: Record<string, unknown> };
        if (spec.paths && typeof spec.paths === 'object') {
          openApiPathsCount = Object.keys(spec.paths).length;
        }
      } catch {
        // partial truncated JSON still proves spec existence
      }
    } else {
      const specHrefRe =
        /(?:href|url|src)\s*[:=]\s*["']([^"']*(?:openapi|swagger)[^"']*\.(?:json|ya?ml)|[^"']*\/v[23]\/api-docs[^"']*)["']/i;
      const hm = specHrefRe.exec(bodyText);
      if (hm && hm[1]) {
        try {
          openApiUrl = new URL(hm[1], ssrf.url).toString();
        } catch {
          // ignore malformed href
        }
      }
    }

    // Attempt lightweight verification fetch on discovered same/public OpenAPI JSON URL
    if (openApiUrl && openApiPathsCount === undefined && /\.json$/i.test(openApiUrl)) {
      const specSsrf = await validatePublicApiOutboundUrl(openApiUrl);
      if (specSsrf.ok) {
        try {
          const specCtrl = new AbortController();
          const specTimer = setTimeout(() => specCtrl.abort(), 4500);
          const specResp = await fetch(specSsrf.url.toString(), {
            headers: { 'User-Agent': 'AUGUST-Doc-Discovery/1.0' },
            signal: specCtrl.signal,
          });
          clearTimeout(specTimer);
          if (specResp.ok) {
            const specTxt = (await specResp.text()).slice(0, 128_000);
            const specJson = JSON.parse(specTxt) as {
              openapi?: string;
              swagger?: string;
              paths?: Record<string, unknown>;
            };
            if ((specJson.openapi || specJson.swagger) && specJson.paths) {
              openApiPathsCount = Object.keys(specJson.paths).length;
            }
          }
        } catch {
          // keep openApiUrl link even if CORS/large parse skipped
        }
      }
    }

    const graphqlMatch = /https?:\/\/[^\s"'<>]+\/graphql\b|\/graphql\b/i.exec(bodyText);
    let graphqlEndpoint: string | undefined;
    if (graphqlMatch) {
      try {
        graphqlEndpoint = graphqlMatch[0].startsWith('http')
          ? graphqlMatch[0]
          : new URL(graphqlMatch[0], ssrf.url).toString();
      } catch {
        // ignore
      }
    }

    const authHeaderHints: string[] = [];
    if (lowerText.includes('x-api-key')) authHeaderHints.push('X-Api-Key');
    if (lowerText.includes('access_key')) authHeaderHints.push('access_key');
    if (lowerText.includes('authorization') && lowerText.includes('bearer')) {
      authHeaderHints.push('Authorization: Bearer');
    }
    if (lowerText.includes('oauth')) authHeaderHints.push('OAuth 2.0');

    const rateMatch =
      /(\d[\d,]*\s*(?:requests?|calls?|req)\s*(?:per|\/)\s*(?:second|sec|minute|min|hour|day|month)|rate\s*limit[^.<\n]{0,60})/i.exec(
        bodyText.replace(/<[^>]+>/g, ' ')
      );
    const rateLimitHint = rateMatch ? rateMatch[1].replace(/\s+/g, ' ').trim() : undefined;

    const freeTierSignals: string[] = [];
    if (/\bfree\s+(?:tier|plan|forever|api|access)\b/i.test(lowerText)) {
      freeTierSignals.push('free tier/plan mentioned');
    }
    if (/\bfreemium\b/i.test(lowerText)) freeTierSignals.push('freemium');
    if (/\bnon-?commercial\b/i.test(lowerText)) freeTierSignals.push('non-commercial free use');
    if (/\bopen\s+source\b/i.test(lowerText) || /\bno\s+api\s+key\b/i.test(lowerText)) {
      freeTierSignals.push('open/no-key note');
    }

    const paidSignals =
      /\b(?:paid\s+plan|subscription\s+required|credit\s+card\s+required|enterprise\s+only)\b/i.test(
        lowerText
      );

    let inferredFreeTier: PublicApiFreeTierStatus | undefined;
    if (freeTierSignals.length > 0 && paidSignals) {
      inferredFreeTier = 'freemium';
    } else if (freeTierSignals.length > 0 && record.authType === 'No') {
      inferredFreeTier = 'verified_free';
    } else if (freeTierSignals.length > 0) {
      inferredFreeTier = 'freemium';
    } else if (paidSignals) {
      inferredFreeTier = 'paid_only';
    }

    const pricingMatch =
      /((?:free\s+(?:tier|plan|forever)|starting\s+at\s+\$\d+|freemium|no\s+credit\s+card)[^.<\n]{0,60})/i.exec(
        bodyText.replace(/<[^>]+>/g, ' ')
      );
    const pricingHint = pricingMatch ? pricingMatch[1].replace(/\s+/g, ' ').trim() : undefined;

    const okDocs = statusCode >= 200 && statusCode < 400;
    return {
      reachable: okDocs,
      discontinued: false,
      blocked: !okDocs,
      statusCode,
      latencyMs: Date.now() - startedAt,
      metadata: {
        discoveredAt: nowIso,
        docsReachable: okDocs,
        docsStatusCode: statusCode,
        openApiUrl,
        openApiPathsCount,
        graphqlEndpoint,
        authHeaderHints: authHeaderHints.length > 0 ? authHeaderHints : undefined,
        rateLimitHint,
        pricingHint,
        freeTierSignals: freeTierSignals.length > 0 ? freeTierSignals : undefined,
        pageTitle,
        note: openApiUrl
          ? `Discovered OpenAPI spec${typeof openApiPathsCount === 'number' ? ` (${openApiPathsCount} paths)` : ''}`
          : okDocs
          ? 'Official documentation reachable and indexed'
          : `Documentation returned HTTP ${statusCode}`,
      },
      inferredFreeTier,
      diagnostic: openApiUrl
        ? `Docs HTTP ${statusCode} · OpenAPI spec detected`
        : `Docs HTTP ${statusCode}${pageTitle ? ` · ${pageTitle.slice(0, 48)}` : ''}`,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      reachable: false,
      discontinued: false,
      blocked: true,
      latencyMs: Date.now() - startedAt,
      metadata: {
        discoveredAt: nowIso,
        docsReachable: false,
        note: err instanceof Error ? err.message.slice(0, 120) : 'Documentation fetch failed',
      },
      diagnostic: err instanceof Error ? err.message.slice(0, 120) : 'Documentation fetch failed',
    };
  }
}
