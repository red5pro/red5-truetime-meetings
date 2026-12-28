import { describe, expect, it } from 'vitest';
import { hostKeyFor, isHostKey } from './hostKeys.js';

const SECRET = 'conference-secret';

describe('host keys', () => {
  it('are the same for the same room and secret, and URL-safe', () => {
    const key = hostKeyFor(SECRET, 'team-sync');

    expect(hostKeyFor(SECRET, 'team-sync')).toBe(key);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('differ between rooms and between secrets', () => {
    const key = hostKeyFor(SECRET, 'team-sync');

    expect(hostKeyFor(SECRET, 'team-sync-2')).not.toBe(key);
    expect(hostKeyFor('another-secret', 'team-sync')).not.toBe(key);
  });

  it('are accepted only for their own room', () => {
    const key = hostKeyFor(SECRET, 'team-sync');

    expect(isHostKey(SECRET, 'team-sync', key)).toBe(true);
    expect(isHostKey(SECRET, 'other-room', key)).toBe(false);
    expect(isHostKey('rotated-secret', 'team-sync', key)).toBe(false);
  });

  it.each([undefined, null, '', 42, {}, 'not-a-key'])('rejects %j', (key) => {
    expect(isHostKey(SECRET, 'team-sync', key)).toBe(false);
  });
});
