# Mingo

A private, colorful chat space for you and your partner, built with React, Express, MongoDB, and Socket.IO. Create an account for each person, then choose each other from the Messages list to chat. Text conversations are saved in MongoDB and delivered live; photos and videos are stored by the server and shown in the conversation.

## Run locally

You'll need Node.js and a MongoDB connection string (a local MongoDB instance or MongoDB Atlas).

1. In `server/.env`, set `PORT=4500`, `MONGO_URL` to your database connection string, and a private `JWT_SECRET`. You can set `CLIENT_URL` if the Vite app runs at a different address. Keep this file private.
2. In one terminal, run `cd server`, `npm install` (if needed), then `npm run dev`.
3. In another terminal, run `cd client`, `npm install` (if needed), then `npm run dev`.
4. Open the Vite address (usually `http://localhost:5173`) and register an account on each device/browser. Both accounts will see each other in Messages.

The server serves uploaded media from `server/uploads`; files up to 50 MB are accepted. Set `VITE_BACKEND_URL` in `client/.env` if the API is hosted somewhere other than `http://localhost:4500`.

## New Mingo features

- **Reels:** a vertical, scroll-snapping YouTube embed feed. Add public YouTube or Shorts links in the Reels tab.
- **Study Buddy & Notes:** the AI endpoint uses the OpenAI Responses API. Set `OPENAI_API_KEY` in the server environment (Render: service → Environment) to enable answers. The key stays on the server; never put it in the client. `OPENAI_MODEL` is optional and defaults to `gpt-4.1-mini`. API usage may incur charges. Notes are saved in the current browser's local storage.
- **Stories:** text stories with optional YouTube/Spotify links, shared only with the selected chat contact, saved in MongoDB, and shown for 24 hours.
- **Listen together:** share a YouTube link and sync play/pause with the selected chat contact while both people have Mingo open. Spotify links can open on Spotify, but synchronized playback needs Spotify account authorization and is not enabled.
- **Presence:** chat contacts show online state or when they were last seen; the server saves the last-seen time when their final connected tab leaves.
- **Back navigation:** signing in or registering replaces the auth page in browser history. Opening a conversation adds one in-app history step so Back returns to the conversation list first.

The server-side AI route follows the [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses).

## Production notes

The repository includes a Render Blueprint (`render.yaml`) that builds the client and server together and serves both from one public URL. Messages and shared media are stored in MongoDB (GridFS), so the app does not depend on local upload files.

1. Create a MongoDB Atlas cluster, a database user, and an IP access entry. Copy the Node.js connection string and add `/mingo` as the database name.
2. In Render, create a **Blueprint** from this private GitHub repository. Render reads `render.yaml`; provide the Atlas connection string when asked for `MONGO_URL`. The Blueprint generates `JWT_SECRET` and sets production mode.
3. After Render creates the service, copy its outbound IP ranges from **Connect → Outbound** into the Atlas project's **Network Access** list. Atlas only accepts connections from addresses on that list.
4. When deployment is live, open the Render URL and register both people. Share that URL with your partner.

For local development, keep `client/.env` pointed to `http://localhost:4500` and set `MONGO_URL` in `server/.env`. Never put database credentials or JWT secrets in GitHub.
