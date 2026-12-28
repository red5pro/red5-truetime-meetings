import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { bearerToken } from './conferenceTokenMiddleware.js';

// The old built-in default. A deployment still using it is treated as having no token.
const INSECURE_DEFAULT = 'default-admin-token-change-me';

const configuredToken = () => {
  const token = process.env.MEETINGS_CONFIG_ADMIN_TOKEN?.trim();
  return token && token !== INSECURE_DEFAULT ? token : '';
};

const sameToken = (a, b) => {
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
};

// Stream Manager signs with the SHA-256 of its secret repeated to fill 32 bytes (JwtUtil.keyFromString)
const smSecret = process.env.R5AS_AUTH_SECRET;
const smKey = smSecret && crypto.createHash('sha256').update(Buffer.alloc(32, smSecret)).digest();

/** The claims of a Stream Manager login token, or null when it isn't a valid one */
const verifyStreamManagerToken = (token) => {
  if (!smKey) return null;
  try {
    return jwt.verify(token, smKey, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
};

/**
 * Lets a request through with the config admin token or a Stream Manager administrator's token.
 * Without MEETINGS_CONFIG_ADMIN_TOKEN or R5AS_AUTH_SECRET set, nobody gets through.
 */
const authMiddleware = (req, res, next) => {
  const expected = configuredToken();
  if (!expected && !smKey) {
    return res.status(503).json({
      error:
        'Config updates are disabled: neither MEETINGS_CONFIG_ADMIN_TOKEN nor R5AS_AUTH_SECRET is set',
    });
  }

  if (!req.headers.authorization) {
    return res.status(401).json({ error: 'Authorization header required' });
  }

  const token = bearerToken(req);
  if (expected && sameToken(token, expected)) {
    return next();
  }

  const claims = verifyStreamManagerToken(token);
  if (!claims) {
    return res.status(401).json({ error: 'Invalid authentication token' });
  }

  const roles = String(claims.roles ?? '').split(',');
  if (!roles.some((role) => role.trim() === 'ROLE_ADMIN')) {
    return res.status(403).json({ error: 'Stream Manager administrator access required' });
  }

  next();
};

export default authMiddleware;
