import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import cors from "cors";
import cookieParser from "cookie-parser";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import multer from "multer";
import { Server } from "socket.io";

const app = express();
const server = http.createServer(app);
const configuredClient = process.env.CLIENT_URL || "http://localhost:5173";
const allowedOrigin = (origin, callback) => {
  const localNetworkOrigin = process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):5173$/.test(origin || "");
  if (!origin || origin === configuredClient || localNetworkOrigin) return callback(null, true);
  callback(new Error("This app origin is not allowed by CORS."));
};
const io = new Server(server, process.env.NODE_ENV === "production" ? {} : { cors: { origin: allowedOrigin, credentials: true } });
const __dirname = path.dirname(fileURLToPath(import.meta.url));
if (process.env.NODE_ENV !== "production") app.use(cors({ origin: allowedOrigin, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true }, email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  mobileNumber: String, password: { type: String, required: true }, avatar: String, lastSeen: Date,
  following: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  memoryEnabled: { type: Boolean, default: false },
  discoverable: { type: Boolean, default: true },
  blockedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
}, { timestamps: true });
const reportSchema = new mongoose.Schema({ reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true }, reportedUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, reason: { type: String, required: true, maxlength: 500 }, status: { type: String, default: "open" } }, { timestamps: true });
const messageSchema = new mongoose.Schema({
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, default: "" }, mediaUrl: String, mediaType: String, fileName: String,
  deliveredAt: Date, readAt: Date,
  replyTo: { type: mongoose.Schema.Types.ObjectId, ref: "Message" },
  reactions: [{ userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, emoji: { type: String, maxlength: 8 } }],
  pinnedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
}, { timestamps: true });
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: 1 });
const storySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  shareWith: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  text: { type: String, required: true, maxlength: 500 },
  musicUrl: { type: String, default: "" },
  theme: { type: String, default: "peach" },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true });
const studyNoteSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  text: { type: String, required: true, trim: true, maxlength: 5000 },
}, { timestamps: true });
const memorySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  sourceType: { type: String, enum: ["note", "message", "memory"], required: true },
  sourceId: { type: String, required: true },
  title: { type: String, default: "" },
  text: { type: String, required: true, maxlength: 5000 },
  embedding: { type: [Number], default: undefined },
}, { timestamps: true });
memorySchema.index({ userId: 1, sourceType: 1, sourceId: 1 }, { unique: true });
const followRequestSchema = new mongoose.Schema({ from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, status: { type: String, enum: ["pending", "accepted", "rejected"], default: "pending" } }, { timestamps: true });
followRequestSchema.index({ from: 1, to: 1 }, { unique: true });
const notificationSchema = new mongoose.Schema({ userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true }, actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, type: { type: String, enum: ["message", "call", "follow_request", "follow_accepted"], required: true }, text: { type: String, required: true, maxlength: 180 }, readAt: Date, meta: { type: mongoose.Schema.Types.Mixed, default: {} } }, { timestamps: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
const listeningRoomSchema = new mongoose.Schema({ code: { type: String, required: true, unique: true }, owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, track: { type: mongoose.Schema.Types.Mixed, default: null }, action: { type: String, default: "pause" }, time: { type: Number, default: 0 }, expiresAt: { type: Date, required: true, expires: 0 } }, { timestamps: true });
const User = mongoose.models.User || mongoose.model("User", userSchema);
const Message = mongoose.models.Message || mongoose.model("Message", messageSchema);
const Story = mongoose.models.Story || mongoose.model("Story", storySchema);
const StudyNote = mongoose.models.StudyNote || mongoose.model("StudyNote", studyNoteSchema);
const MemoryItem = mongoose.models.MemoryItem || mongoose.model("MemoryItem", memorySchema);
const FollowRequest = mongoose.models.FollowRequest || mongoose.model("FollowRequest", followRequestSchema);
const Notification = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);
const UserReport = mongoose.models.UserReport || mongoose.model("UserReport", reportSchema);
const ListeningRoom = mongoose.models.ListeningRoom || mongoose.model("ListeningRoom", listeningRoomSchema);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)) });
const mediaBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "media" });
const onlineSockets = new Map();
const listeningRooms = new Map();

const createNotification = async ({ userId, actorId, type, text, meta = {} }) => {
  const notification = await Notification.create({ userId, actorId, type, text, meta });
  const payload = { ...notification.toObject(), actor: await User.findById(actorId).select("fullName avatar").lean() };
  io.to(String(userId)).emit("notification:new", payload);
  return payload;
};

