import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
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
}, { timestamps: true });
const messageSchema = new mongoose.Schema({
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, default: "" }, mediaUrl: String, mediaType: String, fileName: String,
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
const User = mongoose.models.User || mongoose.model("User", userSchema);
const Message = mongoose.models.Message || mongoose.model("Message", messageSchema);
const Story = mongoose.models.Story || mongoose.model("Story", storySchema);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)) });
const mediaBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "media" });
const onlineSockets = new Map();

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

app.get("/api/health", (_req, res) => res.json({ name: "Mingo API", status: "ok" }));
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

app.get("/user/allusers", requireAuth, asyncRoute(async (req, res) => {
  const allUsers = await User.find().select("fullName email avatar lastSeen").lean();
  const ordered = allUsers
    .filter((person) => String(person._id) !== String(req.user._id))
    .map((person) => ({ ...person, online: (onlineSockets.get(String(person._id)) || 0) > 0, lastSeen: (onlineSockets.get(String(person._id)) || 0) > 0 ? null : person.lastSeen, lastMessage: null }))
    .sort((a, b) => String(a.fullName || "").localeCompare(String(b.fullName || "")));
  res.json({ success: true, data: ordered });
}));
app.get("/user/get-messages/:friendId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.friendId)) return fail(res, 400, "Invalid conversation.");
  const friend = await User.exists({ _id: req.params.friendId }); if (!friend) return fail(res, 404, "Person not found.");
  const messages = await Message.find({ $or: [{ senderId: req.user._id, receiverId: req.params.friendId }, { senderId: req.params.friendId, receiverId: req.user._id }] }).sort({ createdAt: 1 }).lean();
  res.json({ success: true, data: messages });
}));
app.post("/user/send-message", requireAuth, asyncRoute(async (req, res) => {
  const { receiverID, message } = req.body;
  if (!mongoose.isValidObjectId(receiverID) || !message?.trim()) return fail(res, 400, "Choose a person and write a message first.");
  if (String(receiverID) === String(req.user._id)) return fail(res, 400, "You can’t message yourself.");
  if (!await User.exists({ _id: receiverID })) return fail(res, 404, "Person not found.");
  const saved = await Message.create({ senderId: req.user._id, receiverId: receiverID, message: message.trim() });
  res.status(201).json({ success: true, data: saved });
}));
app.post("/user/send-media", requireAuth, upload.single("media"), asyncRoute(async (req, res) => {
  if (!req.file) return fail(res, 400, "Choose an image or video under 50 MB.");
  if (!mongoose.isValidObjectId(req.body.receiverID) || !await User.exists({ _id: req.body.receiverID })) return fail(res, 400, "Choose a valid person to share with.");
  const mediaId = new mongoose.Types.ObjectId();
  const mediaUpload = mediaBucket().openUploadStreamWithId(mediaId, req.file.originalname, { contentType: req.file.mimetype });
  await pipeline(Readable.from(req.file.buffer), mediaUpload);
  const saved = await Message.create({ senderId: req.user._id, receiverId: req.body.receiverID, message: req.body.caption?.trim() || "", mediaUrl: `/user/media/${mediaId}`, mediaType: req.file.mimetype, fileName: req.file.originalname });
  res.status(201).json({ success: true, data: saved });
}));
app.get("/user/media/:mediaId", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.mediaId)) return fail(res, 400, "Invalid media link.");
  const mediaUrl = `/user/media/${req.params.mediaId}`;
  const message = await Message.exists({ mediaUrl, $or: [{ senderId: req.user._id }, { receiverId: req.user._id }] });
  if (!message) return fail(res, 404, "Media not found.");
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
  if (musicUrl && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be|open\.spotify\.com)\//i.test(musicUrl)) return fail(res, 400, "Use a YouTube or Spotify link for story music.");
  const story = await Story.create({ userId: req.user._id, shareWith, text, musicUrl, theme, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });
  res.status(201).json({ success: true, data: await story.populate("userId", "fullName avatar") });
}));
app.post("/study/ask", requireAuth, asyncRoute(async (req, res) => {
  if (!process.env.OPENAI_API_KEY) return fail(res, 503, "Study AI is not connected yet. Add OPENAI_API_KEY in Render environment variables.");
  const question = req.body.question?.trim();
  const history = Array.isArray(req.body.history) ? req.body.history.slice(-8) : [];
  if (!question || question.length > 4000) return fail(res, 400, "Enter a question under 4,000 characters.");
  const input = [...history.filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string").map(({ role, content }) => ({ role, content: content.slice(0, 4000) })), { role: "user", content: question }];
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
    if (result.status === 401) return fail(res, 503, "The Study AI key is invalid. Update OPENAI_API_KEY in Render → Environment.");
    if (result.status === 429) return fail(res, 503, "The AI account has reached its limit. Check API billing and usage, then try again.");
    if (result.status === 400 && /model/i.test(payload.error?.message || "")) return fail(res, 503, "The configured AI model is unavailable. Check OPENAI_MODEL in Render → Environment.");
    return fail(res, 502, "Study AI could not answer right now. Check the AI setup and try again.");
  }
  const answer = payload.output?.flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text).join("\n").trim();
  res.json({ success: true, data: { answer: answer || "I couldn't form an answer just now. Try asking another way." } });
}));
app.get("/study/status", requireAuth, (_req, res) => res.json({ success: true, data: { enabled: Boolean(process.env.OPENAI_API_KEY) } }));

