import crypto from 'crypto';

/**
 * A room's host key: proof, on a host link (`?host=<key>`), that whoever has it may host the room.
 * Derived from the deployment's conference secret, so nothing is stored; rotating the secret
 * invalidates every host link.
 */
export const hostKeyFor = (conferenceSecret, roomId) =>
  crypto
    .createHmac('sha256', conferenceSecret)
    .update(`meetings-host:${roomId}`)
    .digest('base64url');

export const isHostKey = (conferenceSecret, roomId, key) => {
  if (typeof key !== 'string' || key === '') return false;
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(key), digest(hostKeyFor(conferenceSecret, roomId)));
};