io.use(async (socket, next) => {
  try {
    const cookie = (socket.handshake.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${sessionCookieName}=`));
    const token = cookie ? decodeURIComponent(cookie.slice(sessionCookieName.length + 1)) : "";
    if (!token) return next(new Error("Please sign in to use live chat."));
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "mingo-local-development-secret");
    const user = await User.findById(decoded.id).select("_id").lean();
    if (!user) return next(new Error("Your account could not be found."));
    socket.data.authenticatedUserId = String(user._id);
    next();
  } catch { next(new Error("Your live chat session expired. Please sign in again.")); }
});

const leavePresence = (socket, userId = socket.data.userId) => {
  if (!socket.data.joined || !userId) return;
  socket.data.joined = false;
  socket.leave(String(userId));
  const count = Math.max(0, (onlineSockets.get(String(userId)) || 1) - 1);
  if (count) onlineSockets.set(String(userId), count);
  else {
    onlineSockets.delete(String(userId));
    const lastSeen = new Date();
    User.findByIdAndUpdate(userId, { lastSeen }).catch((error) => console.error("Could not save last seen", error.message));
    io.emit("presence:update", { userId: String(userId), online: false, lastSeen });
  }
};

const publicUser = (user) => ({ _id: user._id, fullName: user.fullName, email: user.email, avatar: user.avatar });
const areConnected = async (firstId, secondId) => {
  const [blocked, connected] = await Promise.all([
    User.exists({ $or: [{ _id: firstId, blockedUsers: secondId }, { _id: secondId, blockedUsers: firstId }] }),
    FollowRequest.exists({ status: "accepted", $or: [{ from: firstId, to: secondId }, { from: secondId, to: firstId }] }).then((accepted) => accepted || User.exists({ _id: firstId, following: secondId }) || User.exists({ _id: secondId, following: firstId })),
  ]);
  return Boolean(connected && !blocked);
};
const requireConnection = async (firstId, secondId) => {
  const [first, second] = await Promise.all([User.findById(firstId).select("blockedUsers").lean(), User.findById(secondId).select("blockedUsers").lean()]);
  if (first?.blockedUsers?.some((id) => String(id) === String(secondId)) || second?.blockedUsers?.some((id) => String(id) === String(firstId))) {
    const error = new Error("This conversation is unavailable."); error.status = 403; throw error;
  }
  if (String(firstId) === String(secondId) || !await areConnected(firstId, secondId)) {
    const error = new Error("You can chat or call only after the follow request is accepted.");
    error.status = 403;
    throw error;
  }
};
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const sessionCookieName = "mingo_session";
const tokenFor = (user) => jwt.sign({ id: user._id }, process.env.JWT_SECRET || "mingo-local-development-secret", { expiresIn: "30d" });
const requireAuth = asyncRoute(async (req, res, next) => {
  const token = req.cookies[sessionCookieName];
  if (!token) return fail(res, 401, "Please sign in to continue.");
  let decoded;
  try { decoded = jwt.verify(token, process.env.JWT_SECRET || "mingo-local-development-secret"); }
  catch (error) {
    console.error("Session token verification failed:", error.name);
    return fail(res, 401, "Your login session is invalid. Please sign in again.");
  }
  try { req.user = await User.findById(decoded.id); }
  catch (error) {
    console.error("Session account lookup failed:", error.message);
    return fail(res, 503, "Could not check your account in the database. Please try again shortly.");
  }
  if (!req.user) return fail(res, 401, "Account not found. Please sign in again.");
  next();
});
const issueSession = (res, user) => {
  const cookieOptions = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" };
  res.clearCookie("token", cookieOptions);
  res.cookie(sessionCookieName, tokenFor(user), { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 * 1000 });
};

app.get("/api/health", (_req, res) => res.json({ name: "Mingo API", status: mongoose.connection.readyState === 1 ? "ok" : "warming", database: mongoose.connection.readyState === 1 ? "ready" : "connecting" }));
app.use((req, res, next) => {
  const isApi = /^\/(?:auth|user|notifications|stories|memory|study|music|youtube|music-rooms)(?:\/|$)/.test(req.path);
  if (isApi && mongoose.connection.readyState !== 1) return res.status(503).json({ success: false, code: "DATABASE_WAKING", message: "Mingo is waking up. Retrying your request…" });
  next();
});
app.post("/music-rooms", requireAuth, asyncRoute(async (req, res) => {
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = String(randomInt(100000, 1000000));
    try {
      const room = await ListeningRoom.create({ code, owner: req.user._id, expiresAt });
      return res.status(201).json({ success: true, data: { code: room.code, expiresAt: room.expiresAt } });
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }
  }
  return fail(res, 503, "Couldn’t reserve a listening room code. Please try again.");
}));
app.get("/music-rooms/:code", requireAuth, asyncRoute(async (req, res) => {
  const code = String(req.params.code || "");
  if (!/^\d{6}$/.test(code)) return fail(res, 400, "Enter the complete 6-digit room code.");
  const room = await ListeningRoom.findOne({ code, expiresAt: { $gt: new Date() } }).select("code expiresAt").lean();
  if (!room) return fail(res, 404, "That listening room code is invalid or expired.");
  res.json({ success: true, data: room });
}));
app.get("/music/search", requireAuth, asyncRoute(async (req, res) => {
  const term = String(req.query.q || "top hits").trim().slice(0, 100);
  if (!term) return res.json({ success: true, data: [] });
  const response = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: "song", limit: "24", country: "IN" })}`);
  if (!response.ok) return fail(res, 502, "Music search is unavailable right now. Try again in a moment.");
  const data = await response.json();
  res.json({ success: true, data: (data.results || []).filter((track) => track.previewUrl).map((track) => ({ id: String(track.trackId), title: track.trackName, artist: track.artistName, album: track.collectionName || "Single", genre: track.primaryGenreName || "Music", artwork: track.artworkUrl100?.replace("100x100", "300x300") || "", previewUrl: track.previewUrl, link: track.trackViewUrl })) });
}));
app.get("/youtube/search", requireAuth, asyncRoute(async (req, res) => {
  const query = String(req.query.q || "").trim().slice(0, 100);
  if (!query) return res.json({ success: true, data: [] });
  if (!process.env.YOUTUBE_API_KEY) return fail(res, 503, "In-app YouTube search needs a YouTube Data API key in the server environment.");
  const pageToken = /^[\w-]{1,100}$/.test(String(req.query.pageToken || "")) ? String(req.query.pageToken) : "";
  const parameters = { key: process.env.YOUTUBE_API_KEY, part: "snippet", type: "video", videoEmbeddable: "true", maxResults: "12", regionCode: "IN", q: query };
  if (req.query.kind === "reels") parameters.videoDuration = "short";
  if (pageToken) parameters.pageToken = pageToken;
  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${new URLSearchParams(parameters)}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) return fail(res, 502, payload.error?.message || "YouTube search is unavailable right now.");
  res.json({ success: true, data: (payload.items || []).filter((item) => item.id?.videoId).map((item) => ({ id: item.id.videoId, title: item.snippet.title, channel: item.snippet.channelTitle, artwork: item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.medium?.url || "", publishedAt: item.snippet.publishedAt })), nextPageToken: payload.nextPageToken || null });
}));
app.post("/auth/register", asyncRoute(async (req, res) => {
  const { fullName, email, mobileNumber, password } = req.body;
  if (!fullName?.trim() || !email?.trim() || !password) return fail(res, 400, "Name, email, and password are required.");
  if (password.length < 8) return fail(res, 400, "Use a password with at least 8 characters.");
  if (await User.exists({ email: email.toLowerCase().trim() })) return fail(res, 409, "An account with that email already exists.");
  const user = await User.create({ fullName: fullName.trim(), email: email.toLowerCase().trim(), mobileNumber, password: await bcrypt.hash(password, 12) });
  issueSession(res, user);
  res.status(201).json({ success: true, message: "Your Mingo account is ready!", data: publicUser(user) });
}));
app.post("/auth/login", asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: req.body.email?.toLowerCase().trim() });
  if (!user || !await bcrypt.compare(req.body.password || "", user.password)) return fail(res, 401, "Email or password is incorrect.");
  issueSession(res, user);
  res.json({ success: true, message: "Welcome back!", data: publicUser(user) });
}));
app.post("/auth/logout", (_req, res) => {
  const cookieOptions = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" };
  res.clearCookie(sessionCookieName, cookieOptions);
  res.clearCookie("token", cookieOptions);
  res.json({ success: true });
});
app.get("/auth/me", requireAuth, (req, res) => res.json({ data: publicUser(req.user) }));

