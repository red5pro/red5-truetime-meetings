import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { bearerToken } from './conferenceTokenMiddleware.js';

const MEETINGS_CONFIG_ADMIN_TOKEN =
  process.env.MEETINGS_CONFIG_ADMIN_TOKEN || 'default-admin-token-change-me';

// Stream Manager signs with the SHA-256 of its secret repeated to fill 32 bytes (JwtUtil.keyFromString)
const smSecret = process.env.R5AS_AUTH_SECRET;
const smKey = smSecret && createHash('sha256').update(Buffer.alloc(32, smSecret)).digest();

/** The claims of a Stream Manager login token, or null when it isn't a valid one */
const verifyStreamManagerToken = (token) => {
  if (!smKey) return null;
  try {
    return jwt.verify(token, smKey, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
};

/** Lets a request through with the config admin token or a Stream Manager administrator's token */
const authMiddleware = (req, res, next) => {
  if (!req.headers.authorization) {
    return res.status(401).json({ error: 'Authorization header required' });
  }

  const token = bearerToken(req);
  if (token === MEETINGS_CONFIG_ADMIN_TOKEN) {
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
