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
const User = mongoose.models.User || mongoose.model("User", userSchema);
const Message = mongoose.models.Message || mongoose.model("Message", messageSchema);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)) });
const mediaBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "media" });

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
  const allUsers = await User.find().select("fullName email avatar").lean();
  const ordered = allUsers
    .filter((person) => String(person._id) !== String(req.user._id))
    .map((person) => ({ ...person, lastMessage: null }))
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

const onlineSockets = new Map();
io.on("connection", (socket) => {
  socket.on("OmBhramyaNamah", (userId) => { if (!mongoose.isValidObjectId(userId)) return; socket.data.userId = String(userId); socket.join(String(userId)); onlineSockets.set(String(userId), (onlineSockets.get(String(userId)) || 0) + 1); });
  socket.on("OmNamahShivay", (userId) => { const id = String(userId); const count = Math.max(0, (onlineSockets.get(id) || 1) - 1); count ? onlineSockets.set(id, count) : onlineSockets.delete(id); socket.leave(id); });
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
  socket.on("disconnect", () => { const id = socket.data.userId; if (!id) return; const count = Math.max(0, (onlineSockets.get(id) || 1) - 1); count ? onlineSockets.set(id, count) : onlineSockets.delete(id); });
});
app.use((error, _req, res, _next) => { console.error(error); if (error instanceof multer.MulterError) return fail(res, 400, error.code === "LIMIT_FILE_SIZE" ? "Files must be smaller than 50 MB." : "The upload could not be processed."); res.status(500).json({ success: false, message: "Something went wrong. Please try again." }); });

const port = Number(process.env.PORT) || 4500;
mongoose.connect(process.env.MONGO_URL).then(() => server.listen(port, () => console.log(`Mingo API listening on ${port}`))).catch((error) => { console.error("MongoDB connection failed. Check MONGO_URL in server/.env", error.message); process.exitCode = 1; });