app.put("/user/profile", requireAuth, asyncRoute(async (req, res) => {
  const fullName = req.body.fullName?.trim(); const email = req.body.email?.toLowerCase().trim();
  if (!fullName || fullName.length > 80 || !email || !/^\S+@\S+\.\S+$/.test(email)) return fail(res, 400, "Enter a name and a valid email address.");
  if (await User.exists({ email, _id: { $ne: req.user._id } })) return fail(res, 409, "That email address is already in use.");
  req.user.fullName = fullName; req.user.email = email; req.user.mobileNumber = String(req.body.mobileNumber || "").slice(0, 30);
  await req.user.save();
  res.json({ success: true, message: "Profile updated.", data: publicUser(req.user) });
}));
app.put("/user/avatar", requireAuth, upload.single("avatar"), asyncRoute(async (req, res) => {
  const avatar = req.file;
  if (!avatar || !/^image\/(jpeg|png|webp)$/.test(avatar.mimetype) || avatar.size > 900_000) return fail(res, 400, "Choose a JPG, PNG, or WebP photo under 900 KB.");
  const previous = req.user.avatar; const avatarId = new mongoose.Types.ObjectId();
  const stream = mediaBucket().openUploadStreamWithId(avatarId, avatar.originalname, { contentType: avatar.mimetype });
  await pipeline(Readable.from(avatar.buffer), stream);
  req.user.avatar = `/user/avatar/${avatarId}`; await req.user.save();
  const oldMatch = previous?.match(/^\/user\/avatar\/([a-f\d]{24})$/i);
  if (oldMatch) { try { await mediaBucket().delete(new mongoose.Types.ObjectId(oldMatch[1])); } catch { /* old photo may already be gone */ } }
  res.json({ success: true, data: publicUser(req.user) });
}));
app.delete("/user/avatar", requireAuth, asyncRoute(async (req, res) => {
  const previous = req.user.avatar; req.user.avatar = ""; await req.user.save();
  const oldMatch = previous?.match(/^\/user\/avatar\/([a-f\d]{24})$/i);
  if (oldMatch) { try { await mediaBucket().delete(new mongoose.Types.ObjectId(oldMatch[1])); } catch { /* old photo may already be gone */ } }
  res.json({ success: true, data: publicUser(req.user) });
}));
app.get("/user/avatar/:avatarId", asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.avatarId)) return fail(res, 400, "Invalid profile photo.");
  const avatarUrl = `/user/avatar/${req.params.avatarId}`;
  if (!await User.exists({ avatar: avatarUrl })) return fail(res, 404, "Profile photo not found.");
  const id = new mongoose.Types.ObjectId(req.params.avatarId); const file = await mediaBucket().find({ _id: id }).next();
  if (!file) return fail(res, 404, "Profile photo not found.");
  res.set({ "Content-Type": file.contentType || "image/jpeg", "Content-Length": file.length, "Cache-Control": "private, max-age=3600" });
  mediaBucket().openDownloadStream(id).on("error", () => { if (!res.headersSent) res.status(404).end(); }).pipe(res);
}));
app.post("/user/follow/:friendId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.friendId) || String(req.params.friendId) === String(req.user._id)) return fail(res, 400, "Choose another Mingo member.");
  const recipient = await User.findById(req.params.friendId).select("fullName"); if (!recipient) return fail(res, 404, "Person not found.");
  if (await User.exists({ $or: [{ _id: req.user._id, blockedUsers: recipient._id }, { _id: recipient._id, blockedUsers: req.user._id }] })) return fail(res, 403, "This person is unavailable.");
  if (req.user.following.some((id) => String(id) === String(recipient._id))) return res.json({ success: true, data: { following: true, requested: false } });
  let request = await FollowRequest.findOne({ from: req.user._id, to: recipient._id });
  if (request?.status === "accepted") return res.json({ success: true, data: { following: false, requested: false, connected: true } });
  if (request?.status === "pending") return res.json({ success: true, data: { following: false, requested: true } });
  if (request) { request.status = "pending"; await request.save(); }
  else request = await FollowRequest.create({ from: req.user._id, to: recipient._id });
  await createNotification({ userId: recipient._id, actorId: req.user._id, type: "follow_request", text: `${req.user.fullName} sent you a follow request.`, meta: { requestId: String(request._id) } });
  res.json({ success: true, data: { following: false, requested: true } });
}));
app.delete("/user/follow/:friendId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.friendId)) return fail(res, 400, "Choose a valid Mingo member.");
  await User.updateOne({ _id: req.user._id }, { $pull: { following: req.params.friendId } });
  const pending = await FollowRequest.findOneAndDelete({ from: req.user._id, to: req.params.friendId, status: "pending" });
  if (pending) await Notification.updateMany({ userId: req.params.friendId, type: "follow_request", "meta.requestId": String(pending._id), readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ success: true, data: { following: false } });
}));
app.get("/user/follow-requests", requireAuth, asyncRoute(async (req, res) => {
  const [incoming, outgoing] = await Promise.all([
    FollowRequest.find({ to: req.user._id, status: "pending" }).sort({ createdAt: -1 }).populate("from", "fullName avatar").lean(),
    FollowRequest.find({ from: req.user._id, status: "pending" }).select("to").lean(),
  ]);
  res.json({ success: true, data: { incoming: incoming.map((item) => ({ _id: item._id, createdAt: item.createdAt, user: item.from })), outgoing: outgoing.map((item) => String(item.to)) } });
}));
app.patch("/user/follow-requests/:requestId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.requestId) || !["accept", "reject"].includes(req.body.action)) return fail(res, 400, "Choose accept or decline for this request.");
  const request = await FollowRequest.findOne({ _id: req.params.requestId, to: req.user._id, status: "pending" });
  if (!request) return fail(res, 404, "This follow request is no longer available.");
  if (req.body.action === "accept") {
    await Promise.all([User.updateOne({ _id: request.from }, { $addToSet: { following: request.to } }), FollowRequest.updateOne({ _id: request._id }, { $set: { status: "accepted" } })]);
    await createNotification({ userId: request.from, actorId: req.user._id, type: "follow_accepted", text: `${req.user.fullName} accepted your follow request.` });
  } else await FollowRequest.updateOne({ _id: request._id }, { $set: { status: "rejected" } });
  await Notification.updateMany({ userId: req.user._id, type: "follow_request", "meta.requestId": String(request._id), readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ success: true, data: { accepted: req.body.action === "accept" } });
}));
app.get("/user/privacy", requireAuth, asyncRoute(async (req, res) => {
  const blocked = await User.find({ _id: { $in: req.user.blockedUsers || [] } }).select("fullName avatar").lean();
  res.json({ success: true, data: { discoverable: req.user.discoverable !== false, blocked } });
}));
app.patch("/user/privacy", requireAuth, asyncRoute(async (req, res) => {
  if (typeof req.body.discoverable !== "boolean") return fail(res, 400, "Choose whether people can find your profile.");
  req.user.discoverable = req.body.discoverable; await req.user.save();
  res.json({ success: true, data: { discoverable: req.user.discoverable } });
}));
app.post("/user/block/:userId", requireAuth, asyncRoute(async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId) || String(userId) === String(req.user._id)) return fail(res, 400, "Choose a valid person to block.");
  if (!await User.exists({ _id: userId })) return fail(res, 404, "Person not found.");
  await User.updateOne({ _id: req.user._id }, { $addToSet: { blockedUsers: userId } });
  await Promise.all([
    User.updateOne({ _id: req.user._id }, { $pull: { following: userId } }),
    User.updateOne({ _id: userId }, { $pull: { following: req.user._id } }),
    FollowRequest.deleteMany({ $or: [{ from: req.user._id, to: userId }, { from: userId, to: req.user._id }] }),
  ]);
  io.to(String(userId)).emit("privacy:blocked", { userId: String(req.user._id) });
  res.json({ success: true, data: { blocked: true } });
}));
app.delete("/user/block/:userId", requireAuth, asyncRoute(async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $pull: { blockedUsers: req.params.userId } });
  res.json({ success: true, data: { blocked: false } });
}));
app.post("/user/report/:userId", requireAuth, asyncRoute(async (req, res) => {
  const reason = String(req.body.reason || "").trim().slice(0, 500);
  if (!mongoose.isValidObjectId(req.params.userId) || String(req.params.userId) === String(req.user._id)) return fail(res, 400, "Choose a valid person to report.");
  if (!reason) return fail(res, 400, "Please describe the concern.");
  if (!await User.exists({ _id: req.params.userId })) return fail(res, 404, "Person not found.");
  await UserReport.create({ reporterId: req.user._id, reportedUserId: req.params.userId, reason });
  res.status(201).json({ success: true, message: "Report submitted. Thank you for helping keep Mingo safe." });
}));
app.get("/notifications", requireAuth, asyncRoute(async (req, res) => {
  const items = await Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(40).populate("actorId", "fullName avatar").lean();
  res.json({ success: true, data: items.map(({ actorId, ...item }) => ({ ...item, actor: actorId })) });
}));
app.patch("/notifications/read", requireAuth, asyncRoute(async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ success: true });
}));
app.get("/user/follow-stats", requireAuth, asyncRoute(async (req, res) => {
  const [me, followers] = await Promise.all([User.findById(req.user._id).select("following").lean(), User.countDocuments({ following: req.user._id })]);
  const following = me?.following?.length || 0;
  res.json({ success: true, data: { following, followers } });
}));

