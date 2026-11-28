# ZOVIX

ZOVIX is an Arabic-first Android messaging app project. The Android client currently contains a local prototype UI; the Node.js API and PostgreSQL schema are an in-progress backend foundation.

## Project status

- Android UI: local prototype (localStorage); not yet connected to the API.
- API: Express routes for OTP sign-in, profile, chats and text messages.
- Realtime: Socket.IO authenticated connection and authorized chat-room join.
- Database: PostgreSQL schema in `database/schema.sql`.
- SMS: Twilio Verify integration is optional and returns a clear configuration error until credentials are supplied.
- Not implemented yet: media uploads, push notifications, status expiry/sharing, read receipts, voice/video calls, moderation and production deployment.

Do not treat the local prototype as a live messaging service.

## Backend requirements

- Node.js 20 or newer
- PostgreSQL 14 or newer
- A long random `JWT_SECRET`
- A hosted HTTPS URL for production
- Optional Twilio Verify service for SMS OTP delivery

## Run the backend

1. Create a PostgreSQL database.
2. Apply the schema: `psql "$DATABASE_URL" -f database/schema.sql`.
3. Copy `.env.example` to `.env` and fill values locally. Never commit real secrets.
4. Install packages with `npm install`.
5. Start with `npm start`.

The API listens on `PORT` (default 3000). Check `GET /api/health`.

### Environment variables

- `DATABASE_URL`: PostgreSQL connection string.
- `DATABASE_SSL`: set to `true` if your database provider requires TLS.
- `JWT_SECRET`: random secret of at least 32 bytes.
- `PORT`: optional listening port.
- `CORS_ORIGIN`: optional exact allowed web origin. Configure the real app origin when hosting a web client.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`: optional Twilio Verify credentials; required for OTP delivery.

### API endpoints

- `POST /api/auth/request-otp` — request an SMS verification code.
- `POST /api/auth/verify-otp` — verify the code and receive a bearer token.
- `GET /api/me` and `PATCH /api/me` — read/update the authenticated profile.
- `GET /api/chats` — list chats for the authenticated user.
- `POST /api/chats` — create a direct or group chat.
- `GET /api/chats/:id/messages` — fetch recent messages.
- `POST /api/chats/:id/messages` — send a text message.

Protected endpoints require `Authorization: Bearer <token>`.

## Android build

GitHub Actions builds a debug APK when Android project files change, or when manually dispatched from the Actions tab. The artifact is named `ZOVIX-debug-APK`.

## Security notes

- Keep database passwords, JWT secrets and SMS credentials out of source control and APK assets.
- Use HTTPS in production; do not enable cleartext traffic.
- OTP delivery cannot work until a real SMS provider is configured.
- Review database access controls, backups, privacy policy and abuse protections before public release.
