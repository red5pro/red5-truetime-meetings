import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import errorHandler from './errorHandler.js';

let server;
let base;
let logged;

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.post('/echo', (req, res) => res.json(req.body));
  app.get('/room/:id', (req, res) => res.json(req.params));
  app.get('/broken', () => {
    throw new Error('secret-in-the-message');
  });
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => server.close());

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('errorHandler', () => {
  it('answers invalid JSON without a stack trace, and logs none of it', async () => {
    const res = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"hostKey": secret-key',
    });

    expect(res.status).toBe(400);
    expect(await res.text()).toBe('{"error":"Invalid request"}');
    expect(logged).not.toHaveBeenCalled();
  });

  it('answers a badly encoded path without a stack trace', async () => {
    const res = await fetch(`${base}/room/%E0%A4%A`);

    expect(res.status).toBe(400);
    expect(await res.text()).toBe('{"error":"Invalid request"}');
  });

  it('answers and logs an unexpected error without its message', async () => {
    const res = await fetch(`${base}/broken`);

    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"Internal server error"}');
    expect(logged).toHaveBeenCalledWith('Unhandled error:', 'Error');
  });
});