app.get("/user/allusers", requireAuth, asyncRoute(async (req, res) => {
  const [accepted, followerCounts] = await Promise.all([FollowRequest.find({ status: "accepted", $or: [{ from: req.user._id }, { to: req.user._id }] }).select("from to").lean(), User.aggregate([{ $unwind: "$following" }, { $group: { _id: "$following", count: { $sum: 1 } } }])]);
  const friendIds = new Set(accepted.map((item) => String(item.from) === String(req.user._id) ? String(item.to) : String(item.from)));
  (req.user.following || []).forEach((id) => friendIds.add(String(id)));
  const incomingLegacy = await User.find({ following: req.user._id }).select("_id").lean(); incomingLegacy.forEach((item) => friendIds.add(String(item._id)));
  friendIds.delete(String(req.user._id));
  const blockIds = new Set((req.user.blockedUsers || []).map(String));
  (await User.find({ blockedUsers: req.user._id }).select("_id").lean()).forEach((user) => blockIds.add(String(user._id)));
  for (const id of blockIds) friendIds.delete(id);
  const [allUsers, requests, recentMessages] = await Promise.all([User.find({ _id: { $in: [...friendIds] } }).select("fullName email avatar lastSeen following").lean(), FollowRequest.find({ from: req.user._id, status: "pending" }).select("to").lean(), Message.find({ $or: [{ senderId: req.user._id, receiverId: { $in: [...friendIds] } }, { receiverId: req.user._id, senderId: { $in: [...friendIds] } }] }).sort({ createdAt: -1 }).select("senderId receiverId message createdAt readAt").lean()]);
  const latestByPerson = new Map(); const unreadByPerson = new Map();
  for (const message of recentMessages) {
    const other = String(message.senderId) === String(req.user._id) ? String(message.receiverId) : String(message.senderId);
    if (!latestByPerson.has(other)) latestByPerson.set(other, message);
    if (String(message.receiverId) === String(req.user._id) && !message.readAt) unreadByPerson.set(other, (unreadByPerson.get(other) || 0) + 1);
  }
  const followersById = new Map(followerCounts.map((item) => [String(item._id), item.count])); const requested = new Set(requests.map((item) => String(item.to)));
  const myFollowing = new Set((req.user.following || []).map(String));
  const ordered = allUsers
    .filter((person) => String(person._id) !== String(req.user._id))
    .map((person) => { const last = latestByPerson.get(String(person._id)); return { ...person, connected: true, following: myFollowing.has(String(person._id)), followRequested: requested.has(String(person._id)), followersCount: followersById.get(String(person._id)) || 0, followingCount: person.following?.length || 0, online: (onlineSockets.get(String(person._id)) || 0) > 0, lastSeen: (onlineSockets.get(String(person._id)) || 0) > 0 ? null : person.lastSeen, lastMessage: last ? { message: last.message, createdAt: last.createdAt } : null, unreadCount: unreadByPerson.get(String(person._id)) || 0 }; })
    .sort((a, b) => String(a.fullName || "").localeCompare(String(b.fullName || "")));
  res.json({ success: true, data: ordered });
}));
app.get("/user/search", requireAuth, asyncRoute(async (req, res) => {
  const query = String(req.query.q || "").trim().slice(0, 80);
  if (query.length < 2) return res.json({ success: true, data: [] });
  const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [people, outgoing, incoming, accepted] = await Promise.all([
    User.find({ _id: { $ne: req.user._id }, discoverable: { $ne: false }, blockedUsers: { $ne: req.user._id }, fullName: { $regex: safeQuery, $options: "i" } }).select("fullName avatar following").limit(16).lean(),
    FollowRequest.find({ from: req.user._id, status: "pending" }).select("to").lean(),
    FollowRequest.find({ to: req.user._id, status: "pending" }).select("from").lean(),
    FollowRequest.find({ status: "accepted", $or: [{ from: req.user._id }, { to: req.user._id }] }).select("from to").lean(),
  ]);
  const outgoingIds = new Set(outgoing.map((item) => String(item.to)));
  const incomingIds = new Set(incoming.map((item) => String(item.from)));
  const acceptedIds = new Set(accepted.map((item) => String(item.from) === String(req.user._id) ? String(item.to) : String(item.from)));
  const hiddenIds = new Set((req.user.blockedUsers || []).map(String));
  (await User.find({ blockedUsers: req.user._id }).select("_id").lean()).forEach((user) => hiddenIds.add(String(user._id)));
  res.json({ success: true, data: people.filter((person) => !acceptedIds.has(String(person._id)) && !hiddenIds.has(String(person._id))).map((person) => ({ _id: person._id, fullName: person.fullName, avatar: person.avatar, followRequested: outgoingIds.has(String(person._id)), requestReceived: incomingIds.has(String(person._id)), followersCount: person.following?.length || 0 })) });
}));
app.get("/user/get-messages/:friendId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.friendId)) return fail(res, 400, "Invalid conversation.");
  const friend = await User.exists({ _id: req.params.friendId }); if (!friend) return fail(res, 404, "Person not found.");
  await requireConnection(req.user._id, req.params.friendId);
  const messages = await Message.find({ $or: [{ senderId: req.user._id, receiverId: req.params.friendId }, { senderId: req.params.friendId, receiverId: req.user._id }] }).sort({ createdAt: 1 }).populate("replyTo", "message senderId mediaType").lean();
  res.json({ success: true, data: messages });
}));
app.post("/user/send-message", requireAuth, asyncRoute(async (req, res) => {
  const { receiverID, message, replyTo } = req.body;
  if (!mongoose.isValidObjectId(receiverID) || !message?.trim()) return fail(res, 400, "Choose a person and write a message first.");
  if (String(receiverID) === String(req.user._id)) return fail(res, 400, "You can’t message yourself.");
  if (!await User.exists({ _id: receiverID })) return fail(res, 404, "Person not found.");
  await requireConnection(req.user._id, receiverID);
  if (replyTo && !await Message.exists({ _id: replyTo, $or: [{ senderId: req.user._id, receiverId: receiverID }, { senderId: receiverID, receiverId: req.user._id }] })) return fail(res, 400, "Choose a message from this conversation to reply to.");
  const saved = await Message.create({ senderId: req.user._id, receiverId: receiverID, message: message.trim(), ...(replyTo ? { replyTo } : {}) });
  await createNotification({ userId: receiverID, actorId: req.user._id, type: "message", text: `${req.user.fullName} sent you a message.`, meta: { messageId: String(saved._id) } }).catch((error) => console.error("Message notification failed", error.message));
  res.status(201).json({ success: true, data: saved });
}));
app.patch("/user/messages/:messageId/reaction", requireAuth, asyncRoute(async (req, res) => {
  const emoji = String(req.body.emoji || "");
  if (!mongoose.isValidObjectId(req.params.messageId) || !["❤️", "😂", "👍", "😮", "😢"].includes(emoji)) return fail(res, 400, "Choose a valid reaction.");
  const message = await Message.findOne({ _id: req.params.messageId, $or: [{ senderId: req.user._id }, { receiverId: req.user._id }] });
  if (!message) return fail(res, 404, "Message not found.");
  const otherId = String(message.senderId) === String(req.user._id) ? message.receiverId : message.senderId;
  await requireConnection(req.user._id, otherId);
  const existing = message.reactions.find((reaction) => String(reaction.userId) === String(req.user._id));
  if (existing?.emoji === emoji) message.reactions = message.reactions.filter((reaction) => String(reaction.userId) !== String(req.user._id));
  else if (existing) existing.emoji = emoji;
  else message.reactions.push({ userId: req.user._id, emoji });
  await message.save();
  const payload = message.toObject(); io.to(String(message.senderId)).emit("message:update", payload); io.to(String(message.receiverId)).emit("message:update", payload);
  res.json({ success: true, data: payload });
}));
app.patch("/user/messages/:messageId/pin", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.messageId) || typeof req.body.pinned !== "boolean") return fail(res, 400, "Choose whether to pin this message.");
  const message = await Message.findOne({ _id: req.params.messageId, $or: [{ senderId: req.user._id }, { receiverId: req.user._id }] });
  if (!message) return fail(res, 404, "Message not found.");
  const otherId = String(message.senderId) === String(req.user._id) ? message.receiverId : message.senderId;
  await requireConnection(req.user._id, otherId);
  if (req.body.pinned) message.pinnedBy.addToSet(req.user._id); else message.pinnedBy.pull(req.user._id);
  await message.save();
  const payload = message.toObject(); io.to(String(message.senderId)).emit("message:update", payload); io.to(String(message.receiverId)).emit("message:update", payload);
  res.json({ success: true, data: payload });
}));
app.post("/user/send-media", requireAuth, upload.single("media"), asyncRoute(async (req, res) => {
  if (!req.file) return fail(res, 400, "Choose an image or video under 50 MB.");
  if (!mongoose.isValidObjectId(req.body.receiverID) || !await User.exists({ _id: req.body.receiverID })) return fail(res, 400, "Choose a valid person to share with.");
  await requireConnection(req.user._id, req.body.receiverID);
  if (req.body.replyTo && !await Message.exists({ _id: req.body.replyTo, $or: [{ senderId: req.user._id, receiverId: req.body.receiverID }, { senderId: req.body.receiverID, receiverId: req.user._id }] })) return fail(res, 400, "Choose a message from this conversation to reply to.");
  const mediaId = new mongoose.Types.ObjectId();
  const mediaUpload = mediaBucket().openUploadStreamWithId(mediaId, req.file.originalname, { contentType: req.file.mimetype });
  await pipeline(Readable.from(req.file.buffer), mediaUpload);
  const saved = await Message.create({ senderId: req.user._id, receiverId: req.body.receiverID, message: req.body.caption?.trim() || "", ...(req.body.replyTo ? { replyTo: req.body.replyTo } : {}), mediaUrl: `/user/media/${mediaId}`, mediaType: req.file.mimetype, fileName: req.file.originalname });
  await createNotification({ userId: req.body.receiverID, actorId: req.user._id, type: "message", text: `${req.user.fullName} shared a photo or video with you.`, meta: { messageId: String(saved._id) } }).catch((error) => console.error("Media notification failed", error.message));
  res.status(201).json({ success: true, data: saved });
}));
app.post("/user/read-messages/:friendId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.friendId)) return fail(res, 400, "Invalid conversation.");
  await requireConnection(req.user._id, req.params.friendId);
  const unread = await Message.find({ senderId: req.params.friendId, receiverId: req.user._id, readAt: { $exists: false } }).select("_id").lean();
  if (!unread.length) return res.json({ success: true, data: { updated: 0 } });
  const readAt = new Date(); const ids = unread.map((message) => message._id);
  await Message.updateMany({ _id: { $in: ids }, readAt: { $exists: false } }, { $set: { deliveredAt: readAt, readAt } });
  for (const _id of ids) io.to(String(req.params.friendId)).emit("message:status", { _id: String(_id), deliveredAt: readAt, readAt });
  res.json({ success: true, data: { updated: ids.length } });
}));
app.get("/user/media/:mediaId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.mediaId)) return fail(res, 400, "Invalid media link.");
  const mediaUrl = `/user/media/${req.params.mediaId}`;
  const message = await Message.findOne({ mediaUrl, $or: [{ senderId: req.user._id }, { receiverId: req.user._id }] }).select("senderId receiverId").lean();
  if (!message) return fail(res, 404, "Media not found.");
  const otherPerson = String(message.senderId) === String(req.user._id) ? message.receiverId : message.senderId;
  await requireConnection(req.user._id, otherPerson);
  const fileId = new mongoose.Types.ObjectId(req.params.mediaId);
  const file = await mediaBucket().find({ _id: fileId }).next();
  if (!file) return fail(res, 404, "Media not found.");
  res.set({ "Content-Type": file.contentType || "application/octet-stream", "Content-Length": file.length, "Cache-Control": "private, no-store" });
  mediaBucket().openDownloadStream(fileId).on("error", () => { if (!res.headersSent) res.status(404).end(); }).pipe(res);
}));
app.get("/stories", requireAuth, asyncRoute(async (req, res) => {
  const stories = await Story.find({ expiresAt: { $gt: new Date() }, $or: [{ userId: req.user._id }, { shareWith: req.user._id }] }).populate("userId", "fullName avatar").sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: stories });
}));
app.post("/stories", requireAuth, asyncRoute(async (req, res) => {
  const text = req.body.text?.trim();
  const musicUrl = req.body.musicUrl?.trim() || "";
  const shareWith = req.body.shareWith;
  const theme = ["peach", "lavender", "ocean", "sunset"].includes(req.body.theme) ? req.body.theme : "peach";
  if (!text || text.length > 500) return fail(res, 400, "Write a story under 500 characters.");
  if (!mongoose.isValidObjectId(shareWith) || String(shareWith) === String(req.user._id) || !await User.exists({ _id: shareWith })) return fail(res, 400, "Choose your partner before sharing a story.");
  await requireConnection(req.user._id, shareWith);
  if (musicUrl && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be|open\.spotify\.com)\//i.test(musicUrl)) return fail(res, 400, "Use a YouTube or Spotify link for story music.");
  const story = await Story.create({ userId: req.user._id, shareWith, text, musicUrl, theme, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });
  res.status(201).json({ success: true, data: await story.populate("userId", "fullName avatar") });
}));
const memoryEmbedding = async (text) => {
  if (!process.env.OPENAI_API_KEY) return null;
  const response = await fetch("https://api.openai.com/v1/embeddings", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.MEMORY_EMBEDDING_MODEL || "text-embedding-3-small", input: text.slice(0, 5000) }) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || "Could not create a memory embedding.");
  return payload.data?.[0]?.embedding || null;
};
const memoryEmbeddings = async (texts) => {
  if (!process.env.OPENAI_API_KEY || !texts.length) return [];
  const response = await fetch("https://api.openai.com/v1/embeddings", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.MEMORY_EMBEDDING_MODEL || "text-embedding-3-small", input: texts.map((text) => text.slice(0, 5000)) }) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || "Could not create memory embeddings.");
  return (payload.data || []).sort((a, b) => a.index - b.index).map((item) => item.embedding);
};
const tokens = (value) => (value.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
const overlapScore = (question, text) => {
  const query = new Set(tokens(question)); const words = tokens(text);
  if (!query.size || !words.length) return 0;
  const frequencies = new Map(); for (const word of words) frequencies.set(word, (frequencies.get(word) || 0) + 1);
  return [...query].reduce((score, word) => score + Math.min(frequencies.get(word) || 0, 3) / Math.sqrt(words.length), 0);
};
const cosineSimilarity = (a, b) => { let dot = 0, aNorm = 0, bNorm = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) { dot += a[i] * b[i]; aNorm += a[i] * a[i]; bNorm += b[i] * b[i]; } return aNorm && bNorm ? dot / Math.sqrt(aNorm * bNorm) : 0; };
const memorySources = async (userId) => {
  const [notes, saved] = await Promise.all([StudyNote.find({ userId }).lean(), MemoryItem.find({ userId }).lean()]);
  const indexedNotes = new Map(saved.filter((item) => item.sourceType === "note").map((item) => [item.sourceId, item]));
  return [...notes.map((note) => { const indexed = indexedNotes.get(String(note._id)); return { sourceId: String(note._id), sourceType: "note", title: note.title, text: note.text, embedding: indexed?.embedding, createdAt: note.createdAt }; }), ...saved.filter((item) => item.sourceType !== "note").map((item) => ({ sourceId: item.sourceId, sourceType: item.sourceType, title: item.title || "Saved chat memory", text: item.text, embedding: item.embedding, createdAt: item.createdAt }))];
};
app.get("/memory/settings", requireAuth, (req, res) => res.json({ success: true, data: { enabled: Boolean(req.user.memoryEnabled), aiAvailable: Boolean(process.env.OPENAI_API_KEY) } }));
app.patch("/memory/settings", requireAuth, asyncRoute(async (req, res) => {
  if (typeof req.body.enabled !== "boolean") return fail(res, 400, "Choose whether Mingo Memory is on or off.");
  req.user.memoryEnabled = req.body.enabled; await req.user.save();
  if (req.user.memoryEnabled && process.env.OPENAI_API_KEY) {
    try {
      const notes = await StudyNote.find({ userId: req.user._id }).lean();
      for (let start = 0; start < notes.length; start += 64) {
        const batch = notes.slice(start, start + 64); const embeddings = await memoryEmbeddings(batch.map((note) => `${note.title}\n${note.text}`));
        await Promise.all(batch.map((note, index) => MemoryItem.updateOne({ userId: req.user._id, sourceType: "note", sourceId: String(note._id) }, { $set: { title: note.title, text: note.text, embedding: embeddings[index] } }, { upsert: true })));
      }
    } catch (error) { console.error("Existing note embedding failed", error.message); }
  }
  res.json({ success: true, data: { enabled: req.user.memoryEnabled, aiAvailable: Boolean(process.env.OPENAI_API_KEY) } });
}));
app.get("/memory/notes", requireAuth, asyncRoute(async (req, res) => {
  const notes = await StudyNote.find({ userId: req.user._id }).sort({ updatedAt: -1 }).lean();
  res.json({ success: true, data: notes });
}));
app.post("/memory/notes", requireAuth, asyncRoute(async (req, res) => {
  const title = req.body.title?.trim(); const text = req.body.text?.trim();
  if (!title || title.length > 120 || !text || text.length > 5000) return fail(res, 400, "Add a title and note under 5,000 characters.");
  const note = await StudyNote.create({ userId: req.user._id, title, text });
  if (req.user.memoryEnabled) {
    try { await MemoryItem.updateOne({ userId: req.user._id, sourceType: "note", sourceId: String(note._id) }, { $set: { title, text, embedding: await memoryEmbedding(`${title}\n${text}`) } }, { upsert: true }); }
    catch (error) { console.error("Note embedding failed", error.message); }
  }
  res.status(201).json({ success: true, data: note });
}));
app.delete("/memory/notes/:noteId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.noteId)) return fail(res, 400, "Invalid note.");
  await StudyNote.deleteOne({ _id: req.params.noteId, userId: req.user._id });
  await MemoryItem.deleteOne({ userId: req.user._id, sourceType: "note", sourceId: req.params.noteId });
  res.json({ success: true });
}));
app.post("/memory/items", requireAuth, asyncRoute(async (req, res) => {
  if (!req.user.memoryEnabled) return fail(res, 403, "Turn on Mingo Memory before saving a memory.");
  const { sourceId, title = "" } = req.body;
  if (!mongoose.isValidObjectId(sourceId)) return fail(res, 400, "This message cannot be saved as a memory.");
  const message = await Message.findOne({ _id: sourceId, senderId: req.user._id, message: { $ne: "" } }).lean();
  if (!message) return fail(res, 404, "Only your own text messages can be saved to your private memory.");
  let embedding = null; try { embedding = await memoryEmbedding(message.message); } catch (error) { console.error("Memory embedding failed", error.message); }
  const item = await MemoryItem.findOneAndUpdate({ userId: req.user._id, sourceType: "message", sourceId: String(message._id) }, { $set: { title: typeof title === "string" ? title.slice(0, 120) : "", text: message.message, embedding } }, { upsert: true, new: true });
  res.status(201).json({ success: true, data: { _id: item._id, sourceType: item.sourceType, sourceId: item.sourceId, title: item.title, text: item.text, createdAt: item.createdAt } });
}));
app.get("/memory/items", requireAuth, asyncRoute(async (req, res) => {
  const items = await MemoryItem.find({ userId: req.user._id }).sort({ updatedAt: -1 }).select("sourceType sourceId title text createdAt updatedAt").lean();
  res.json({ success: true, data: items });
}));
app.delete("/memory/items/:itemId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.itemId)) return fail(res, 400, "Invalid memory.");
  await MemoryItem.deleteOne({ _id: req.params.itemId, userId: req.user._id });
  res.json({ success: true });
}));
app.post("/memory/ask", requireAuth, asyncRoute(async (req, res) => {
  if (!req.user.memoryEnabled) return fail(res, 403, "Turn on Mingo Memory before asking about saved memories.");
  const question = req.body.question?.trim();
  if (!question || question.length > 1000) return fail(res, 400, "Ask a question under 1,000 characters.");
  const sources = await memorySources(req.user._id);
  if (!sources.length) return res.json({ success: true, data: { answer: "Your private memory is empty so far. Save one of your messages or add a study note, then ask me again.", sources: [], method: "empty" } });
  let queryEmbedding = null;
  try { queryEmbedding = await memoryEmbedding(question); } catch (error) { console.error("Question embedding failed", error.message); }
  const ranked = sources.map((source) => ({ ...source, score: queryEmbedding ? (source.embedding?.length === queryEmbedding.length ? cosineSimilarity(queryEmbedding, source.embedding) : 0) : overlapScore(question, `${source.title} ${source.text}`) }))
    .sort((a, b) => b.score - a.score).slice(0, 5);
  const hits = ranked.filter((source) => source.score > 0.08);
  if (!hits.length) return res.json({ success: true, data: { answer: "I couldn't find a saved note or memory that answers that. Try different words or save the detail first.", sources: [], method: queryEmbedding ? "semantic" : "keyword" } });
  let answer = hits.map((source, index) => `${index + 1}. ${source.title}: ${source.text.slice(0, 420)}`).join("\n\n");
  let answeredBy = "retrieval";
  if (process.env.OPENAI_API_KEY) {
    try {
      const response = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions: "Answer the user's question only from the private memory snippets provided. If they do not contain the answer, say you could not find it. Never invent details. Be concise and write in the user's language when clear.", input: `Question: ${question}\n\nPrivate memory snippets:\n${hits.map((source, index) => `[${index + 1}] ${source.title} (${new Date(source.createdAt).toLocaleDateString()}): ${source.text}`).join("\n\n")}`, max_output_tokens: 400 }) });
      const payload = await response.json().catch(() => ({}));
      const generated = payload.output?.flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("\n").trim();
      if (response.ok && generated) { answer = generated; answeredBy = "ai"; }
      else console.error("Memory answer generation failed", payload.error?.message || response.status);
    } catch (error) { console.error("Memory answer request failed", error.message); }
  }
  res.json({ success: true, data: { answer, answeredBy, method: queryEmbedding ? "semantic" : "keyword", sources: hits.map(({ sourceId, sourceType, title, text, createdAt, score }) => ({ sourceId, sourceType, title, snippet: text.slice(0, 240), createdAt, score })) } });
}));
app.post("/memory/compare", requireAuth, asyncRoute(async (req, res) => {
  if (!req.user.memoryEnabled) return fail(res, 403, "Turn on Mingo Memory to compare search results.");
  const question = req.body.question?.trim();
  if (!question || question.length > 1000) return fail(res, 400, "Enter a question under 1,000 characters.");
  const sources = await memorySources(req.user._id); let vector = null;
  try { vector = await memoryEmbedding(question); } catch (error) { console.error("Comparison embedding failed", error.message); }
  const rank = (score) => sources.map((source) => ({ title: source.title, sourceType: source.sourceType, score: score(source) })).sort((a, b) => b.score - a.score).slice(0, 5);
  res.json({ success: true, data: { semantic: vector ? rank((source) => source.embedding?.length === vector.length ? cosineSimilarity(vector, source.embedding) : 0) : null, keyword: rank((source) => overlapScore(question, `${source.title} ${source.text}`)), semanticAvailable: Boolean(vector) } });
}));
app.post("/study/ask", requireAuth, asyncRoute(async (req, res) => {
  if (!process.env.OPENAI_API_KEY) return fail(res, 503, "Study AI is not connected yet. Add OPENAI_API_KEY in Render environment variables.");
  const question = req.body.question?.trim();
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-8) : [];
  if (!question || question.length > 4000) return fail(res, 400, "Enter a question under 4,000 characters.");
  const notes = await StudyNote.find({ userId: req.user._id }).sort({ updatedAt: -1 }).limit(8).lean();
  const noteContext = notes.length ? `\n\nThe user’s own saved study notes (use them when relevant):\n${notes.map((note, index) => `[${index + 1}] ${note.title}: ${note.text}`).join("\n\n").slice(0, 18000)}` : "";
  const input = [...history.filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string").map(({ role, content }) => ({ role, content: content.slice(0, 4000) })), { role: "user", content: `${question}${noteContext}` }];
  let result;
  try {
    result = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions: "You are Mingo Study Buddy. Explain clearly for a student, use simple steps, help create revision notes and quizzes. Do not invent sources. Be supportive and concise.", input, max_output_tokens: 800 }) });
  } catch (error) {
    console.error("Study assistant network request failed", error.message);
    return fail(res, 502, "Could not connect to the AI service. Try again in a moment.");
  }
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) {
    console.error("Study assistant request failed", payload.error?.message || result.status);
    if (result.status === 401 || result.status === 429) {
      const rankedNotes = notes.map((note) => ({ ...note, score: overlapScore(question, `${note.title} ${note.text}`) })).sort((a, b) => b.score - a.score).filter((note) => note.score > 0.08).slice(0, 3);
      const issue = result.status === 401 ? "The AI key needs attention." : "The AI service is temporarily unavailable or out of API credits.";
      const answer = rankedNotes.length
        ? `${issue} Here are the closest matches from your private saved notes:\n\n${rankedNotes.map((note, index) => `${index + 1}. ${note.title}\n${note.text.slice(0, 700)}`).join("\n\n")}\n\nTry asking again after the AI connection is available.`
        : `${issue} I couldn't find a relevant saved note for this question. Check the API account’s usage and credits, or add a note here and ask me about it.`;
      return res.json({ success: true, data: { answer, fallback: true } });
    }
    if (result.status === 400 && /model/i.test(payload.error?.message || "")) return fail(res, 503, "The configured AI model is unavailable. Check OPENAI_MODEL in Render → Environment.");
    return fail(res, 502, "Study AI could not answer right now. Check the AI setup and try again.");
  }
  const answer = payload.output?.flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("\n").trim();
  res.json({ success: true, data: { answer: answer || "I couldn't form an answer just now. Try asking another way." } });
}));
app.post("/study/quiz", requireAuth, asyncRoute(async (req, res) => {
  if (!process.env.OPENAI_API_KEY) return fail(res, 503, "Study AI is not connected yet. Add OPENAI_API_KEY in Render environment variables.");
  if (!mongoose.isValidObjectId(req.body.noteId)) return fail(res, 400, "Choose one of your saved notes first.");
  const note = await StudyNote.findOne({ _id: req.body.noteId, userId: req.user._id }).lean();
  if (!note) return fail(res, 404, "That private study note was not found.");
  let result;
  try {
    result = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions: "Create exactly five multiple choice revision questions based only on the student's note. Return a JSON object with a questions array. Each question has question (string), options (array of exactly four strings), answerIndex (integer 0-3), and explanation (string). Avoid trick questions and make distractors plausible. Do not include any text outside JSON.", input: `Note title: ${note.title}\n\nNote content:\n${note.text}`, text: { format: { type: "json_object" } }, max_output_tokens: 1000 }) });
  } catch (error) { console.error("Study quiz request failed", error.message); return fail(res, 502, "Could not connect to the quiz service. Try again shortly."); }
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) { console.error("Study quiz generation failed", payload.error?.message || result.status); return fail(res, result.status === 401 || result.status === 429 ? 503 : 502, "Quiz generation is unavailable. Check the AI key and API credits, then try again."); }
  const raw = payload.output?.flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("\n").trim();
  let questions;
  try { questions = JSON.parse(raw || "{}").questions; } catch { questions = null; }
  if (!Array.isArray(questions) || questions.length !== 5 || questions.some((item) => typeof item.question !== "string" || !Array.isArray(item.options) || item.options.length !== 4 || !Number.isInteger(item.answerIndex) || item.answerIndex < 0 || item.answerIndex > 3)) return fail(res, 502, "The quiz could not be formatted. Try generating it once more.");
  res.json({ success: true, data: { noteId: String(note._id), noteTitle: note.title, questions } });
}));
app.get("/study/status", requireAuth, (_req, res) => res.json({ success: true, data: { enabled: Boolean(process.env.OPENAI_API_KEY) } }));

