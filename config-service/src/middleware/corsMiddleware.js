import cors from 'cors';

// Websites allowed to call this service from a browser, e.g. https://meet.example.com
export default function corsMiddleware(setting = process.env.MEETINGS_ALLOWED_ORIGINS) {
  const allowedOrigins = (setting || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (!allowedOrigins.length) {
    console.warn(
      'MEETINGS_ALLOWED_ORIGINS is not set: any website can call this service from a browser',
    );
  }
  return cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined);
}
