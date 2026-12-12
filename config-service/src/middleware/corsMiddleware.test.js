import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import corsMiddleware from './corsMiddleware.js';

const APP = 'https://meet.example.com';
const OTHER = 'https://evil.example.net';

let server;

const serve = (setting) => {
  const app = express();
  app.use(corsMiddleware(setting));
  app.get('/api/config', (req, res) => res.json({ ok: true }));
  server = app.listen(0);
  return `http://127.0.0.1:${server.address().port}`;
};

const get = (base, origin) => fetch(`${base}/api/config`, { headers: { Origin: origin } });

const preflight = (base, origin) =>
  fetch(`${base}/api/config`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization',
    },
  });

describe('corsMiddleware', () => {
  let warn;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    server?.close();
    server = undefined;
    vi.restoreAllMocks();
  });

  describe('with MEETINGS_ALLOWED_ORIGINS set', () => {
    it('allows a listed origin', async () => {
      const res = await get(serve(APP), APP);
      expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    });

    it('gives any other origin no CORS headers, so the browser blocks the response', async () => {
      const res = await get(serve(APP), OTHER);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('answers a preflight from a listed origin and not from another one', async () => {
      const base = serve(APP);

      const allowed = await preflight(base, APP);
      expect(allowed.status).toBe(204);
      expect(allowed.headers.get('access-control-allow-origin')).toBe(APP);

      const refused = await preflight(base, OTHER);
      expect(refused.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('takes a comma-separated list, ignoring spaces and trailing slashes', async () => {
      const second = 'https://studio.example.com';
      const base = serve(` ${APP}/ , ${second}// ,`);

      expect((await get(base, APP)).headers.get('access-control-allow-origin')).toBe(APP);
      expect((await get(base, second)).headers.get('access-control-allow-origin')).toBe(second);
      expect((await get(base, OTHER)).headers.get('access-control-allow-origin')).toBeNull();
    });

    it('matches whole origins only', async () => {
      const base = serve(APP);
      for (const origin of [`${APP}.evil.example.net`, 'http://meet.example.com', `${APP}:8443`]) {
        expect((await get(base, origin)).headers.get('access-control-allow-origin')).toBeNull();
      }
    });

    it('does not warn', () => {
      corsMiddleware(APP);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('with MEETINGS_ALLOWED_ORIGINS unset', () => {
    it('allows any origin and warns at start-up', async () => {
      const res = await get(serve(undefined), OTHER);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('MEETINGS_ALLOWED_ORIGINS'));
    });

    it('treats an empty or blank setting as unset', async () => {
      const res = await get(serve(' , '), OTHER);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(warn).toHaveBeenCalled();
    });
  });
});
