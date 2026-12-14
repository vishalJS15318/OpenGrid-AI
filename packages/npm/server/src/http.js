import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './ai-handler.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function safeEqual(a, b) {
  const left = createHash('sha256').update(String(a)).digest();
  const right = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(left, right);
}

function sendJson(response, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  });
  response.end(body);
}

function actorName(value) {
  const text = String(value ?? '').slice(0, 120);
  return /^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,119}$/.test(text) ? text : 'anonymous';
}

function readJsonBody(request, maxBytes) {
  const type = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    return Promise.reject(new HttpError(415, 'Content-Type must be application/json'));
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    request.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, `Request body must be at most ${maxBytes} bytes`));
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'Request body must be valid JSON'));
      }
    });
    request.on('error', () => reject(new HttpError(400, 'Request stream failed')));
  });
}

async function serveStatic(request, response, root, pathname, method, logger, indexPath) {
  if (method !== 'GET' && method !== 'HEAD') {
    throw new HttpError(405, 'Method not allowed', { Allow: 'GET, HEAD' });
  }
  const base = path.resolve(root);
  let relative = pathname === '/' ? indexPath : pathname;
  let file = path.resolve(base, '.' + relative);
  if (file !== base && !file.startsWith(base + path.sep)) throw new HttpError(404, 'Not found');
  let info = await stat(file).catch(() => null);
  if (info?.isDirectory()) {
    file = path.join(file, 'index.html');
    info = await stat(file).catch(() => null);
  }
  if (!info?.isFile()) throw new HttpError(404, 'Not found');
  response.writeHead(200, {
    'Content-Type': CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
    ...SECURITY_HEADERS,
  });
  if (method === 'HEAD') {
    response.end();
    return;
  }
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file);
    stream.on('error', (error) => {
      logger?.error?.('static stream failed', error);
      response.destroy();
      reject(error);
    });
    stream.on('end', resolve);
    stream.pipe(response);
  });
}

/**
 * Compose the API and static handler.
 *
 * `tokens` maps bearer tokens to actor names. When it is omitted the server is
 * open, which is only appropriate for a local demo; production deployments
 * must supply tokens and place the server behind TLS.
 */
export function createApp({
  repository = null,
  ai = null,
  audit = null,
  staticRoot = null,
  staticIndex = '/index.html',
  tokens = null,
  trustActorHeader = false,
  maxBodyBytes = 32 * 1024,
  logger = console,
} = {}) {
  const auth = tokens && Object.keys(tokens).length > 0 ? new Map(Object.entries(tokens)) : null;

  function authenticate(request) {
    if (!auth) {
      return {
        actor: trustActorHeader ? actorName(request.headers['x-opengrid-actor']) : 'anonymous',
      };
    }
    const header = String(request.headers.authorization ?? '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new HttpError(401, 'Missing bearer token', { 'WWW-Authenticate': 'Bearer' });
    for (const [candidate, actor] of auth) {
      if (safeEqual(candidate, token)) return { actor: actorName(actor) };
    }
    throw new HttpError(401, 'Invalid bearer token', { 'WWW-Authenticate': 'Bearer' });
  }

  return async function handler(request, response) {
    try {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      } catch {
        throw new HttpError(400, 'Malformed URL');
      }
      const url = new URL(request.url, 'http://localhost');
      const method = request.method ?? 'GET';
      const ip = request.socket?.remoteAddress ?? 'unknown';

      if (pathname === '/api/opengrid/health') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed', { Allow: 'GET' });
        sendJson(response, 200, {
          ok: true,
          aiConfigured: Boolean(ai?.configured),
          rows: Boolean(repository),
          audit: Boolean(audit),
        });
        return;
      }

      if (pathname === '/api/opengrid/rows') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed', { Allow: 'GET' });
        authenticate(request);
        if (!repository) throw new HttpError(503, 'Row repository is not configured');
        let result;
        try {
          const rawFilters = url.searchParams.get('filters');
          let filters = [];
          if (rawFilters) {
            try {
              filters = JSON.parse(rawFilters);
            } catch {
              throw new Error('filters must be valid JSON');
            }
          }
          result = repository.list({
            search: url.searchParams.get('search') ?? url.searchParams.get('q') ?? '',
            sort: url.searchParams.get('sort') ?? undefined,
            direction: url.searchParams.get('direction') ?? 'asc',
            limit: url.searchParams.get('limit') ?? url.searchParams.get('pageSize') ?? undefined,
            page: url.searchParams.get('page') ?? undefined,
            cursor: url.searchParams.get('cursor') ?? undefined,
            filters,
            logicOperator: url.searchParams.get('logic') ?? url.searchParams.get('logicOperator') ?? undefined,
          });
        } catch (error) {
          throw new HttpError(400, error.message);
        }
        sendJson(response, 200, result);
        return;
      }

      if (pathname === '/api/opengrid/ai-formula') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed', { Allow: 'POST' });
        const { actor } = authenticate(request);
        if (!ai) throw new HttpError(503, 'AI proxy is not configured');
        let body;
        try {
          body = await readJsonBody(request, maxBodyBytes);
          const result = await ai.handle({ ...body, actor, ip });
          sendJson(response, 200, result);
        } catch (error) {
          if (error instanceof HttpError && error.status !== 401) {
            try {
              await audit?.append(
                'ai.rejected',
                { status: error.status, reason: error.message },
                actor,
              );
            } catch (auditError) {
              logger?.error?.('audit write failed for ai.rejected', auditError);
            }
          }
          throw error;
        }
        return;
      }

      if (pathname === '/api/opengrid/audit') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed', { Allow: 'GET' });
        authenticate(request);
        if (!audit) throw new HttpError(503, 'Audit log is not configured');
        const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') ?? 50) || 50));
        const entries = await audit.recent(limit);
        const integrity = await audit.verify();
        sendJson(response, 200, { entries, integrity });
        return;
      }

      if (pathname.startsWith('/api/')) throw new HttpError(404, 'Unknown API endpoint');
      if (!staticRoot) throw new HttpError(404, 'Not found');
      await serveStatic(request, response, staticRoot, pathname, method, logger, staticIndex);
    } catch (error) {
      const expected = error instanceof HttpError;
      const status = expected ? error.status : 500;
      if (!expected) logger?.error?.(error);
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendJson(
        response,
        status,
        { error: expected ? error.message : 'Internal server error' },
        expected ? error.headers : {},
      );
    }
  };
}

export function startServer({ port = 0, host = '127.0.0.1', ...options } = {}) {
  const server = http.createServer(createApp(options));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const address = server.address();
      resolve({
        server,
        port: address.port,
        url: `http://${host}:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
