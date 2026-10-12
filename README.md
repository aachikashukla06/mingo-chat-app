# Mingo

A private, colorful chat space for you and your partner, built with React, Express, MongoDB, and Socket.IO. Create an account for each person, then choose each other from the Messages list to chat. Text conversations are saved in MongoDB and delivered live; photos and videos are stored by the server and shown in the conversation.

## Run locally

You'll need Node.js and a MongoDB connection string (a local MongoDB instance or MongoDB Atlas).

1. In `server/.env`, set `PORT=4500`, `MONGO_URL` to your database connection string, and a private `JWT_SECRET`. You can set `CLIENT_URL` if the Vite app runs at a different address. Keep this file private.
2. In one terminal, run `cd server`, `npm install` (if needed), then `npm run dev`.
3. In another terminal, run `cd client`, `npm install` (if needed), then `npm run dev`.
4. Open the Vite address (usually `http://localhost:5173`) and register an account on each device/browser. Both accounts will see each other in Messages.

The server serves uploaded media from `server/uploads`; files up to 50 MB are accepted. Set `VITE_BACKEND_URL` in `client/.env` if the API is hosted somewhere other than `http://localhost:4500`.

## Production notes

Set `CLIENT_URL`, `MONGO_URL`, `JWT_SECRET`, and `NODE_ENV=production` on the server. Build the client with `npm run build` in `client`. For public deployment, use HTTPS and a durable media storage service for uploads.
