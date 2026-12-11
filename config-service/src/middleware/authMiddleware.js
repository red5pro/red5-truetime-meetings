import crypto from 'crypto';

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

/** Config writes need `Authorization: Bearer <MEETINGS_CONFIG_ADMIN_TOKEN>`; without one set, they're off. */
const authMiddleware = (req, res, next) => {
  const expected = configuredToken();
  if (!expected) {
    return res
      .status(503)
      .json({ error: 'Config updates are disabled: MEETINGS_CONFIG_ADMIN_TOKEN is not set' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Authorization header required' });
  }

  const token = authHeader.replace('Bearer ', '');
  if (!sameToken(token, expected)) {
    return res.status(401).json({ error: 'Invalid authentication token' });
  }

  next();
};

export default authMiddleware;
