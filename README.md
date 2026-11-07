# Mingo

A private, colorful chat space for you and your partner, built with React, Express, MongoDB, and Socket.IO. Create an account for each person, then choose each other from the Messages list to chat. Text conversations are saved in MongoDB and delivered live; photos and videos are stored by the server and shown in the conversation.

## Run locally

You'll need Node.js and a MongoDB connection string (a local MongoDB instance or MongoDB Atlas).

1. In `server/.env`, set `PORT=4500`, `MONGO_URL` to your database connection string, and a private `JWT_SECRET`. For YouTube music search and fresh Reels discovery, also set `YOUTUBE_API_KEY` (optional for the starter reel picks). You can set `CLIENT_URL` if the Vite app runs at a different address. Keep this file private.
2. In one terminal, run `cd server`, `npm install` (if needed), then `npm run dev`.
3. In another terminal, run `cd client`, `npm install` (if needed), then `npm run dev`.
4. Open the Vite address (usually `http://localhost:5173`) and register an account on each device/browser. Search for your friend by name, send a follow request, and accept it from the notification bell; accepted connections appear in Messages.

The server serves uploaded media from `server/uploads`; files up to 50 MB are accepted. Set `VITE_BACKEND_URL` in `client/.env` if the API is hosted somewhere other than `http://localhost:4500`.

## New Mingo features

- **Reels:** a vertical, scroll-snapping YouTube embed feed with topic search and pagination. The server needs `YOUTUBE_API_KEY` for fresh search results; without it, the starter picks remain available. YouTube controls video playback and availability.
- **Study Buddy & Notes:** the AI endpoint uses the OpenAI Responses API. Set `OPENAI_API_KEY` in the server environment (Render: service → Environment) to enable answers. The key stays on the server; never put it in the client. `OPENAI_MODEL` is optional and defaults to `gpt-4.1-mini`. API usage may incur charges. Notes are stored in MongoDB and belong to the signed-in account.
- **Learning dashboard & quizzes:** search your notes by title or content, generate five-question quizzes from an individual note, check answers with explanations, and track your average/latest scores. Quiz progress is stored in that user's browser only; it is not uploaded or synced across devices. Quiz generation needs the OpenAI key.
- **Mingo Memory:** switch it on per account to ask questions about your notes and chat details you explicitly save with **Remember**. It only accepts your own sent text messages; it never indexes your partner's messages. Answers show the matching note/message and date. With `OPENAI_API_KEY`, Mingo uses `text-embedding-3-small` for semantic search and the Responses API for grounded answers. Set `MEMORY_EMBEDDING_MODEL` to override the embedding model, if needed. Without an OpenAI key, it falls back to keyword search and displays the matching saved details. The account can turn memory off and delete notes or saved memories.
- **Stories:** text stories with optional YouTube/Spotify links, shared only with the selected chat contact, saved in MongoDB, and shown for 24 hours.
- **Music room:** search for YouTube music videos and play the embedded full-length videos without leaving Mingo. Create a room code to let another account join; the code and selected track survive switching tabs or refreshing. Search needs `YOUTUBE_API_KEY`. YouTube controls video availability, ads, and playback.
- **Private chats:** only accepted follow connections are returned in the chat list. Message history, media, calls, and live events require an accepted connection; Socket.IO verifies the signed-in session instead of trusting an ID sent by the browser.
- **Message tools:** reply to a message, add or remove a reaction, pin messages for yourself, and see unread message counts. Pins and reactions are user-specific.
- **Privacy & safety:** hide your profile from new-user search, block or unblock accounts, or submit a report. Blocks prevent search, follow requests, messaging, and calls in either direction. Reports are stored in MongoDB for project-owner review.
- **Presence:** chat contacts show online state or when they were last seen; the server saves the last-seen time when their final connected tab leaves.
- **Back navigation:** signing in or registering replaces the auth page in browser history. Opening a conversation adds one in-app history step so Back returns to the conversation list first.

The server-side AI route follows the [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses).

The **Project demo mode** in Study shows sample notes locally in the browser and does not modify or upload your private notes. The **Compare keyword vs semantic results** control shows ranked results and a browser-observed request time for the current user's own saved memory. For a proper AIML evaluation, prepare a consented or synthetic dataset of questions with relevant note IDs, then calculate Recall@5 and MRR@5 against that ground truth; manually score whether generated answers are supported by their citations. The built-in comparison is an inspection aid and does not calculate those dataset-level metrics automatically.

## Production notes

The repository includes a Render Blueprint (`render.yaml`) that builds the client and server together and serves both from one public URL. Messages and shared media are stored in MongoDB (GridFS), so the app does not depend on local upload files.

The browser caches the public app shell and versioned static assets so repeat visits can render while the free Render server wakes. Login, chat, media, and other account data are never cached by the service worker. Render's free web service may still take longer on the first visit after it has gone idle; eliminating that platform cold start requires an always-on hosting plan.

1. Create a MongoDB Atlas cluster, a database user, and an IP access entry. Copy the Node.js connection string and add `/mingo` as the database name.
2. In Google Cloud Console, create a project, enable **YouTube Data API v3**, and create an API key. Restrict the key to YouTube Data API v3 and keep it private. In Render, set `YOUTUBE_API_KEY` under the service's Environment settings. If using the Blueprint, provide it when prompted. Render reads `render.yaml`; provide the Atlas connection string when asked for `MONGO_URL`. The Blueprint generates `JWT_SECRET` and sets production mode.
3. After Render creates the service, copy its outbound IP ranges from **Connect → Outbound** into the Atlas project's **Network Access** list. Atlas only accepts connections from addresses on that list.
4. When deployment is live, open the Render URL and register both people. Share that URL with your partner.

For local development, keep `client/.env` pointed to `http://localhost:4500` and set `MONGO_URL` in `server/.env`. Never put database credentials or JWT secrets in GitHub.
