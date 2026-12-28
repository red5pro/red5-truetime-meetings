import express from 'express';
const router = express.Router();
import authMiddleware from '../middleware/authMiddleware.js';
import {
  PARTICIPANT_ROLES,
  requireConferenceToken,
} from '../middleware/conferenceTokenMiddleware.js';
import configController from '../controllers/configController.js';
import tokenController from '../controllers/tokenController.js';
import roomController from '../controllers/roomController.js';
import healthController from '../controllers/healthController.js';
import recordingUploadController from '../controllers/recordingUploadController.js';
import rateLimit from '../middleware/rateLimit.js';

// A conference token (from /generate-token) for the room in the path
const inRoom = (roomParam) => requireConferenceToken({ roomParam });
// The same, with the admin (host) role
const hostOf = (roomParam) => requireConferenceToken({ roomParam, roles: ['admin'] });

// Requests per client IP per minute: every route, then tighter on the public token and room routes
router.use(rateLimit(600));

// Config Routes
router.get('/config', configController.getConfig);
const configWrites = rateLimit(30);
router.post(
  '/config',
  configWrites,
  authMiddleware,
  configController.updateConfig.bind(configController),
);
router.put(
  '/config',
  configWrites,
  authMiddleware,
  configController.replaceConfig.bind(configController),
);

// Token Routes. Public: this is how a browser gets its conference token. The role is decided
// there: hosting needs a host key, a host's conference token or an allow-listed Google sign-in
router.post('/generate-token', rateLimit(60), tokenController.generateToken.bind(tokenController));
// Public: a new room with a random id and its host key ("New meeting")
router.post('/rooms', rateLimit(20), tokenController.createRoom.bind(tokenController));
// The host key of a named room, for admins and integrations
router.post(
  '/rooms/:roomId/host-key',
  rateLimit(60),
  authMiddleware,
  tokenController.getHostKey.bind(tokenController),
);

// Room Routes. The user list stays public: the lobby shows who is in the room before joining
router.get('/room/:roomId/users', roomController.getUsers.bind(roomController));
router.get(
  '/room/:roomId/user/:userId/isJoined',
  inRoom('roomId'),
  roomController.checkUserJoined.bind(roomController),
);

// External Stream Routes. Participants only, not guests or observers. The streams are the
// deployment's, not one room's
router.get(
  '/external-streams',
  requireConferenceToken({ roles: PARTICIPANT_ROLES }),
  roomController.getExternalStreams.bind(roomController),
);
router.post(
  '/room/:roomName/external-stream/:streamId',
  requireConferenceToken({ roomParam: 'roomName', roles: PARTICIPANT_ROLES }),
  roomController.addExternalStream.bind(roomController),
);
router.delete(
  '/room/:roomName/external-stream/:streamId',
  requireConferenceToken({ roomParam: 'roomName', roles: PARTICIPANT_ROLES }),
  roomController.removeExternalStream.bind(roomController),
);

// Recording Routes. Anyone in the room may announce a local recording; recording on the server
// is not for guests or observers (checked in the controller, from the serverRecording parameter)
router.post(
  '/room/:roomName/startRecording',
  inRoom('roomName'),
  roomController.startRecording.bind(roomController),
);
router.post(
  '/room/:roomName/stopRecording',
  inRoom('roomName'),
  roomController.stopRecording.bind(roomController),
);
// The browser's local recording, stored in S3 with the keys kept on this service
router.post(
  '/room/:roomName/local-recording',
  inRoom('roomName'),
  recordingUploadController.uploadLocalRecording.bind(recordingUploadController),
);

// User Moderation Routes
router.post(
  '/room/:roomName/user/:userId/block',
  hostOf('roomName'),
  roomController.blockUser.bind(roomController),
);
router.post(
  '/room/:roomName/user/:userId/unblock',
  hostOf('roomName'),
  roomController.unblockUser.bind(roomController),
);

// Transcription Routes. Reading takes being in the room, which a guest is only once approved
// (checked in the controller). Starting or stopping takes the user themselves or a host (checked in the
// controller)
router.get(
  '/room/:roomName/transcriptions',
  inRoom('roomName'),
  roomController.getTranscriptions.bind(roomController),
);
router.post(
  '/room/:roomName/user/:userId/start-transcription',
  inRoom('roomName'),
  roomController.startTranscription.bind(roomController),
);
router.post(
  '/room/:roomName/user/:userId/stop-transcription',
  inRoom('roomName'),
  roomController.stopTranscription.bind(roomController),
);

// Health/Utils Routes. Public: checked before joining
router.get(
  '/check-node-group-availability',
  rateLimit(60),
  healthController.checkNodeGroupAvailability.bind(healthController),
);
router.get('/health-check', healthController.check.bind(healthController));

export default router;
