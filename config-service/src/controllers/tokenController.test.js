import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import red5Service from '../services/red5Service.js';
import configService from '../services/configService.js';
import { verifyGoogleIdToken } from '../services/googleAuth.js';
import { hostKeyFor } from '../services/hostKeys.js';
import controller, { grantedRole, isValidId, MAX_TOKEN_MINUTES } from './tokenController.js';

// Google's certificates aren't fetched in tests; each test says what a Google ID token verifies to
vi.mock('../services/googleAuth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  verifyGoogleIdToken: vi.fn(),
}));

const SECRET = 'conference-secret';
const ROOM = 'team-sync';

const conferenceToken = ({ roomId = ROOM, role = 'admin', secret = SECRET } = {}) =>
  jwt.sign({ roomId, uid: 'Alex_abc123', role }, secret, { algorithm: 'HS256' });

const respond = () => {
  const res = { statusCode: 200, body: undefined };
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

let getConferenceToken;
let isInRoom;
let config;

beforeEach(() => {
  getConferenceToken = vi.fn(async () => 'signed-token');
  isInRoom = vi.fn(async () => false);
  vi.spyOn(red5Service, 'getClient').mockResolvedValue({
    getCredentials: () => ({ conferenceSecret: SECRET }),
    getConferenceToken,
    isInRoom,
  });
  config = { VITE_ENABLE_GOOGLE_AUTH: 'false', VITE_GOOGLE_CLIENT_ID: 'client-id' };
  vi.spyOn(configService, 'read').mockImplementation(async () => config);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(verifyGoogleIdToken).mockReset();
  delete process.env.MEETINGS_HOST_EMAILS;
});

/** Calls generateToken; returns the response and the role and minutes the token was signed with */
const generate = async (body, bearer) => {
  const res = respond();
  const req = {
    body: { userId: 'Alex_abc123', roomId: ROOM, ...body },
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
  };
  await controller.generateToken(req, res);
  const [, , role, minutes] = getConferenceToken.mock.calls[0] ?? [];
  return { res, role, minutes };
};

describe('grantedRole', () => {
  const nobody = { mustBeGuest: false, hostRole: null };

  it('makes everyone a guest who must sign in first', () => {
    for (const requested of ['admin', 'moderator', 'publisher', 'subscriber', 'guest']) {
      expect(grantedRole(requested, { mustBeGuest: true, hostRole: 'admin' })).toBe('guest');
    }
  });

  it('grants the lower roles as asked', () => {
    expect(grantedRole('guest', nobody)).toBe('guest');
    expect(grantedRole('subscriber', nobody)).toBe('subscriber');
    expect(grantedRole('subscriber', { mustBeGuest: false, hostRole: 'admin' })).toBe('subscriber');
  });

  it('makes a caller without proof a publisher, whatever they ask for', () => {
    expect(grantedRole('admin', nobody)).toBe('publisher');
    expect(grantedRole('moderator', nobody)).toBe('publisher');
    expect(grantedRole('publisher', nobody)).toBe('publisher');
  });

  it('gives a proven host their host role, or moderator when they ask for it', () => {
    const host = { mustBeGuest: false, hostRole: 'admin' };
    expect(grantedRole('admin', host)).toBe('admin');
    expect(grantedRole('publisher', host)).toBe('admin');
    expect(grantedRole('moderator', host)).toBe('moderator');
  });

  it('never raises a moderator to admin', () => {
    expect(grantedRole('admin', { mustBeGuest: false, hostRole: 'moderator' })).toBe('moderator');
  });
});

describe('isValidId', () => {
  it.each(['team-sync', 'Alex_abc123', 'Room with spaces', 'x'.repeat(128)])('accepts %j', (id) => {
    expect(isValidId(id)).toBe(true);
  });

  it.each(['', '.', '..', 'x'.repeat(129), 'line\nbreak', 'tab\tbed', 42, undefined, null, {}])(
    'rejects %j',
    (id) => {
      expect(isValidId(id)).toBe(false);
    },
  );
});

describe('generateToken', () => {
  describe('without Google sign-in', () => {
    it('makes a request for admin without proof a publisher', async () => {
      const { res, role } = await generate({ role: 'admin' });

      expect(role).toBe('publisher');
      expect(res.body).toEqual({ success: true, token: 'signed-token', role: 'publisher' });
    });

    it('makes the holder of the room host key an admin', async () => {
      const { role } = await generate({ role: 'publisher', hostKey: hostKeyFor(SECRET, ROOM) });

      expect(role).toBe('admin');
    });

    it('ignores a host key for another room', async () => {
      const { role } = await generate({
        role: 'admin',
        hostKey: hostKeyFor(SECRET, 'other-room'),
      });

      expect(role).toBe('publisher');
    });

    it('keeps the role of a conference token for the same room (screen share)', async () => {
      const { role } = await generate({ role: 'admin' }, conferenceToken({ role: 'admin' }));

      expect(role).toBe('admin');
    });

    it('ignores a conference token for another room, or signed with another secret', async () => {
      const otherRoom = await generate(
        { role: 'admin' },
        conferenceToken({ roomId: 'other-room' }),
      );
      getConferenceToken.mockClear();
      const forged = await generate({ role: 'admin' }, conferenceToken({ secret: 'guessed' }));

      expect(otherRoom.role).toBe('publisher');
      expect(forged.role).toBe('publisher');
    });

    it('does not consult Google', async () => {
      await generate({ role: 'admin' }, 'google-id-token');

      expect(verifyGoogleIdToken).not.toHaveBeenCalled();
    });
  });

  describe('with Google sign-in', () => {
    beforeEach(() => {
      config.VITE_ENABLE_GOOGLE_AUTH = 'true';
      process.env.MEETINGS_HOST_EMAILS = 'host@example.com,@red5.net';
    });

    it('makes a caller who is not signed in a guest, even with a host key', async () => {
      const plain = await generate({ role: 'publisher' });
      getConferenceToken.mockClear();
      const guestSession = await generate({ role: 'subscriber' }, 'guest');
      getConferenceToken.mockClear();
      const withKey = await generate({ role: 'admin', hostKey: hostKeyFor(SECRET, ROOM) });

      expect(plain.role).toBe('guest');
      expect(guestSession.role).toBe('guest');
      expect(withKey.role).toBe('guest');
    });

    it('checks the Google ID token against the configured client id', async () => {
      vi.mocked(verifyGoogleIdToken).mockResolvedValue({ email: 'sam@example.com' });

      const { role } = await generate({ role: 'publisher' }, 'google-id-token');

      expect(verifyGoogleIdToken).toHaveBeenCalledWith('google-id-token', 'client-id');
      expect(role).toBe('publisher');
    });

    it('makes a verified, allow-listed email an admin', async () => {
      vi.mocked(verifyGoogleIdToken).mockResolvedValue({
        email: 'kim@red5.net',
        email_verified: true,
      });

      const { role } = await generate({ role: 'publisher' }, 'google-id-token');

      expect(role).toBe('admin');
    });

    it('does not trust an allow-listed email Google has not verified', async () => {
      vi.mocked(verifyGoogleIdToken).mockResolvedValue({
        email: 'host@example.com',
        email_verified: false,
      });

      const { role } = await generate({ role: 'admin' }, 'google-id-token');

      expect(role).toBe('publisher');
    });

    it('accepts a host key from a signed-in user', async () => {
      vi.mocked(verifyGoogleIdToken).mockResolvedValue({ email: 'sam@example.com' });

      const { role } = await generate(
        { role: 'publisher', hostKey: hostKeyFor(SECRET, ROOM) },
        'google-id-token',
      );

      expect(role).toBe('admin');
    });

    it('answers 401 for an invalid or expired Google ID token', async () => {
      vi.mocked(verifyGoogleIdToken).mockResolvedValue(null);

      const { res } = await generate({ role: 'publisher' }, 'expired-token');

      expect(res.statusCode).toBe(401);
      expect(getConferenceToken).not.toHaveBeenCalled();
    });

    it("answers 503 when Google's certificates can't be fetched", async () => {
      vi.mocked(verifyGoogleIdToken).mockRejectedValue(new Error('HTTP 500'));

      const { res } = await generate({ role: 'publisher' }, 'google-id-token');

      expect(res.statusCode).toBe(503);
      expect(getConferenceToken).not.toHaveBeenCalled();
    });

    it('lets a screen share keep its conference token role without Google', async () => {
      const { role } = await generate({ role: 'admin' }, conferenceToken({ role: 'admin' }));

      expect(role).toBe('admin');
      expect(verifyGoogleIdToken).not.toHaveBeenCalled();
    });

    it('keeps a guest conference token a guest', async () => {
      const { role } = await generate({ role: 'publisher' }, conferenceToken({ role: 'guest' }));

      expect(role).toBe('guest');
    });
  });

  describe('a user id already in the room', () => {
    beforeEach(() => {
      isInRoom.mockImplementation(async (room, uid) => room === ROOM && uid === 'Alex_abc123');
    });

    it('is refused to anyone else, a host included', async () => {
      const stranger = await generate({ role: 'publisher' });
      const host = await generate({ hostKey: hostKeyFor(SECRET, ROOM) });

      expect(stranger.res.statusCode).toBe(409);
      expect(host.res.statusCode).toBe(409);
      expect(getConferenceToken).not.toHaveBeenCalled();
    });

    it('is refused to another participant of the room', async () => {
      const other = jwt.sign({ roomId: ROOM, uid: 'Sam_def456', role: 'publisher' }, SECRET);
      const { res } = await generate({}, other);

      expect(res.statusCode).toBe(409);
    });

    it('is granted to its owner, who renews their token', async () => {
      const { res } = await generate({}, conferenceToken({ role: 'publisher' }));

      expect(res.statusCode).toBe(200);
    });

    it("is granted for the owner's own screen share only", async () => {
      isInRoom.mockResolvedValue(true);
      const userId = 'Alex_abc123-screenshare';
      const owner = await generate({ userId }, conferenceToken({ role: 'publisher' }));
      const stranger = await generate({ userId });

      expect(owner.res.statusCode).toBe(200);
      expect(stranger.res.statusCode).toBe(409);
    });

    it("lets people join when Red5 can't list the room", async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      isInRoom.mockRejectedValue(new Error('HTTP 404'));
      const { res } = await generate({});

      expect(res.statusCode).toBe(200);
    });
  });

  describe('the external streams claim', () => {
    const claims = () => getConferenceToken.mock.calls.at(-1)[4];

    it('goes to a host in MEETINGS_HOST_EMAILS, and stays when they renew', async () => {
      config.VITE_ENABLE_GOOGLE_AUTH = 'true';
      process.env.MEETINGS_HOST_EMAILS = '@red5.net';
      vi.mocked(verifyGoogleIdToken).mockResolvedValue({
        email: 'kim@red5.net',
        email_verified: true,
      });
      await generate({}, 'google-id-token');
      expect(claims()).toEqual({ externalStreams: true });

      const own = { roomId: ROOM, uid: 'Alex_abc123', role: 'admin', externalStreams: true };
      await generate({}, jwt.sign(own, SECRET));
      expect(claims()).toEqual({ externalStreams: true });
    });

    it('does not go to a host with only a host key', async () => {
      const { role } = await generate({ hostKey: hostKeyFor(SECRET, ROOM) });

      expect(role).toBe('admin');
      expect(claims()).toEqual({});
    });

    it('does not go with a lower role', async () => {
      const own = { roomId: ROOM, uid: 'Alex_abc123', role: 'admin', externalStreams: true };
      await generate({ role: 'subscriber' }, jwt.sign(own, SECRET));

      expect(claims()).toEqual({});
    });
  });

  it('logs who got which token, but not the token', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await generate({ role: 'admin' });
    const line = log.mock.calls.flat().join(' ');

    expect(line).toContain('"roomId":"team-sync","userId":"Alex_abc123","role":"publisher"');
    expect(line).not.toContain('signed-token');
  });

  describe('input', () => {
    it('trims ids before signing', async () => {
      await generate({ userId: '  Alex_abc123 ', roomId: ` ${ROOM} ` });

      expect(getConferenceToken).toHaveBeenCalledWith('Alex_abc123', ROOM, 'publisher', 60, {});
    });

    it.each([
      [{ roomId: '..' }],
      [{ roomId: '' }],
      [{ userId: undefined }],
      [{ userId: 'x'.repeat(129) }],
      [{ role: 'owner' }],
    ])('answers 400 for %j', async (body) => {
      const { res } = await generate(body);

      expect(res.statusCode).toBe(400);
      expect(getConferenceToken).not.toHaveBeenCalled();
    });

    it.each([
      [undefined, 60],
      ['abc', 60],
      [0, 60],
      [-5, 60],
      [120, 120],
      [100000, MAX_TOKEN_MINUTES],
    ])('signs a token for %j minutes as %i', async (expirationMinutes, expected) => {
      const { minutes } = await generate({ expirationMinutes });

      expect(minutes).toBe(expected);
    });
  });
});

describe('createRoom', () => {
  it('returns a random room with its host key', async () => {
    const first = respond();
    const second = respond();
    await controller.createRoom({}, first);
    await controller.createRoom({}, second);

    expect(first.body.roomId).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(first.body.roomId).not.toBe(second.body.roomId);
    expect(first.body.hostKey).toBe(hostKeyFor(SECRET, first.body.roomId));
  });
});

describe('getHostKey', () => {
  it('returns the host key of the named room', async () => {
    const res = respond();
    await controller.getHostKey({ params: { roomId: ROOM } }, res);

    expect(res.body).toEqual({ roomId: ROOM, hostKey: hostKeyFor(SECRET, ROOM) });
  });

  it('answers 400 for an invalid room id', async () => {
    const res = respond();
    await controller.getHostKey({ params: { roomId: '..' } }, res);

    expect(res.statusCode).toBe(400);
  });
});
