import jwt from 'jsonwebtoken';

// Google's ID token signing certificates, keyed by `kid`
const CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

let cache = { certs: null, expires: 0 };

async function googleCerts() {
  if (cache.certs && Date.now() < cache.expires) return cache.certs;
  const response = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`Can't fetch Google's certificates: HTTP ${response.status}`);
  }
  const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1];
  cache = { certs: await response.json(), expires: Date.now() + Number(maxAge ?? 3600) * 1000 };
  return cache.certs;
}

/**
 * The claims of a valid Google ID token issued to `clientId`, or null when it isn't one. Throws
 * when Google's certificates can't be fetched, since then no token can be checked.
 */
export async function verifyGoogleIdToken(token, clientId) {
  const kid = jwt.decode(token, { complete: true })?.header?.kid;
  if (!kid || !clientId) return null;
  const cert = (await googleCerts())[kid];
  if (!cert) return null;
  try {
    return jwt.verify(token, cert, { algorithms: ['RS256'], audience: clientId, issuer: ISSUERS });
  } catch {
    return null;
  }
}

/**
 * Whether `email` may host any room: MEETINGS_HOST_EMAILS lists addresses and `@domain` entries,
 * separated by commas.
 */
export function isHostEmail(email, list = process.env.MEETINGS_HOST_EMAILS ?? '') {
  if (typeof email !== 'string' || email === '') return false;
  const address = email.toLowerCase();
  return list
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => (entry.startsWith('@') ? address.endsWith(entry) : address === entry));
}
