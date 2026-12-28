import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import rateLimit from './rateLimit.js';

const respond = () => {
  const res = { statusCode: undefined, body: undefined, headers: {} };
  res.set = (name, value) => {
    res.headers[name] = value;
    return res;
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

const hit = (limiter, ip = '203.0.113.7') => {
  const res = respond();
  const next = vi.fn();
  limiter({ ip }, res, next);
  return { res, next };
};

describe('rateLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets an IP make the allowed number of requests in a minute', () => {
    const limiter = rateLimit(3);
    for (let i = 0; i < 3; i++) {
      const { res, next } = hit(limiter);
      expect(next).toHaveBeenCalledOnce();
      expect(res.statusCode).toBeUndefined();
    }
  });

  it('answers 429 with Retry-After once an IP goes over the limit', () => {
    const limiter = rateLimit(2);
    hit(limiter);
    vi.advanceTimersByTime(15_000);
    hit(limiter);

    const { res, next } = hit(limiter);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({ error: 'Too many requests; try again later' });
    expect(res.headers['Retry-After']).toBe('45');
  });

  it('counts each IP separately', () => {
    const limiter = rateLimit(1);
    hit(limiter, '203.0.113.7');
    expect(hit(limiter, '203.0.113.7').res.statusCode).toBe(429);

    const other = hit(limiter, '198.51.100.20');
    expect(other.next).toHaveBeenCalledOnce();
  });

  it('starts a new count when the minute is over', () => {
    const limiter = rateLimit(1);
    hit(limiter);
    expect(hit(limiter).res.statusCode).toBe(429);

    vi.advanceTimersByTime(60_000);
    const { res, next } = hit(limiter);
    expect(next).toHaveBeenCalledOnce();
    expect(res.statusCode).toBeUndefined();
  });

  it('keeps separate counts for separate limiters', () => {
    const general = rateLimit(1);
    const tight = rateLimit(1);
    hit(tight);
    expect(hit(general).next).toHaveBeenCalledOnce();
  });

  it('counts the addresses of an IPv6 /64 together', () => {
    const limiter = rateLimit(1);
    hit(limiter, '2001:db8:1:2::1');

    expect(hit(limiter, '2001:db8:1:2:aaaa:bbbb:cccc:dddd').res.statusCode).toBe(429);
    expect(hit(limiter, '2001:db8:1:3::1').next).toHaveBeenCalledOnce();
  });

  it('counts IPv4 addresses written as IPv6 separately', () => {
    const limiter = rateLimit(1);
    hit(limiter, '::ffff:203.0.113.7');

    expect(hit(limiter, '::ffff:203.0.113.8').next).toHaveBeenCalledOnce();
  });
});
