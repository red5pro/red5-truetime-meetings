import red5Service from '../services/red5Service.js';
import { PARTICIPANT_ROLES } from '../middleware/conferenceTokenMiddleware.js';

// The recording parameters the app sends; nothing else is passed on to the Conference API
const RECORDING_PARAMS = [
  'recordParticipantStreams',
  'recordingType',
  'serverRecording',
  'localRecording',
];

const recordingParams = (query = {}) => {
  const params = Object.fromEntries(
    RECORDING_PARAMS.filter((key) => typeof query[key] === 'string').map((key) => [
      key,
      query[key],
    ]),
  );
  return Object.keys(params).length > 0 ? params : null;
};

// What the lobby shows of the people in a room. The list is public, so nothing else Red5 returns about
// them goes out, their role included: it would tell anyone who the host is
const publicUser = ({ uid, metaData, joinTime, audioEnabled, videoEnabled }) => ({
  uid,
  metaData,
  joinTime,
  audioEnabled,
  videoEnabled,
});

const isHost = (req) => req.conference?.role === 'admin';
const isParticipant = (req) => PARTICIPANT_ROLES.includes(req.conference?.role);

// Recording without serverRecording=false records on the server
const wantsServerRecording = (req) => req.query?.serverRecording !== 'false';

// The error is neither logged nor returned: its cause holds the request, with the admin token
const failed = (res, action) => {
  console.error(`Error ${action}`);
  res.status(500).json({ error: `Failed ${action}` });
};

class RoomController {
  async getUsers(req, res) {
    try {
      const { roomId } = req.params;
      if (!roomId) {
        return res.status(400).json({ error: 'roomId is required' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.getUserList(roomId);

      res.json({
        success: true,
        users: (result.users ?? []).map(publicUser),
        userCount: result.userCount ?? 0,
      });
    } catch (error) {
      // Original code returns success: false and empty users on error
      if (error.message === 'Master key or secret not configured') {
        return res.status(500).json({ error: 'Master key or secret not configured' });
      }
      res.json({
        success: false,
        userCount: 0,
        users: [],
      });
    }
  }

  async checkUserJoined(req, res) {
    try {
      const { roomId, userId } = req.params;
      if (!roomId || !userId) {
        return res.status(400).json({ error: 'roomId and userId are required' });
      }

      const red5Client = await red5Service.getClient();
      const status = await red5Client.isUserJoined(roomId, userId);

      res.json(status);
    } catch {
      failed(res, 'checking join status');
    }
  }

  async getExternalStreams(req, res) {
    try {
      const red5Client = await red5Service.getClient();
      const result = await red5Client.getExternalStreams();
      res.json(result);
    } catch {
      failed(res, 'getting external streams');
    }
  }

  async addExternalStream(req, res) {
    try {
      const { roomName, streamId } = req.params;
      if (!roomName || !streamId) {
        return res.status(400).json({ error: 'roomName and streamId are required' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.addExternalStream(roomName, streamId);
      res.json(result);
    } catch {
      failed(res, 'adding external stream');
    }
  }

  async removeExternalStream(req, res) {
    try {
      const { roomName, streamId } = req.params;
      if (!roomName || !streamId) {
        return res.status(400).json({ error: 'roomName and streamId are required' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.removeExternalStream(roomName, streamId);
      res.json(result);
    } catch {
      failed(res, 'removing external stream');
    }
  }

  async startRecording(req, res) {
    try {
      const { roomName } = req.params;
      if (!roomName) {
        return res.status(400).json({ error: 'roomName is required' });
      }

      if (wantsServerRecording(req) && !isParticipant(req)) {
        return res.status(403).json({ error: 'Guests and observers cannot record on the server' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.startRecording(roomName, null, recordingParams(req.query));
      res.json(result);
    } catch {
      failed(res, 'starting recording');
    }
  }

  async stopRecording(req, res) {
    try {
      const { roomName } = req.params;
      if (!roomName) {
        return res.status(400).json({ error: 'roomName is required' });
      }

      if (wantsServerRecording(req) && !isParticipant(req)) {
        return res.status(403).json({ error: 'Guests and observers cannot record on the server' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.stopRecording(roomName, null, recordingParams(req.query));
      res.json(result);
    } catch {
      failed(res, 'stopping recording');
    }
  }

  async blockUser(req, res) {
    try {
      const { roomName, userId } = req.params;
      if (!roomName || !userId) {
        return res.status(400).json({ error: 'roomName and userId are required' });
      }

      const blockDuration = req.query.blockDuration ? parseInt(req.query.blockDuration) : 1;
      const red5Client = await red5Service.getClient();
      const result = await red5Client.blockUser(roomName, userId, blockDuration);
      res.json(result);
    } catch {
      failed(res, 'blocking user');
    }
  }

  async unblockUser(req, res) {
    try {
      const { roomName, userId } = req.params;
      if (!roomName || !userId) {
        return res.status(400).json({ error: 'roomName and userId are required' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.unblockUser(roomName, userId);
      res.json(result);
    } catch {
      failed(res, 'unblocking user');
    }
  }

  async getTranscriptions(req, res) {
    try {
      const { roomName } = req.params;
      if (!roomName) {
        return res.status(400).json({ error: 'roomName is required' });
      }

      const { startTime, endTime } = req.query;
      const red5Client = await red5Service.getClient();
      // Anyone can get a token for a room, and a guest has one before being let in
      if (!(await red5Client.isInRoom(roomName, req.conference?.uid))) {
        return res.status(403).json({ error: 'Join the room to read its transcripts' });
      }
      const result = await red5Client.getTranscriptions(roomName, startTime, endTime);
      res.json(result);
    } catch {
      failed(res, 'fetching transcriptions');
    }
  }

  async startTranscription(req, res) {
    try {
      const { roomName, userId } = req.params;
      if (!roomName || !userId) {
        return res.status(400).json({ error: 'roomName and userId are required' });
      }
      if (userId !== req.conference?.uid && !isHost(req)) {
        return res.status(403).json({ error: 'Only the user or a host can do this' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.startTranscription(roomName, userId);
      res.json(result);
    } catch {
      failed(res, 'starting transcription');
    }
  }

  async stopTranscription(req, res) {
    try {
      const { roomName, userId } = req.params;
      if (!roomName || !userId) {
        return res.status(400).json({ error: 'roomName and userId are required' });
      }
      if (userId !== req.conference?.uid && !isHost(req)) {
        return res.status(403).json({ error: 'Only the user or a host can do this' });
      }

      const red5Client = await red5Service.getClient();
      const result = await red5Client.stopTranscription(roomName, userId);
      res.json(result);
    } catch {
      failed(res, 'stopping transcription');
    }
  }
}

export default new RoomController();