// In production, serve the built React app from this same origin. This keeps
// API requests, Socket.IO, and the login cookie on one public address.
const clientDist = path.resolve(__dirname, "../client/dist");
if (process.env.NODE_ENV === "production") {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method === "GET" && req.accepts("html") && fs.existsSync(path.join(clientDist, "index.html"))) {
      return res.sendFile(path.join(clientDist, "index.html"));
    }
    next();
  });
}

io.on("connection", (socket) => {
  socket.on("OmBhramyaNamah", (userId) => {
    if (!mongoose.isValidObjectId(userId)) return;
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
      io.to(String(message.receiverId)).emit("receive", message);
    } catch (error) { console.error("Socket delivery failed", error.message); }
  });
  socket.on("call:offer", ({ to, offer, callType } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to) || !offer?.sdp) return;
    const room = io.sockets.adapter.rooms.get(String(to));
    if (!room?.size) return socket.emit("call:unavailable");
    io.to(String(to)).emit("call:incoming", { from: socket.data.userId, offer, callType: callType === "video" ? "video" : "audio" });
  });
  socket.on("call:answer", ({ to, answer } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to) || !answer?.sdp) return;
    io.to(String(to)).emit("call:answer", { from: socket.data.userId, answer });
  });
  socket.on("call:ice", ({ to, candidate } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to) || !candidate) return;
    io.to(String(to)).emit("call:ice", { from: socket.data.userId, candidate });
  });
  socket.on("call:reject", ({ to } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to)) return;
    io.to(String(to)).emit("call:rejected", { from: socket.data.userId });
  });
  socket.on("call:end", ({ to } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to)) return;
    io.to(String(to)).emit("call:ended", { from: socket.data.userId });
  });
  socket.on("call:busy", ({ to } = {}) => {
    if (!socket.data.userId || !mongoose.isValidObjectId(to)) return;
    io.to(String(to)).emit("call:busy", { from: socket.data.userId });
  });
  socket.on("music:sync", (payload = {}) => {
    const { to, ...event } = payload;
    if (!socket.data.userId || !mongoose.isValidObjectId(to)) return;
    io.to(String(to)).emit("music:sync", { ...event, from: socket.data.userId });
  });
  socket.on("disconnect", () => leavePresence(socket));
});
app.use((error, _req, res, _next) => { console.error(error); if (error instanceof multer.MulterError) return fail(res, 400, error.code === "LIMIT_FILE_SIZE" ? "Files must be smaller than 50 MB." : "The upload could not be processed."); res.status(500).json({ success: false, message: "Something went wrong. Please try again." }); });

const port = Number(process.env.PORT) || 4500;
mongoose.connect(process.env.MONGO_URL).then(() => server.listen(port, () => console.log(`Mingo API listening on ${port}`))).catch((error) => { console.error("MongoDB connection failed. Check MONGO_URL in server/.env", error.message); process.exitCode = 1; });