// In production, serve the built React app from this same origin. This keeps
// API requests, Socket.IO, and the login cookie on one public address.
const clientDist = path.resolve(__dirname, "../client/dist");
if (process.env.NODE_ENV === "production") {
  app.use(express.static(clientDist, { immutable: true, maxAge: "1y", setHeaders: (res, filePath) => { if (["index.html", "sw.js"].includes(path.basename(filePath))) res.setHeader("Cache-Control", "no-cache"); } }));
  app.use((req, res, next) => {
    if (req.method === "GET" && req.accepts("html") && fs.existsSync(path.join(clientDist, "index.html"))) {
      res.setHeader("Cache-Control", "no-cache");
      return res.sendFile(path.join(clientDist, "index.html"));
    }
    next();
  });
}

io.on("connection", (socket) => {
  const relayToFriend = (to, eventName, payload) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to)) return;
    areConnected(socket.data.userId, to).then((connected) => {
      if (connected) io.to(String(to)).emit(eventName, { ...payload, from: socket.data.userId });
    }).catch((error) => console.error("Live event authorization failed", error.message));
  };
  socket.on("OmBhramyaNamah", (userId) => {
    if (!mongoose.isValidObjectId(userId) || String(userId) !== socket.data.authenticatedUserId) return;
    if (socket.data.joined && socket.data.userId === String(userId)) return;
    leavePresence(socket);
    const id = String(userId);
    socket.data.userId = id;
    socket.data.joined = true;
    socket.join(id);
    const count = onlineSockets.get(id) || 0;
    onlineSockets.set(id, count + 1);
    if (count === 0) io.emit("presence:update", { userId: id, online: true, lastSeen: null });
  });
  socket.on("OmNamahShivay", (userId) => { if (String(userId) === socket.data.userId) leavePresence(socket, userId); });
  socket.on("send", async (payload) => {
    try {
      if (!socket.data.userId || !payload?._id) return;
      const message = await Message.findById(payload._id).lean();
      if (!message || String(message.senderId) !== socket.data.userId) return;
      if (io.sockets.adapter.rooms.get(String(message.receiverId))?.size) {
        const deliveredAt = message.deliveredAt || new Date();
        if (!message.deliveredAt) await Message.updateOne({ _id: message._id, deliveredAt: { $exists: false } }, { $set: { deliveredAt } });
        const delivered = { ...message, deliveredAt };
        io.to(String(message.receiverId)).emit("receive", delivered);
        io.to(String(message.senderId)).emit("message:status", { _id: String(message._id), deliveredAt, readAt: message.readAt || null });
      }
    } catch (error) { console.error("Socket delivery failed", error.message); }
  });
  socket.on("call:offer", ({ to, offer, callType } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to) || !offer?.sdp) return;
    areConnected(socket.data.userId, to).then((connected) => {
      if (!connected) return socket.emit("call:unavailable");
      const room = io.sockets.adapter.rooms.get(String(to));
      if (!room?.size) return socket.emit("call:unavailable");
      io.to(String(to)).emit("call:incoming", { from: socket.data.userId, offer, callType: callType === "video" ? "video" : "audio" });
      createNotification({ userId: to, actorId: socket.data.userId, type: "call", text: `Incoming ${callType === "video" ? "video" : "voice"} call.`, meta: { callType: callType === "video" ? "video" : "audio" } }).catch((error) => console.error("Call notification failed", error.message));
    }).catch((error) => console.error("Call authorization failed", error.message));
  });
  socket.on("call:answer", ({ to, answer } = {}) => { if (answer?.sdp) relayToFriend(to, "call:answer", { answer }); });
  socket.on("call:ice", ({ to, candidate } = {}) => { if (candidate) relayToFriend(to, "call:ice", { candidate }); });
  socket.on("call:reject", ({ to } = {}) => relayToFriend(to, "call:rejected", {}));
  socket.on("call:end", ({ to } = {}) => relayToFriend(to, "call:ended", {}));
  socket.on("call:busy", ({ to } = {}) => relayToFriend(to, "call:busy", {}));
  socket.on("music:sync", (payload = {}) => {
    const { to, ...event } = payload;
    relayToFriend(to, "music:sync", event);
  });
  socket.on("music-room:create", async (callback) => {
    if (typeof callback !== "function") return;
    const userId = socket.data.userId || socket.data.authenticatedUserId;
    if (!userId) return callback({ success: false, message: "Please reconnect to Mingo and try again." });
    socket.data.userId = userId;
    try {
      const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
      let code; let created = false;
      for (let attempt = 0; attempt < 8 && !created; attempt += 1) {
        code = String(randomInt(100000, 1000000));
        try { await ListeningRoom.create({ code, owner: userId, expiresAt }); created = true; }
        catch (error) { if (error?.code !== 11000) throw error; }
      }
      if (!created) return callback({ success: false, message: "Couldn’t reserve a listening room code. Please try again." });
      const room = `music-room:${code}`; listeningRooms.set(code, { owner: userId, track: null, action: "pause", time: 0 });
      socket.join(room); callback({ success: true, code, count: 1 });
      setTimeout(() => { listeningRooms.delete(code); io.in(room).socketsLeave(room); }, 12 * 60 * 60 * 1000).unref?.();
    } catch (error) { console.error("Listening room creation failed", error.message); callback({ success: false, message: error?.code === 11000 ? "That code was just taken. Try creating a new room." : "Couldn’t create the room. Try again." }); }
  });
  socket.on("music-room:join", async ({ code } = {}, callback) => {
    const normalized = String(code || "");
    if (typeof callback !== "function") return;
    const userId = socket.data.userId || socket.data.authenticatedUserId;
    if (!userId) return callback({ success: false, message: "Please reconnect to Mingo and try again." });
    socket.data.userId = userId;
    if (!/^\d{6}$/.test(normalized)) return callback({ success: false, message: "Enter the complete 6-digit room code." });
    try {
      let state = listeningRooms.get(normalized);
      if (!state) {
        const savedRoom = await ListeningRoom.findOne({ code: normalized, expiresAt: { $gt: new Date() } }).lean();
        if (savedRoom) { state = { owner: String(savedRoom.owner), track: savedRoom.track, action: savedRoom.action, time: savedRoom.time }; listeningRooms.set(normalized, state); }
      }
      if (!state) return callback({ success: false, message: "That listening room code is invalid or expired." });
      const room = `music-room:${normalized}`; socket.join(room);
      if (state.track) socket.emit("music-room:sync", { ...state, action: "load", code: normalized });
      const count = io.sockets.adapter.rooms.get(room)?.size || 1;
      callback({ success: true, code: normalized, count });
      io.to(room).emit("music-room:presence", { code: normalized, count });
    } catch (error) { console.error("Listening room join failed", error.message); callback({ success: false, message: "Couldn’t join that room. Please retry." }); }
  });
  socket.on("music-room:leave", ({ code } = {}) => {
    const normalized = String(code || "").replace(/\D/g, "").slice(0, 6); const room = `music-room:${normalized}`;
    if (!socket.data.userId || !socket.rooms.has(room)) return;
    socket.leave(room);
    io.to(room).emit("music-room:presence", { code: normalized, count: io.sockets.adapter.rooms.get(room)?.size || 0 });
  });
  socket.on("music-room:sync", (payload = {}) => {
    const code = String(payload.code || "").replace(/\D/g, "").slice(0, 6); const room = `music-room:${code}`;
    if (!socket.data.userId || !listeningRooms.has(code) || !socket.rooms.has(room)) return;
    const { code: _code, ...event } = payload;
    const state = listeningRooms.get(code);
    if (event.action === "load" && /^[\w-]{11}$/.test(String(event.track?.videoId || ""))) state.track = event.track;
    if (["play", "pause", "seek"].includes(event.action)) { if (event.action !== "seek") state.action = event.action; state.time = Math.max(0, Number(event.time) || 0); }
    ListeningRoom.updateOne({ code }, { $set: { track: state.track, action: state.action, time: state.time } }).catch((error) => console.error("Listening room sync save failed", error.message));
    io.to(room).except(socket.id).emit("music-room:sync", { ...event, code, from: socket.data.userId });
  });
  socket.on("disconnecting", () => {
    for (const room of socket.rooms) {
      if (!room.startsWith("music-room:")) continue;
      const code = room.slice("music-room:".length); const count = Math.max(0, (io.sockets.adapter.rooms.get(room)?.size || 1) - 1);
      io.to(room).except(socket.id).emit("music-room:presence", { code, count });
    }
  });
  socket.on("disconnect", () => leavePresence(socket));
});
app.use((error, _req, res, _next) => { console.error(error); if (error instanceof multer.MulterError) return fail(res, 400, error.code === "LIMIT_FILE_SIZE" ? "Files must be smaller than 50 MB." : "The upload could not be processed."); res.status(error.status || 500).json({ success: false, message: error.status ? error.message : "Something went wrong. Please try again." }); });

const port = Number(process.env.PORT) || 4500;
server.listen(port, () => console.log(`Mingo API listening on ${port}`));

const sleep = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
const connectMongo = async () => {
  let attempt = 0;
  while (mongoose.connection.readyState !== 1) {
    try {
      if (!process.env.MONGO_URL) throw new Error("MONGO_URL is not configured.");
      await mongoose.connect(process.env.MONGO_URL, { serverSelectionTimeoutMS: 10000 });
      console.log("MongoDB connected.");
    } catch (error) {
      attempt += 1;
      const delay = Math.min(15000, 1000 * (2 ** Math.min(attempt - 1, 4)));
      console.error(`MongoDB is not ready (attempt ${attempt}); retrying in ${delay} ms.`, error.message);
      await sleep(delay);
    }
  }
};
connectMongo().catch((error) => console.error("MongoDB reconnect loop stopped unexpectedly.", error));
