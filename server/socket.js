const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const Meeting = require("./models/Meeting");
const User = require("./models/User");
const { isMeetingExpired } = require("./utils/meetingRoom");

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

  io.on("connection", (socket) => {
    socket.on("join-meeting", async ({ code, name, token, micOn, cameraOn }) => {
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
            isHost: s.data.isHost, micOn: !!s.data.micOn, cameraOn: !!s.data.cameraOn,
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
        // Scheduled room: joining early is allowed, but the room
        // closes 60 minutes after the scheduled time.
        if (
          meeting.scheduledAt &&
          Date.now() >
            new Date(meeting.scheduledAt).getTime() + 60 * 60 * 1000
        ) {
          return socket.emit(
            "join-error",
            "Join window closed. This meeting time has passed."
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

        socket.data = { code: meeting.code, name: userName, userId, isHost: !!isHost, micOn: !!micOn, cameraOn: !!cameraOn };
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
          others.push({ socketId: s.id, name: s.data.name, userId: s.data.userId, isHost: s.data.isHost, micOn: !!s.data.micOn, cameraOn: !!s.data.cameraOn });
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
    socket.on("signal", ({ to, data }) => {
      if (to && data) io.to(to).emit("signal", { from: socket.id, name: socket.data.name, data });
    });

    socket.on("chat-message", async (text) => {
      const clean = typeof text === "string" ? text.trim().slice(0, 1000) : "";
      if (!clean || !socket.data.code) return;
      const message = { senderName: socket.data.name, text: clean, createdAt: new Date() };
      io.in(socket.data.code).emit("chat-message", message);
      // Save chat history (keep last 100 messages)
      await Meeting.updateOne(
        { code: socket.data.code },
        { $push: { chat: { $each: [message], $slice: -100 } } }
      ).catch(() => {});
    });

    socket.on("code-change", async ({ codeText, codeLanguage }) => {
      if (!socket.data.code || typeof codeText !== "string") return;
      const cleanCode = codeText.slice(0, 20000);
      const cleanLang = ["javascript", "python", "java", "cpp", "html"].includes(codeLanguage)
        ? codeLanguage : "javascript";
      socket.to(socket.data.code).emit("code-change", { codeText: cleanCode, codeLanguage: cleanLang });
      await Meeting.updateOne(
        { code: socket.data.code },
        { codeText: cleanCode, codeLanguage: cleanLang }
      ).catch(() => {});
    });

    socket.on("code-output", (output) => {
      if (socket.data.code && typeof output === "string") {
        io.in(socket.data.code).emit("code-output", {
          name: socket.data.name, output: output.slice(0, 2000),
        });
      }
    });

    socket.on("media-state", ({ micOn, cameraOn, sharing }) => {
      if (socket.data.code) {
        socket.data.micOn = !!micOn;
        socket.data.cameraOn = !!cameraOn;
        socket.to(socket.data.code).emit("media-state", {
          socketId: socket.id, micOn: !!micOn, cameraOn: !!cameraOn, sharing: !!sharing,
        });
      }
    });

    // Host controls
    socket.on("host-lock", async (locked) => {
      if (!socket.data.code || !socket.data.isHost) return;
      await Meeting.updateOne({ code: socket.data.code }, { isLocked: !!locked }).catch(() => {});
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
      io.in(socket.data.code).emit("notice", "Host muted everyone");
    });

    socket.on("host-end", async () => {
      if (!socket.data.code || !socket.data.isHost) return;
      await Meeting.updateOne({ code: socket.data.code }, { endedAt: new Date() }).catch(() => {});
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
