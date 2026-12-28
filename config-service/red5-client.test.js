import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pubnubOptions = vi.hoisted(() => []);
vi.mock('pubnub', () => ({
  default: class {
    constructor(options) {
      pubnubOptions.push(options);
    }
    grantToken = async () => 'pubnub-token';
  },
}));

const { default: Red5Client } = await import('./red5-client.js');

const MASTER_KEY = 'master-key-0123456789';

/** A master secret holding these credentials, encrypted as Red5 Cloud does */
const masterSecret = (bundle) => {
  const key = crypto.createHash('md5').update(MASTER_KEY.substring(0, 16)).digest();
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
  const hex = cipher.update(bundle, 'utf8', 'hex') + cipher.final('hex');
  return Buffer.from(hex).toString('base64');
};

const client = (bundle = 'conf-secret|pn-secret|pub|sub|red5.example.com') =>
  new Red5Client(MASTER_KEY, masterSecret(bundle));

beforeEach(() => {
  pubnubOptions.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe('Red5Client', () => {
  it('refuses credentials without a conference secret', () => {
    expect(() => client('|pn-secret|pub|sub|red5.example.com')).toThrow(/invalid credentials/);
  });

  it('does not give PubNub the master key', () => {
    client();

    expect(pubnubOptions).toHaveLength(1);
    expect(JSON.stringify(pubnubOptions)).not.toContain(MASTER_KEY);
  });

  it('adds extra claims to a token, but never over its own', async () => {
    const token = await client().getConferenceToken('Alex_1', 'team-sync', 'publisher', 60, {
      externalStreams: true,
      role: 'admin',
    });

    expect(jwt.verify(token, 'conf-secret')).toMatchObject({
      uid: 'Alex_1',
      roomId: 'team-sync',
      role: 'publisher',
      externalStreams: true,
    });
  });

  it('finds a user in the room by their exact id', async () => {
    const red5 = client();
    vi.spyOn(red5, 'getUserList').mockResolvedValue({ users: [{ uid: 'Alex_1' }] });

    expect(await red5.isInRoom('team-sync', 'Alex_1')).toBe(true);
    expect(await red5.isInRoom('team-sync', 'Alex')).toBe(false);
  });
});
