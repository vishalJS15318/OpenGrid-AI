/**
 * Next.js route handler — a same-origin proxy for the OpenGrid-AI API.
 *
 * Keeping this handler in front of the API means the browser never needs CORS,
 * and you can add auth/session checks here before forwarding a request.
 */
const API_BASE = process.env.OPENGRID_API_URL ?? 'http://127.0.0.1:4310';

export async function GET(request) {
  const incoming = new URL(request.url);
  const target = new URL('/api/opengrid/rows', API_BASE);
  incoming.searchParams.forEach((value, key) => target.searchParams.set(key, value));

  let response;
  try {
    response = await fetch(target, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
  } catch (error) {
    return Response.json(
      { error: 'OpenGrid API is not reachable: ' + (error.message ?? error) },
      { status: 502 },
    );
  }

  const body = await response.text();
  return new Response(body, {
    status: response.status,
    headers: {
      'content-type': response.headers.get('content-type') ?? 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
