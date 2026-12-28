import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import red5Service from '../services/red5Service.js';
import configService from '../services/configService.js';
import { bearerToken } from '../middleware/conferenceTokenMiddleware.js';
import { verifyGoogleIdToken, isHostEmail } from '../services/googleAuth.js';
import { hostKeyFor, isHostKey } from '../services/hostKeys.js';
import { describeError } from '../utils/describeError.js';

const ROLES = ['admin', 'moderator', 'publisher', 'subscriber', 'guest'];
const HOST_ROLES = ['admin', 'moderator'];
const DEFAULT_MINUTES = 60;
export const MAX_TOKEN_MINUTES = 300;

/** A room or user id (trimmed): 1-128 characters, no control characters, not `.` or `..` */
export const isValidId = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 128 &&
  value !== '.' &&
  value !== '..' &&
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  !/[\u0000-\u001f\u007f]/.test(value);

const tokenMinutes = (value) => {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes) || minutes < 1) return DEFAULT_MINUTES;
  return Math.min(minutes, MAX_TOKEN_MINUTES);
};

/**
 * The role the token gets. The client only asks: hosting needs proof, and with Google sign-in on,
 * anyone not signed in is a guest.
 *
 * @param {string} requested the role asked for
 * @param {object} caller
 * @param {boolean} caller.mustBeGuest Google sign-in is on and the caller isn't signed in
 * @param {string|null} caller.hostRole the host role the caller has proved, if any
 */
export function grantedRole(requested, { mustBeGuest, hostRole }) {
  if (mustBeGuest) return 'guest';
  if (requested === 'guest' || requested === 'subscriber') return requested;
  if (hostRole) return requested === 'moderator' ? 'moderator' : hostRole;
  return 'publisher';
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Who is asking, from the bearer token and the host key:
 * - a conference token for the same room (a screen share, or a token renewal) keeps its role;
 * - a Google ID token, when Google sign-in is on, signs the caller in, and makes them a host when
 *   their verified email is in MEETINGS_HOST_EMAILS;
 * - a valid host key for the room makes them a host.
 *
 * `uid` is the user id their conference token proves, if they sent one. `externalStreams` is whether
 * they may list and add external streams, which belong to the whole deployment: only the people in
 * MEETINGS_HOST_EMAILS, since anyone can create a room and host it.
 */
async function identify(req, roomId, conferenceSecret) {
  const config = await configService.read();
  const googleEnabled = config.VITE_ENABLE_GOOGLE_AUTH === 'true';
  const bearer = bearerToken(req);

  let signedIn = false;
  let uid = null;
  let externalStreams = false;
  let hostRole = null;

  let conference = null;
  try {
    conference = bearer ? jwt.verify(bearer, conferenceSecret, { algorithms: ['HS256'] }) : null;
  } catch {
    // Not one of ours: maybe a Google ID token
  }

  if (conference?.roomId === roomId) {
    signedIn = conference.role !== 'guest';
    uid = conference.uid;
    externalStreams = conference.externalStreams === true;
    if (HOST_ROLES.includes(conference.role)) hostRole = conference.role;
  } else if (googleEnabled && bearer && bearer !== 'guest') {
    let claims;
    try {
      claims = await verifyGoogleIdToken(bearer, config.VITE_GOOGLE_CLIENT_ID);
    } catch (error) {
      console.error('Cannot verify Google sign-in:', error.message);
      throw new HttpError(503, 'Cannot verify Google sign-in');
    }
    if (!claims) throw new HttpError(401, 'Google sign-in is invalid or expired');
    signedIn = true;
    if (claims.email_verified === true && isHostEmail(claims.email)) {
      hostRole = 'admin';
      externalStreams = true;
    }
  }

  if (!hostRole && isHostKey(conferenceSecret, roomId, req.body?.hostKey)) hostRole = 'admin';

  return { mustBeGuest: googleEnabled && !signedIn, hostRole, uid, externalStreams };
}

/**
 * Whether someone in the room already has this id. User ids are public (the lobby lists them) and
 * chat, mute requests and transcription trust them, so a token for one would impersonate its owner.
 * When Red5 can't say (it may not know a new room yet), nobody is taken to be there.
 */
async function isInRoom(red5Client, roomId, userId) {
  try {
    return await red5Client.isInRoom(roomId, userId);
  } catch (error) {
    console.warn('Cannot check who is in the room:', describeError(error));
    return false;
  }
}

class TokenController {
  async generateToken(req, res) {
    const { role = 'publisher', expirationMinutes } = req.body ?? {};
    const trimmed = (value) => (typeof value === 'string' ? value.trim() : value);
    const userId = trimmed(req.body?.userId);
    const roomId = trimmed(req.body?.roomId);
    if (!isValidId(userId) || !isValidId(roomId)) {
      return res.status(400).json({ error: 'userId and roomId must be 1-128 characters' });
    }
    if (!ROLES.includes(role)) {
      return res.status(400).json({ error: `role must be one of: ${ROLES.join(', ')}` });
    }

    try {
      const red5Client = await red5Service.getClient();
      const { conferenceSecret } = red5Client.getCredentials();
      const caller = await identify(req, roomId, conferenceSecret);
      const granted = grantedRole(role, caller);

      // Their own id again (a renewal), or its screen share
      const ownId = caller.uid && [caller.uid, `${caller.uid}-screenshare`].includes(userId);
      if (!ownId && (await isInRoom(red5Client, roomId, userId))) {
        return res.status(409).json({ error: 'This user is already in the room' });
      }

      const minutes = tokenMinutes(expirationMinutes);

      const conferenceToken = await red5Client.getConferenceToken(
        userId,
        roomId,
        granted,
        minutes,
        caller.externalStreams && granted === 'admin' ? { externalStreams: true } : {},
      );

      // Never the token itself: whoever reads the logs could use it
      console.log(
        'Token issued:',
        JSON.stringify({ roomId, userId, role: granted, minutes, ip: req.ip }),
      );

      res.json({
        success: true,
        token: conferenceToken,
        role: granted,
      });
    } catch (error) {
      if (error instanceof HttpError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('Error generating token:', describeError(error));
      if (error.message === 'Master key or secret not configured') {
        return res.status(401).json({ error: 'Master key or secret not found' });
      }
      res.status(500).json({ error: 'Failed to generate token' });
    }
  }

  /** A new room with a random id, and its host key: the creator hosts it. */
  async createRoom(req, res) {
    try {
      const red5Client = await red5Service.getClient();
      const roomId = crypto.randomBytes(8).toString('base64url');
      res.json({
        roomId,
        hostKey: hostKeyFor(red5Client.getCredentials().conferenceSecret, roomId),
      });
    } catch (error) {
      console.error('Error creating a room:', describeError(error));
      res.status(500).json({ error: 'Failed to create a room' });
    }
  }

  /** The host key of any room, for admins (MEETINGS_CONFIG_ADMIN_TOKEN) and integrations. */
  async getHostKey(req, res) {
    const { roomId } = req.params;
    if (!isValidId(roomId)) {
      return res.status(400).json({ error: 'roomId must be 1-128 characters' });
    }
    try {
      const red5Client = await red5Service.getClient();
      res.json({
        roomId,
        hostKey: hostKeyFor(red5Client.getCredentials().conferenceSecret, roomId),
      });
    } catch (error) {
      console.error('Error making a host key:', describeError(error));
      res.status(500).json({ error: 'Failed to make a host key' });
    }
  }
}

export default new TokenController();
