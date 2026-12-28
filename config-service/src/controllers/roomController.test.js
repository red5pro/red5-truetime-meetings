import express from 'express';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import red5Service from '../services/red5Service.js';
import apiRoutes from '../routes/apiRoutes.js';
import controller from './roomController.js';

const SECRET = 'conference-secret';
const ROOM = 'team-sync';
const ME = 'Alex_abc123';

let red5;

beforeEach(() => {
  red5 = {
    getCredentials: () => ({ conferenceSecret: SECRET }),
    startRecording: vi.fn(async () => ({ ok: true })),
    stopRecording: vi.fn(async () => ({ ok: true })),
    startTranscription: vi.fn(async () => ({ ok: true })),
    stopTranscription: vi.fn(async () => ({ ok: true })),
    getExternalStreams: vi.fn(async () => ({ streams: [] })),
    addExternalStream: vi.fn(async () => ({ ok: true })),
    removeExternalStream: vi.fn(async () => ({ ok: true })),
  };
  vi.spyOn(red5Service, 'getClient').mockResolvedValue(red5);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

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

/** A request as it arrives after requireConferenceToken for the room */
const request = ({ role = 'publisher', uid = ME, params = {}, query = {}, body = {} } = {}) => ({
  params: { roomName: ROOM, ...params },
  query,
  body,
  conference: { roomId: ROOM, uid, role },
});

const call = async (method, req) => {
  const res = respond();
  await controller[method](req, res);
  return res;
};

describe.each([
  ['startRecording', 'startRecording'],
  ['stopRecording', 'stopRecording'],
])('%s', (method, red5Method) => {
  it('lets a host record on the server', async () => {
    const res = await call(method, request({ role: 'admin', query: { serverRecording: 'true' } }));

    expect(res.statusCode).toBe(200);
    expect(red5[red5Method]).toHaveBeenCalledOnce();
  });

  it('refuses server recording to a participant', async () => {
    const res = await call(method, request({ query: { serverRecording: 'true' } }));

    expect(res.statusCode).toBe(403);
    expect(red5[red5Method]).not.toHaveBeenCalled();
  });

  it('treats a request without serverRecording as server recording', async () => {
    const res = await call(method, request());

    expect(res.statusCode).toBe(403);
    expect(red5[red5Method]).not.toHaveBeenCalled();
  });

  it.each(['moderator', 'guest', 'subscriber'])(
    'refuses server recording to a %s',
    async (role) => {
      const res = await call(method, request({ role, query: { serverRecording: 'true' } }));

      expect(res.statusCode).toBe(403);
    },
  );

  it('lets a participant announce an on-device recording', async () => {
    const res = await call(
      method,
      request({ query: { serverRecording: 'false', localRecording: 'true' } }),
    );

    expect(res.statusCode).toBe(200);
    expect(red5[red5Method]).toHaveBeenCalledWith(ROOM, null, {
      serverRecording: 'false',
      localRecording: 'true',
    });
  });

  it('passes on only the known recording parameters, and never the body', async () => {
    await call(
      method,
      request({
        role: 'admin',
        query: {
          recordParticipantStreams: 'true',
          recordingType: 'mp4',
          serverRecording: 'true',
          localRecording: 'false',
          bucket: 'attacker-bucket',
          callbackUrl: 'https://evil.example',
        },
        body: { outputPath: '/etc' },
      }),
    );

    expect(red5[red5Method]).toHaveBeenCalledWith(ROOM, null, {
      recordParticipantStreams: 'true',
      recordingType: 'mp4',
      serverRecording: 'true',
      localRecording: 'false',
    });
  });

  it('drops parameters given more than once', async () => {
    await call(
      method,
      request({ role: 'admin', query: { serverRecording: 'true', recordingType: ['mp4', 'x'] } }),
    );

    expect(red5[red5Method]).toHaveBeenCalledWith(ROOM, null, { serverRecording: 'true' });
  });

  it('answers a Conference API failure without its details', async () => {
    red5[red5Method].mockRejectedValue(new Error('Conference API error: node 10.0.4.12 is down'));

    const res = await call(method, request({ role: 'admin' }));

    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('10.0.4.12');
  });
});

describe.each(['startTranscription', 'stopTranscription'])('%s', (method) => {
  it('lets a user start or stop their own captions', async () => {
    const res = await call(method, request({ params: { userId: ME } }));

    expect(res.statusCode).toBe(200);
    expect(red5[method]).toHaveBeenCalledWith(ROOM, ME);
  });

  it("refuses a participant someone else's captions", async () => {
    const res = await call(method, request({ params: { userId: 'Sam_def456' } }));

    expect(res.statusCode).toBe(403);
    expect(red5[method]).not.toHaveBeenCalled();
  });

  it("lets a host start or stop anyone's captions", async () => {
    const res = await call(method, request({ role: 'admin', params: { userId: 'Sam_def456' } }));

    expect(res.statusCode).toBe(200);
    expect(red5[method]).toHaveBeenCalledWith(ROOM, 'Sam_def456');
  });
});

describe('getUsers', () => {
  it('shows the lobby who is in the room, but not their roles', async () => {
    red5.getUserList = vi.fn(async () => ({
      userCount: 1,
      users: [{ uid: ME, metaData: '{"name":"Alex"}', role: 'admin', token: 'secret' }],
    }));

    const res = await call('getUsers', request({ params: { roomId: ROOM } }));

    expect(JSON.parse(JSON.stringify(res.body))).toEqual({
      success: true,
      userCount: 1,
      users: [{ uid: ME, metaData: '{"name":"Alex"}' }],
    });
  });
});

describe('getTranscriptions', () => {
  beforeEach(() => {
    red5.getTranscriptions = vi.fn(async () => ({ totalTranscriptionCount: 0 }));
  });

  it('is for someone who is in the room', async () => {
    red5.isInRoom = vi.fn(async () => true);
    const res = await call('getTranscriptions', request());

    expect(red5.isInRoom).toHaveBeenCalledWith(ROOM, ME);
    expect(res.statusCode).toBe(200);
  });

  it('refuses someone who only has a token', async () => {
    red5.isInRoom = vi.fn(async () => false);
    const res = await call('getTranscriptions', request({ role: 'guest' }));

    expect(res.statusCode).toBe(403);
    expect(red5.getTranscriptions).not.toHaveBeenCalled();
  });

  it("refuses everyone when Red5 can't list the room", async () => {
    red5.isInRoom = vi.fn(async () => {
      throw new Error('HTTP 502');
    });
    const res = await call('getTranscriptions', request());

    expect(res.statusCode).toBe(500);
    expect(red5.getTranscriptions).not.toHaveBeenCalled();
  });
});

it('logs a failed call without the error, which holds the admin token', async () => {
  const cause = { config: { headers: { Authorization: 'Bearer admin-token' } } };
  red5.blockUser = vi.fn(async () => {
    throw new Error('Conference API error', { cause });
  });
  await call('blockUser', request({ role: 'admin', params: { userId: 'Sam_def456' } }));

  expect(console.error.mock.calls).toEqual([['Error blocking user']]);
});

// The same rules through the routes, with real tokens: external streams are checked by the
// middleware, so they are only covered here
describe('routes', () => {
  let server;
  let base;

  beforeAll(() => {
    const app = express();
    app.use(express.json());
    app.use('/api', apiRoutes);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(() => server.close());

  const tokenFor = (role, roomId = ROOM, claims = {}) =>
    jwt.sign({ roomId, uid: ME, role, ...claims }, SECRET, { algorithm: 'HS256' });

  const send = (method, path, role, roomId, claims) =>
    fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokenFor(role, roomId, claims)}` },
    });

  const STREAM_ROUTES = [
    ['GET', '/api/external-streams'],
    ['POST', `/api/room/${ROOM}/external-stream/cam-1`],
    ['DELETE', `/api/room/${ROOM}/external-stream/cam-1`],
  ];

  it.each(STREAM_ROUTES)('%s %s is for hosts', async (method, path) => {
    const host = await send(method, path, 'admin', ROOM, { externalStreams: true });
    const participant = await send(method, path, 'publisher');

    expect(host.status).toBe(200);
    expect(participant.status).toBe(403);
  });

  it('lets a host without the claim remove an external stream, but not list or add one', async () => {
    const statuses = [];
    for (const [method, path] of STREAM_ROUTES) {
      statuses.push((await send(method, path, 'admin')).status);
    }

    expect(statuses).toEqual([403, 403, 200]);
  });

  it("refuses a host of another room this room's external streams", async () => {
    const res = await send('POST', `/api/room/${ROOM}/external-stream/cam-1`, 'admin', 'other', {
      externalStreams: true,
    });

    expect(res.status).toBe(403);
    expect(red5.addExternalStream).not.toHaveBeenCalled();
  });

  it('applies the recording rules through the route', async () => {
    const path = `/api/room/${ROOM}/startRecording`;

    expect((await send('POST', `${path}?serverRecording=true`, 'publisher')).status).toBe(403);
    expect((await send('POST', `${path}?serverRecording=false`, 'publisher')).status).toBe(200);
    expect((await send('POST', `${path}?serverRecording=true`, 'admin')).status).toBe(200);
  });

  it('applies the caption rules through the route', async () => {
    const path = (user) => `/api/room/${ROOM}/user/${user}/start-transcription`;

    expect((await send('POST', path(ME), 'publisher')).status).toBe(200);
    expect((await send('POST', path('Sam_def456'), 'publisher')).status).toBe(403);
  });
});
