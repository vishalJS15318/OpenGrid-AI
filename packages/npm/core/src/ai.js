import { validateAiFormulaResponse } from './enterprise.js';

/**
 * Ask the configured server endpoint for a formula. The browser never sees a
 * provider key; `token` is the application's own bearer token, if required.
 */
export async function requestAiFormula({
  endpoint,
  prompt,
  columns,
  fetchImpl = fetch,
  signal,
  token = '',
  headers = {},
}) {
  if (!endpoint) throw Error('Configure a server-side AI endpoint');
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...headers,
    },
    body: JSON.stringify({ prompt, columns }),
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(payload.error ?? 'AI endpoint returned HTTP ' + response.status);
  return validateAiFormulaResponse(payload, columns.map((c) => (typeof c === 'string' ? c : c.field)));
}
