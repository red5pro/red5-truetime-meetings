import { isIPv6 } from 'node:net';

// Requests allowed per client IP in each one-minute window. Counted in memory, per config-service instance.
const WINDOW_MS = 60_000;

// An IPv6 client usually has a whole /64 to pick addresses from, so the /64 is what's counted
const clientKey = (ip) => {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [left, right] = ip.split('::').map((half) => half.split(':').filter(Boolean));
  const groups = right
    ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
    : left;
  return groups.slice(0, 4).join(':');
};

export default function rateLimit(max) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits) if (entry.reset <= now) hits.delete(ip);
  }, WINDOW_MS).unref();

  return (req, res, next) => {
    const now = Date.now();
    const client = clientKey(req.ip);
    let entry = hits.get(client);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + WINDOW_MS };
      hits.set(client, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests; try again later' });
    }
    next();
  };
}
