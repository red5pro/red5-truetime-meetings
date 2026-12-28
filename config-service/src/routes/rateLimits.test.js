import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import red5Service from '../services/red5Service.js';
import apiRoutes from './apiRoutes.js';

// The limits apiRoutes puts on the public routes. The limiter itself is tested in rateLimit.test.js.

let server;
let base;

beforeAll(async () => {
  vi.spyOn(red5Service, 'getClient').mockRejectedValue(
    new Error('Master key or secret not configured'),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api', apiRoutes);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
  server.close();
  vi.restoreAllMocks();
});

// Each test uses its own client IP, through the trusted proxy's X-Forwarded-For
const post = (path, ip) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: '{}',
  });

const postTimes = async (path, ip, times) => {
  const statuses = [];
  for (let i = 0; i < times; i++) statuses.push((await post(path, ip)).status);
  return statuses;
};

describe('API rate limits', () => {
  it('allows 60 token requests a minute per IP, then answers 429', async () => {
    const statuses = await postTimes('/api/generate-token', '203.0.113.1', 61);
    expect(statuses.slice(0, 60)).not.toContain(429);
    expect(statuses[60]).toBe(429);
  });

  it('allows 20 new rooms a minute per IP, then answers 429', async () => {
    const statuses = await postTimes('/api/rooms', '203.0.113.2', 21);
    expect(statuses.slice(0, 20)).not.toContain(429);
    expect(statuses[20]).toBe(429);
  });

  it('says when to retry', async () => {
    await postTimes('/api/rooms', '203.0.113.3', 20);
    const res = await post('/api/rooms', '203.0.113.3');
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({ error: 'Too many requests; try again later' });
  });

  it('keeps the token and room limits apart', async () => {
    await postTimes('/api/rooms', '203.0.113.4', 21);
    expect((await post('/api/generate-token', '203.0.113.4')).status).not.toBe(429);
  });

  it('counts by client IP, so one client hitting the limit does not block another', async () => {
    await postTimes('/api/rooms', '203.0.113.5', 21);
    expect((await post('/api/rooms', '203.0.113.6')).status).not.toBe(429);
  });

  it('caps all API requests at 600 a minute per IP', async () => {
    const ip = '203.0.113.7';
    const statuses = [];
    for (let i = 0; i < 601; i++) {
      const res = await fetch(`${base}/api/health-check`, { headers: { 'X-Forwarded-For': ip } });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 600)).not.toContain(429);
    expect(statuses[600]).toBe(429);
  });

  it.each([
    ['config writes', 'POST', '/api/config', 30, '203.0.113.8'],
    ['host keys', 'POST', '/api/rooms/team-sync/host-key', 60, '203.0.113.9'],
    ['node checks', 'GET', '/api/check-node-group-availability', 60, '203.0.113.10'],
  ])('limits %s per IP', async (_what, method, path, max, ip) => {
    const statuses = [];
    for (let i = 0; i <= max; i++) {
      const res = await fetch(`${base}${path}`, { method, headers: { 'X-Forwarded-For': ip } });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, max)).not.toContain(429);
    expect(statuses[max]).toBe(429);
  });
});
