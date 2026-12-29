const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const Meeting = require("./models/Meeting");
const User = require("./models/User");
const {
  isMeetingExpired,
  isInJoinWindow,
  JOIN_EARLY_MINUTES,
} = require("./utils/meetingRoom");

// Socket.io does three jobs here:
// 1. WebRTC signalling (offer / answer / ICE) between browsers
// 2. In-meeting chat, code editor sync and join/leave notices
// 3. Host controls (lock room, remove guest, mute all)
// Video and audio go directly browser to browser (WebRTC), not via server.
function initSocket(httpServer) {
  const allowedOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];
  if (process.env.CLIENT_URL) {
    process.env.CLIENT_URL.split(",").forEach((url) => {
      if (url.trim()) allowedOrigins.push(url.trim());
    });
  }

  const io = new Server(httpServer, {
    cors: { origin: allowedOrigins, methods: ["GET", "POST"] },
  });

  // A room action is allowed only while the meeting is still
  // usable: not ended, not expired, and inside its join window.
  async function activeMeeting(code) {
    const meeting = await Meeting.findOne({ code });
    if (!meeting || meeting.endedAt || isMeetingExpired(meeting)) return null;
    if (meeting.scheduledAt && !isInJoinWindow(meeting.scheduledAt)) return null;
    return meeting;
  }

  io.on("connection", (socket) => {
    socket.on("join-meeting", async (payload) => {
      const { code, name, token, micOn, cameraOn } = payload || {};
      // Repeated join from the same connection (double click, retry):
      // do not add this user to the room a second time.
      if (
        socket.data.code &&
        socket.data.code === String(code || "").toUpperCase()
      ) {
        const sockets = await io.in(socket.data.code).fetchSockets();
        const others = sockets
          .filter((s) => s.id !== socket.id)
          .map((s) => ({
            socketId: s.id,
            name: s.data.name,
            userId: s.data.userId,
            isHost: s.data.isHost, micOn: !!s.data.micOn, cameraOn: !!s.data.cameraOn, sharing: !!s.data.sharing,
          }));
        const meeting = await Meeting.findOne({ code: socket.data.code });
        if (!meeting || meeting.endedAt) {
          return socket.emit("join-error", "This meeting has ended.");
        }
        if (isMeetingExpired(meeting)) {
          return socket.emit(
            "join-error",
            "This meeting link has expired. Please create a new meeting."
          );
        }
        if (meeting.scheduledAt && !isInJoinWindow(meeting.scheduledAt)) {
          const tooEarly =
            Date.now() <
            new Date(meeting.scheduledAt).getTime() -
              JOIN_EARLY_MINUTES * 60 * 1000;
          return socket.emit(
            "join-error",
            tooEarly
              ? "Join opens 15 minutes before the scheduled time."
              : "Join window closed. This meeting time has passed."
          );
        }
        return socket.emit("joined", {
          you: { socketId: socket.id, name: socket.data.name, isHost: socket.data.isHost },
          others,
          chat: meeting ? meeting.chat.slice(-50) : [],
          codeText: meeting ? meeting.codeText : "",
          codeLanguage: meeting ? meeting.codeLanguage : "javascript",
          isLocked: meeting ? meeting.isLocked : false,
        });
      }
      try {
        const meeting = await Meeting.findOne({ code: String(code || "").toUpperCase() });
        if (!meeting) return socket.emit("join-error", "Meeting not found. Please check the code.");
        if (meeting.endedAt) return socket.emit("join-error", "This meeting has ended.");
        if (isMeetingExpired(meeting)) {
          return socket.emit(
            "join-error",
            "This meeting link has expired. Please create a new meeting."
          );
        }
        // Scheduled room: Join opens 15 minutes before the
        // scheduled time and closes 60 minutes after it. The same
        // rule is shown in the frontend, and enforced here so a
        // direct link cannot bypass it.
        if (meeting.scheduledAt && !isInJoinWindow(meeting.scheduledAt)) {
          const tooEarly =
            Date.now() <
            new Date(meeting.scheduledAt).getTime() -
              JOIN_EARLY_MINUTES * 60 * 1000;
          return socket.emit(
            "join-error",
            tooEarly
              ? "Join opens 15 minutes before the scheduled time."
              : "Join window closed. This meeting time has passed."
          );
        }

        let userName = typeof name === "string" ? name.trim().slice(0, 40) : "";
        let userId = null;
        if (token) {
          try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await User.findById(decoded.id);
            if (user) { userName = user.name; userId = String(user._id); }
          } catch (e) { /* guest join still works with a typed name */ }
        }
        if (!userName) return socket.emit("join-error", "Please enter your name to join.");

        const isHost = userId && userId === String(meeting.host);
        if (meeting.isLocked && !isHost) {
          return socket.emit("join-error", "This meeting is locked by the host.");
        }

        // Joining a different room from the same connection first
        // leaves the old room, so notices never go to both rooms.
        if (socket.data.code && socket.data.code !== meeting.code) {
          socket.leave(socket.data.code);
          socket.to(socket.data.code).emit("user-left", {
            socketId: socket.id,
            name: socket.data.name,
          });
        }
        socket.data = { code: meeting.code, name: userName, userId, isHost: !!isHost, micOn: !!micOn, cameraOn: !!cameraOn, sharing: false };
        socket.join(meeting.code);

        // Same logged-in user joining again (second tab or refresh):
        // keep only the newest connection, so the participant list
        // never shows the same person twice.
        const sockets = await io.in(meeting.code).fetchSockets();
        if (userId) {
          sockets.forEach((s) => {
            if (s.id !== socket.id && s.data.userId === userId) {
              s.emit("replaced", "You joined this meeting from another tab, so this tab left the room.");
              s.disconnect(true);
            }
          });
        }

        const seen = new Set();
        const others = [];
        sockets.forEach((s) => {
          if (s.id === socket.id) return;
          if (userId && s.data.userId === userId) return; // old tab, removed above
          const key = s.data.userId || s.id;
          if (seen.has(key)) return;
          seen.add(key);
          others.push({ socketId: s.id, name: s.data.name, userId: s.data.userId, isHost: s.data.isHost, micOn: !!s.data.micOn, cameraOn: !!s.data.cameraOn, sharing: !!s.data.sharing });
        });

        socket.emit("joined", {
          you: { socketId: socket.id, name: userName, isHost: !!isHost },
          others,
          chat: meeting.chat.slice(-50),
          codeText: meeting.codeText,
          codeLanguage: meeting.codeLanguage,
          isLocked: meeting.isLocked,
        });
        socket.to(meeting.code).emit("user-joined", { socketId: socket.id, name: userName, userId, isHost: !!isHost, micOn: !!micOn, cameraOn: !!cameraOn });
        socket.to(meeting.code).emit("notice", userName + " joined the meeting");
      } catch (error) {
        socket.emit("join-error", "Could not join the meeting. Please try again.");
      }
    });

    // WebRTC signalling: pass the message to one other browser
    socket.on("signal", (payload) => {
      const { to, data } = payload || {};
      if (!to || !data || !socket.data.code) return;
      const target = io.sockets.sockets.get(to);
      // Signalling only inside the same meeting room.
      if (!target || target.data.code !== socket.data.code) return;
      io.to(to).emit("signal", { from: socket.id, name: socket.data.name, data });
    });

    socket.on("chat-message", async (text, ack) => {
      const clean = typeof text === "string" ? text.trim().slice(0, 1000) : "";
      if (!clean || !socket.data.code) {
        if (typeof ack === "function") ack({ ok: false });
        return;
      }
      if (!(await activeMeeting(socket.data.code))) {
        socket.emit("notice", "This meeting is no longer open, so the message was not sent.");
        if (typeof ack === "function") ack({ ok: false });
        return;
      }
      const message = { senderName: socket.data.name, text: clean, createdAt: new Date() };
      // Save chat history first (keep last 100 messages), then
      // broadcast. If the sender leaves and rejoins at once, the
      // delivered message is already in history instead of racing
      // an unfinished database update.
      try {
        const saved = await Meeting.updateOne(
          { code: socket.data.code },
          { $push: { chat: { $each: [message], $slice: -100 } } }
        );
        if (!saved.matchedCount) throw new Error("Meeting not found");
      } catch (error) {
        socket.emit("notice", "Message could not be saved. Please try again.");
        if (typeof ack === "function") ack({ ok: false });
        return;
      }
      io.in(socket.data.code).emit("chat-message", message);
      if (typeof ack === "function") ack({ ok: true });
    });

    socket.on("code-change", async (payload) => {
      const { codeText, codeLanguage } = payload || {};
      if (!socket.data.code || typeof codeText !== "string") return;
      if (!(await activeMeeting(socket.data.code))) return;
      const cleanCode = codeText.slice(0, 20000);
      const cleanLang = ["javascript", "python", "java", "cpp", "html"].includes(codeLanguage)
        ? codeLanguage : "javascript";
      // Save first, then share, so a rejoin never shows older code
      // than the code other participants already saw.
      const saved = await Meeting.updateOne(
        { code: socket.data.code },
        { codeText: cleanCode, codeLanguage: cleanLang }
      ).catch(() => null);
      if (!saved || !saved.matchedCount) return;
      socket.to(socket.data.code).emit("code-change", { codeText: cleanCode, codeLanguage: cleanLang });
    });

    socket.on("code-output", (output) => {
      if (socket.data.code && typeof output === "string") {
        io.in(socket.data.code).emit("code-output", {
          name: socket.data.name, output: output.slice(0, 2000),
        });
      }
    });

    socket.on("media-state", (payload) => {
      const { micOn, cameraOn, sharing } = payload || {};
      if (socket.data.code) {
        socket.data.micOn = !!micOn;
        socket.data.cameraOn = !!cameraOn;
        socket.data.sharing = !!sharing;
        socket.to(socket.data.code).emit("media-state", {
          socketId: socket.id, micOn: !!micOn, cameraOn: !!cameraOn, sharing: !!sharing,
        });
      }
    });

    // Host controls
    socket.on("host-lock", async (locked) => {
      if (!socket.data.code || !socket.data.isHost) return;
      const saved = await Meeting.updateOne(
        { code: socket.data.code },
        { isLocked: !!locked }
      ).catch(() => null);
      if (!saved || !saved.matchedCount) {
        socket.emit("notice", "Room lock could not be saved. Please try again.");
        return;
      }
      io.in(socket.data.code).emit("lock-changed", !!locked);
      io.in(socket.data.code).emit("notice", locked ? "Host locked the meeting" : "Host unlocked the meeting");
    });

    socket.on("host-remove", (socketId) => {
      if (!socket.data.code || !socket.data.isHost || !socketId) return;
      if (socketId === socket.id) return; // host cannot remove self
      const target = io.sockets.sockets.get(socketId);
      // Only remove someone who is in this same meeting room
      if (!target || target.data.code !== socket.data.code) return;
      io.to(socketId).emit("removed", "The host removed you from this meeting.");
      target.disconnect(true);
    });

    socket.on("host-mute-all", () => {
      if (!socket.data.code || !socket.data.isHost) return;
      socket.to(socket.data.code).emit("mute-request");
      io.in(socket.data.code).emit("notice", "Host muted everyone else");
    });

    socket.on("host-end", async () => {
      if (!socket.data.code || !socket.data.isHost) return;
      const saved = await Meeting.updateOne(
        { code: socket.data.code },
        { endedAt: new Date() }
      ).catch(() => null);
      if (!saved || !saved.matchedCount) {
        socket.emit("notice", "Meeting could not be ended. Please try again.");
        return;
      }
      io.in(socket.data.code).emit("meeting-ended", "The host ended this meeting.");
      io.in(socket.data.code).disconnectSockets(true);
    });

    socket.on("disconnect", () => {
      if (socket.data.code) {
        socket.to(socket.data.code).emit("user-left", { socketId: socket.id, name: socket.data.name });
        socket.to(socket.data.code).emit("notice", socket.data.name + " left the meeting");
      }
    });
  });

  return io;
}

module.exports = initSocket;
