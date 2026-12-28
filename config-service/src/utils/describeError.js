/**
 * An error for the logs: the name, code and HTTP status of it and its causes. Never the error itself
 * or its message: MySQL errors carry the query with the settings being saved, S3 errors the access
 * key and signed request, HTTP errors the Authorization header, and JSON errors a piece of the text.
 */
export function describeError(error) {
  const parts = [];
  for (let e = error; e && parts.length < 5; e = e.cause) {
    const status = e.response?.status ?? e.$metadata?.httpStatusCode;
    parts.push([e.name ?? typeof e, e.code, status && `HTTP ${status}`].filter(Boolean).join(' '));
  }
  return parts.join(' < ');
}
