import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';

const CONFIG_TOKEN = 'config-admin-token';
const SM_SECRET = 'stream-manager-secret';

/** Stream Manager's signing key: the SHA-256 of its secret repeated to fill 32 bytes */
const smKey = (secret) => crypto.createHash('sha256').update(Buffer.alloc(32, secret)).digest();

const smToken = ({ roles = 'ROLE_ADMIN', secret = SM_SECRET, ...options } = {}) =>
  jwt.sign({ sub: 'someone', roles }, smKey(secret), { algorithm: 'HS256', ...options });

/** Sends a request through the middleware, loaded with these settings (it reads the secret once) */
const send = async ({ configToken = '', smSecret = '' }, authorization) => {
  vi.stubEnv('MEETINGS_CONFIG_ADMIN_TOKEN', configToken);
  vi.stubEnv('R5AS_AUTH_SECRET', smSecret);
  vi.resetModules();
  const { default: authMiddleware } = await import('./authMiddleware.js');

  const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
  const next = vi.fn();
  authMiddleware({ headers: authorization ? { authorization } : {} }, res, next);
  // What the caller gets: let through, or the status it was refused with
  return next.mock.calls.length ? 'allowed' : res.status.mock.calls[0][0];
};

const BOTH = { configToken: CONFIG_TOKEN, smSecret: SM_SECRET };

afterEach(() => vi.unstubAllEnvs());

describe('authMiddleware', () => {
  describe('with both logins set up', () => {
    it('accepts the config admin token', async () => {
      expect(await send(BOTH, `Bearer ${CONFIG_TOKEN}`)).toBe('allowed');
    });

    it.each(['ROLE_ADMIN', 'ROLE_USER,ROLE_ADMIN', 'ROLE_USER, ROLE_ADMIN'])(
      'accepts a Stream Manager login with the roles %j',
      async (roles) => {
        expect(await send(BOTH, `Bearer ${smToken({ roles })}`)).toBe('allowed');
      },
    );

    it.each(['ROLE_USER', 'ROLE_ADMINISTRATOR', 'NOT_ROLE_ADMIN', '', undefined, null])(
      'answers 403 to a Stream Manager login with the roles %j',
      async (roles) => {
        const token = jwt.sign({ sub: 'someone', roles }, smKey(SM_SECRET));
        expect(await send(BOTH, `Bearer ${token}`)).toBe(403);
      },
    );

    it('answers 401 to a Stream Manager login that is expired, forged or unsigned', async () => {
      const unsigned = jwt.sign({ roles: 'ROLE_ADMIN' }, null, { algorithm: 'none' });

      expect(await send(BOTH, `Bearer ${smToken({ expiresIn: -10 })}`)).toBe(401);
      expect(await send(BOTH, `Bearer ${smToken({ secret: 'guessed' })}`)).toBe(401);
      expect(await send(BOTH, `Bearer ${unsigned}`)).toBe(401);
    });

    it.each([undefined, 'Bearer ', 'Bearer wrong', CONFIG_TOKEN, `Basic ${CONFIG_TOKEN}`])(
      'answers 401 to the header %j',
      async (header) => {
        expect(await send(BOTH, header)).toBe(401);
      },
    );
  });

  describe('with only the config admin token', () => {
    it('accepts it', async () => {
      expect(await send({ configToken: CONFIG_TOKEN }, `Bearer ${CONFIG_TOKEN}`)).toBe('allowed');
    });

    it('answers 401 to a Stream Manager login', async () => {
      expect(await send({ configToken: CONFIG_TOKEN }, `Bearer ${smToken()}`)).toBe(401);
    });
  });

  // No token, a blank one, and the old built-in default all count as not set
  describe.each(['', '  ', 'default-admin-token-change-me'])(
    'with the config token %j',
    (token) => {
      it('accepts a Stream Manager login', async () => {
        const settings = { configToken: token, smSecret: SM_SECRET };
        expect(await send(settings, `Bearer ${smToken()}`)).toBe('allowed');
      });

      it('answers 401 to that token when Stream Manager logins are on', async () => {
        const settings = { configToken: token, smSecret: SM_SECRET };
        expect(await send(settings, `Bearer ${token}`)).toBe(401);
      });

      it('answers 503 to everyone when they are off too', async () => {
        expect(await send({ configToken: token }, `Bearer ${token}`)).toBe(503);
        expect(await send({ configToken: token }, `Bearer ${smToken()}`)).toBe(503);
      });
    },
  );
});
