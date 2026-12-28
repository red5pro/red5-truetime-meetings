import { Transform } from 'node:stream';
import { S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import configService from '../services/configService.js';
import { describeError } from '../utils/describeError.js';

// Largest local recording the service accepts, in MB
const DEFAULT_MAX_MB = 2048;

export const maxUploadBytes = () => {
  const mb = Number(process.env.MEETINGS_MAX_RECORDING_UPLOAD_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_MB) * 1024 * 1024;
};

const HOUR = 60 * 60 * 1000;
const DEFAULT_PER_USER = 5;
const DEFAULT_PER_ROOM = 20;

const positiveIntFromEnv = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

// When uploads started in the last hour, by room and by user in a room. Kept in memory, so each
// config-service instance counts its own, and the counts reset on restart.
const recentUploads = new Map();

const recentCount = (key, now) => {
  const times = (recentUploads.get(key) ?? []).filter((time) => now - time < HOUR);
  if (times.length > 0) recentUploads.set(key, times);
  else recentUploads.delete(key);
  return times.length;
};

/**
 * Takes an upload slot for this user and room, or returns false when either has used up its uploads
 * for the hour. A slot is taken when the upload starts, so parallel uploads count too.
 */
const takeUploadSlot = (roomName, uid) => {
  const now = Date.now();
  if (recentUploads.size > 10000) {
    for (const key of [...recentUploads.keys()]) recentCount(key, now);
  }
  const userKey = `user:${roomName}:${uid}`;
  const roomKey = `room:${roomName}`;
  if (
    recentCount(userKey, now) >=
      positiveIntFromEnv('MEETINGS_RECORDING_UPLOADS_PER_USER', DEFAULT_PER_USER) ||
    recentCount(roomKey, now) >=
      positiveIntFromEnv('MEETINGS_RECORDING_UPLOADS_PER_ROOM', DEFAULT_PER_ROOM)
  ) {
    return false;
  }
  for (const key of [userKey, roomKey])
    recentUploads.set(key, [...(recentUploads.get(key) ?? []), now]);
  return true;
};

/** Room and user names as they may appear in an S3 key */
const keyPart = (value) =>
  String(value ?? '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 100) || 'unknown';

class TooLargeError extends Error {}

/** Passes the body through and fails once it grows past `limit` bytes */
const sizeLimit = (limit) => {
  let received = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > limit) {
        callback(new TooLargeError(`Recording is larger than ${limit} bytes`));
      } else {
        callback(null, chunk);
      }
    },
  });
};

/**
 * Receives a local recording (a zip) from the browser and stores it in S3 with the credentials
 * kept here, so the AWS keys never reach the browser. The route requires a conference token for
 * the room (see apiRoutes.js).
 */
class RecordingUploadController {
  /** The S3 upload; a seam for tests */
  createUpload(config, params) {
    const client = new S3Client({
      region: config.VITE_AWS_BUCKET_LOCATION || 'us-east-1',
      credentials: {
        accessKeyId: config.VITE_AWS_ACCESS_KEY,
        secretAccessKey: config.VITE_AWS_SECRET_ACCESS_KEY,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    return new Upload({ client, params, leavePartsOnError: false });
  }

  /** Runs after requireConferenceToken({ roomParam: 'roomName' }), which sets req.conference */
  async uploadLocalRecording(req, res) {
    const { roomName } = req.params;
    const claims = req.conference;

    let config;
    try {
      config = await configService.read();
    } catch {
      return res.status(500).json({ error: 'Failed to read configuration' });
    }
    if (
      !config.VITE_AWS_ACCESS_KEY ||
      !config.VITE_AWS_SECRET_ACCESS_KEY ||
      !config.VITE_AWS_BUCKET_NAME
    ) {
      return res.status(503).json({ error: 'Recording uploads are not set up' });
    }

    const limit = maxUploadBytes();
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      return res.status(413).json({ error: 'Recording is too large' });
    }

    if (!takeUploadSlot(roomName, claims.uid)) {
      return res
        .status(429)
        .json({ error: 'Too many recordings uploaded in the last hour; try again later' });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const key = `recordings/live/streams/localrecording_${keyPart(roomName)}_${timestamp}_${keyPart(claims.uid)}.zip`;

    const body = req.pipe(sizeLimit(limit));
    // pipe() doesn't pass on a dropped connection, and the upload would wait for the rest forever
    req.on('error', (error) => body.destroy(error));
    try {
      await this.createUpload(config, {
        Bucket: config.VITE_AWS_BUCKET_NAME,
        Key: key,
        Body: body,
        ContentType: 'application/zip',
      }).done();
    } catch (error) {
      if (error instanceof TooLargeError || body.errored instanceof TooLargeError) {
        return res.status(413).json({ error: 'Recording is too large' });
      }
      console.error('Failed to upload local recording:', describeError(error));
      return res.status(502).json({ error: 'Failed to upload the recording' });
    }

    console.log(`Local recording uploaded: ${key}`);
    res.json({ success: true, key });
  }
}

export default new RecordingUploadController();
