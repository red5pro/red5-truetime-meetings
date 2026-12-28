# Config Service

A lightweight Express.js service that holds TrueTime Meetings' runtime settings and acts as its backend: it issues
conference tokens and calls Red5's conference API (recording, captions, external streams, moderation) with
credentials the browser never sees.

How the app uses it is described in [Configuration](../docs/configuration.md) and [Deployment](../docs/deployment.md).

## Features

- **GET /api/config** - Retrieve current configuration (public)
- **POST /api/config** - Update configuration (partial updates supported, requires authentication)
- **PUT /api/config** - Replace entire configuration (requires authentication)
- **POST /api/generate-token** - Conference token for a user and room; the service decides the role (see
  [Roles and hosts](#roles-and-hosts))
- **POST /api/rooms** - A new room with a random id and its host key (public; the app's "New meeting")
- **POST /api/rooms/{room}/host-key** - The host key of any room (requires the admin token)
- **/api/room/...** and **/api/external-streams** - Recording, transcription, external streams, room users and
  blocking, forwarded to Red5's conference API (see [src/routes/apiRoutes.js](src/routes/apiRoutes.js))
- **POST /api/room/{room}/local-recording** - Stores a browser's local recording (a zip, sent as the request
  body) in S3 with the `VITE_AWS_*` keys kept here. Needs `Authorization: Bearer <conference token>` for that room.
  Returns `{ "success": true, "key": "..." }`; 401 without a valid token, 413 over the size limit, 429 over the hourly
  upload limits, 503 when S3 isn't
  set up
- **GET /health** - Health check endpoint (public)
- **Authentication** - Bearer token authentication for config writes (`MEETINGS_CONFIG_ADMIN_TOKEN`, or a Stream
  Manager administrator's login token when `R5AS_AUTH_SECRET` is set), and a conference token for room calls (below)
- **Validation** - Input validation for configuration values

## Conference tokens on room calls

Room calls need `Authorization: Bearer <conference token>`, the token `POST /api/generate-token` returns. The service
checks its signature with the deployment's conference secret, so it needs `CONFERENCE_MASTER_KEY` and
`CONFERENCE_MASTER_SECRET` (without them these calls answer 503).

| Endpoint                                                                                                                                                                         | Token needed                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GET /api/room/{room}/user/{user}/isJoined`, `POST .../local-recording`                                                                                                          | For that room                                                                                                          |
| `GET .../transcriptions`                                                                                                                                                         | For that room, and its user must be in the room now                                                                    |
| `POST .../startRecording`, `.../stopRecording`                                                                                                                                   | For that room; with role `publisher`, `moderator` or `admin` unless `serverRecording=false` (on-device recording only) |
| `POST .../user/{user}/start-transcription`, `.../stop-transcription`                                                                                                             | For that room, as that user or with role `admin`                                                                       |
| `POST .../user/{user}/block`, `.../unblock`                                                                                                                                      | For that room, with role `admin`                                                                                       |
| `GET /api/external-streams` (any room), `POST` / `DELETE /api/room/{room}/external-stream/{stream}`                                                                              | With role `publisher`, `moderator` or `admin`                                                                          |
| `GET /api/config`, `POST /api/generate-token`, `POST /api/rooms`, `GET /api/room/{room}/users`, `GET /api/check-node-group-availability`, `GET /health`, `GET /api/health-check` | None                                                                                                                   |

Without a token the answer is 401, with a token for another room or the wrong role 403. Recording calls pass on only
`recordParticipantStreams`, `recordingType`, `serverRecording` and `localRecording`; failed Conference API calls answer
500 with a generic message (the log says only which action failed). The public calls are the ones a
browser makes before it has a token: loading the settings, getting the token, and the lobby's list of who is in the
room.

## Roles and hosts

`POST /api/generate-token` takes `userId`, `roomId` (1-128 characters each), `role`, `expirationMinutes` (capped at 300) and optionally `hostKey`, and returns `{ "token": "...", "role": "..." }`. The `role` asked for is a request; the
service decides.

Without Google sign-in (`VITE_ENABLE_GOOGLE_AUTH` not `true`) everyone gets `publisher`, whatever they ask for and even
with a host key. Nobody hosts, so nobody can block people.

With Google sign-in on:

1. A caller without a valid Google ID token in
   `Authorization: Bearer ...` gets `guest`. The service checks the token's signature against Google's certificates
   and its audience against `VITE_GOOGLE_CLIENT_ID`; an invalid or expired one answers 401.
2. `guest` and `subscriber` are granted as asked.
3. `admin` (or `moderator`, if asked for) needs proof, one of:
   - a **host key** for the room, from a host link (`?host=<key>`). Host keys are an HMAC of the room id with the
     conference secret: `POST /api/rooms` returns one for a new random room, and
     `POST /api/rooms/{room}/host-key` (admin token) returns one for any room. Rotating the conference secret
     invalidates them all;
   - a Google sign-in with a verified email listed in `MEETINGS_HOST_EMAILS`;
   - a conference token for the same room with that role, in `Authorization` (how a host's screen share gets its
     token).
4. Anyone else gets `publisher`.

Publishers, moderators and admins may record on the server and use external streams; guests and observers may not. The
external streams belong to the whole deployment, so anyone who can join a room as a publisher can list them all.

Transcripts are for people in the room: the service asks Red5 whether the token's user is there now.

A `userId` that is already in the room answers 409, so nobody can take over a participant's id, unless the caller sends
that user's own conference token (a renewal, or their screen share). Someone rejoining with a fixed id has to wait until
Red5 has dropped their old connection.

Each issued token is logged with its room, user, role, lifetime in minutes and client IP, never the token itself:
`Token issued: {"roomId":"team-sync","userId":"Alex_abc123","role":"publisher","minutes":60,"ip":"203.0.113.7"}`.
Behind a proxy, set `MEETINGS_TRUST_PROXY` or the IP is the proxy's.

## Configuration

The service stores configuration in one of two places:

- **A JSON file** (default) at `/data/config.json` (configurable via `CONFIG_FILE`). On first startup
  it is created from the environment variables below.
- **MySQL**, when `MEETINGS_DB_HOST` and `MEETINGS_DB_USER` are set. It is meant to share TrueTime
  Studio's MySQL server, in its own schema (`truetime_meetings` by default), so it never touches
  Studio's `truetime_studio` schema or its migrations. Several config-service containers can then
  share one config.

### Database storage

On startup the service connects (retrying while the database is still starting), creates the
schema and its `meetings_config` table if they don't exist, and fills an empty table once:

1. from the existing config file at `CONFIG_FILE`, if there is one (moving an existing deployment
   to the database keeps its settings; the file is left as it is and no longer used), or
2. from the environment variables, as for a new file.

If the database settings are present but it can't connect, or can't create the schema, the
service stops with an error rather than falling back to the file (two different configs would
otherwise be in use).

The user needs rights on its schema only. Studio's user can be given them with:

```sql
CREATE DATABASE IF NOT EXISTS truetime_meetings;
GRANT ALL ON truetime_meetings.* TO 'truetime_studio'@'%';
```

(or the service creates the schema itself when the user is allowed to). Each setting is one row
(`name`, `value` as JSON, `updated_at`); masked fields are stored as given, as in the file.

### Environment Variables

- `PORT` - Service port (default: 3001)
- `CONFIG_FILE` - Path to config file (default: /data/config.json)
- `MEETINGS_CONFIG_ADMIN_TOKEN` - Authentication token for write operations. No default: unset, or still the old
  `default-admin-token-change-me`, no token is accepted
- `R5AS_AUTH_SECRET` - Stream Manager's auth secret. When set, config writes also accept a Stream Manager login token
  with `ROLE_ADMIN` (default: off). With neither this nor `MEETINGS_CONFIG_ADMIN_TOKEN` set, `POST`/`PUT /api/config`
  answer 503
- `CONFERENCE_MASTER_KEY` - Conference master key of your Red5 Cloud deployment; needed for tokens and every
  `/api/room/...` call
- `CONFERENCE_MASTER_SECRET` - Conference master secret that goes with it
- `MEETINGS_MAX_RECORDING_UPLOAD_MB` - Largest local recording accepted for upload (default: 2048)
- `MEETINGS_RECORDING_UPLOADS_PER_USER`, `MEETINGS_RECORDING_UPLOADS_PER_ROOM` - Local recordings a user, and a room,
  may upload per hour (defaults: 5 and 20; more answer 429). Counted per config-service instance
- `MEETINGS_ALLOWED_ORIGINS` - Websites allowed to call the service from a browser, comma-separated
  (e.g. `https://meet.example.com`). Unset, any website may (a warning is logged at start-up)
- `MEETINGS_TRUST_PROXY` - Behind a proxy, the number of hops (e.g. `1`) or the proxy addresses (e.g. `10.0.0.0/8`)
  to trust for the client IP. Unset, the client IP is the address that connected, so every user behind the
  proxy shares one rate limit
- `MEETINGS_HOST_EMAILS` - With Google sign-in on, who hosts every room: emails and `@domain` entries,
  comma-separated (e.g. `alex@example.com,@red5.net`)
- `VITE_*` - Starting values for the app's settings, used only when the config is first created (see
  [Configuration](../docs/configuration.md#settings))
- `MEETINGS_DB_HOST` - MySQL host; with `MEETINGS_DB_USER`, stores the config in the database
- `MEETINGS_DB_USER` - MySQL user
- `MEETINGS_DB_PASSWORD` - MySQL password
- `MEETINGS_DB_PORT` - MySQL port (default: 3306)
- `MEETINGS_DB_NAME` - Schema for the config (default: `truetime_meetings`; letters, digits and `_`)
- `MEETINGS_DB_SSL` - `true` to connect over TLS (default: off)
- `MEETINGS_DB_CONNECT_RETRIES` - Connection attempts on startup (default: 10)
- `MEETINGS_DB_CONNECT_RETRY_DELAY_MS` - Wait between attempts (default: 3000)

**IMPORTANT:** Always set a custom `MEETINGS_CONFIG_ADMIN_TOKEN` in production!

## Docker

### Build the Docker Image

```bash
docker build -t truetime-meetings-config .
```

### Run the Docker Container

```bash
docker run -p 3001:3001 \
  -e PORT=3001 \
  -e CONFIG_FILE=/data/config.json \
  -e MEETINGS_CONFIG_ADMIN_TOKEN=a-long-random-secret \
  truetime-meetings-config
```

**Note:** Use a long, random `MEETINGS_CONFIG_ADMIN_TOKEN` (e.g. `openssl rand -hex 32`).

## API Usage

### Get current configuration (No authentication required)

```bash
curl http://localhost:3001/api/config
```

### Update specific fields (partial update) - **Requires Authentication**

```bash
curl -X POST http://localhost:3001/api/config \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-admin-token" \
  -d '{
    "VITE_ENABLE_RECORDING": "true",
    "VITE_DEFAULT_THEME": "purple"
  }'
```

### Replace entire configuration - **Requires Authentication**

```bash
curl -X PUT http://localhost:3001/api/config \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-admin-token" \
  -d '{
    "VITE_HOST": "userid-000-xxxxxxxxxx.cloud.red5.net",
    "VITE_BACKEND_HOST": "",
    "VITE_ENABLE_RECORDING": "false",
    "VITE_ENABLE_CLOSED_CAPTION": "true",
    "VITE_DEFAULT_THEME": "black"
  }'
```

## Masked Fields

`VITE_PUBNUB_PUBLISH_KEY`, `VITE_PUBNUB_SUBSCRIBE_KEY`, `VITE_AWS_ACCESS_KEY` and
`VITE_AWS_SECRET_ACCESS_KEY` are returned as `***` once they have a value.

When saving, `***` keeps the stored value, a new value replaces it, and an empty string clears it.

## Validation Rules

The service validates all configuration values:

### Keys

Only the settings listed in [src/utils/validation.js](src/utils/validation.js) (`ALLOWED_KEYS`) are accepted;
any other key is rejected.

### TURN Server

- `VITE_TURN_SERVER_URL` - Must start with `turn:`, `turns:` or `stun:`, or be empty

### Boolean Fields

- `VITE_ENABLE_RECORDING` - Must be `"true"` or `"false"`
- `VITE_ENABLE_CLOSED_CAPTION` - Must be `"true"` or `"false"`
- `VITE_ENABLE_EXTERNAL_STREAMS` - Must be `"true"` or `"false"`
- `VITE_ENABLE_GOOGLE_AUTH` - Must be `"true"` or `"false"`

### Theme Field

- `VITE_DEFAULT_THEME` - Must be one of: `black`, `blue`, `purple`, `emerald`, `aurora`, `sunset`, `ocean`, `broadcast`.
  `default` is saved as `black`. An unset or unknown value in the environment or a stored config
  file also resolves to `black`.

### Example Validation Error Response

```json
{
  "error": "Validation failed",
  "errors": [
    "Unknown config key: VITE_HOSTNAME",
    "VITE_ENABLE_RECORDING must be \"true\" or \"false\"",
    "VITE_DEFAULT_THEME must be one of: black, blue, purple, emerald, aurora, sunset, ocean, broadcast"
  ]
}
```

## Security Considerations

The service includes the following security features:

✅ **Authentication** - All write operations (POST/PUT) require Bearer token authentication
✅ **Validation** - Config values must be text; hosts, booleans and themes are checked before being saved
✅ **CORS** - Limited to `MEETINGS_ALLOWED_ORIGINS` when it is set
✅ **Rate limits** - Per client IP (per /64 for IPv6), tighter on tokens, rooms, host keys and config writes
✅ **Masked secrets** - `GET /api/config` is public: it returns known settings only, with the AWS and PubNub keys as `***`
✅ **Clean logs** - Failures are logged as error names, codes and HTTP statuses, never tokens, keys or settings

The browser needs the TURN user name and password to connect, so `GET /api/config` returns them to anyone. Use TURN
credentials made for this app only, with a quota, and rotate them.

### Production Deployment Checklist

1. ✅ **Set a strong MEETINGS_CONFIG_ADMIN_TOKEN** - Add to docker-compose.yml environment variables
2. ⚠️ **Use HTTPS** - Deploy behind a reverse proxy with SSL/TLS
3. ⚠️ **Trust your proxy** - Set `MEETINGS_TRUST_PROXY`, or every user behind it shares one rate limit
4. ⚠️ **Network isolation** - Consider restricting config service to internal network only
5. ⚠️ **Audit logging** - Add logging for config changes (already logs to console)

### Setting Custom Admin Token

Update `docker-compose.yml`:

```yaml
config-service:
  environment:
    - MEETINGS_CONFIG_ADMIN_TOKEN=your-super-secret-token-here-min-32-chars
```

Or use a `.env` file:

```bash
MEETINGS_CONFIG_ADMIN_TOKEN=your-super-secret-token-here-min-32-chars
```

## Error Handling

### 401 Unauthorized

```json
{
  "error": "Invalid authentication token"
}
```

### 400 Bad Request (Validation Error)

```json
{
  "error": "Validation failed",
  "errors": ["VITE_ENABLE_RECORDING must be \"true\" or \"false\""]
}
```

### 500 Internal Server Error

```json
{
  "error": "Failed to update configuration"
}
```
