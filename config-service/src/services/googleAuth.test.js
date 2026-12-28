import { describe, expect, it } from 'vitest';
import { isHostEmail } from './googleAuth.js';

const LIST = 'alex@example.com, @red5.net ,';

describe('isHostEmail', () => {
  it('matches listed addresses, ignoring case', () => {
    expect(isHostEmail('alex@example.com', LIST)).toBe(true);
    expect(isHostEmail('Alex@Example.com', LIST)).toBe(true);
  });

  it('matches every address of a listed @domain', () => {
    expect(isHostEmail('sam@red5.net', LIST)).toBe(true);
  });

  it('does not match other addresses or look-alike domains', () => {
    expect(isHostEmail('sam@example.com', LIST)).toBe(false);
    expect(isHostEmail('sam@notred5.net', LIST)).toBe(false);
    expect(isHostEmail('alex@example.com.evil.io', LIST)).toBe(false);
  });

  it('matches nothing with an empty list or without an email', () => {
    expect(isHostEmail('alex@example.com', '')).toBe(false);
    expect(isHostEmail('', LIST)).toBe(false);
    expect(isHostEmail(undefined, LIST)).toBe(false);
  });
});
