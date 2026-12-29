// Socket.io live room test with an in-memory MongoDB.
// Run with: npm run test:socket
process.env.JWT_SECRET = "test-secret-for-socket-tests";
delete process.env.GEMINI_API_KEY;

const http = require("http");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("./app");
const initSocket = require("./socket");
const seedData = require("./seed");
const Meeting = require("./models/Meeting");

// socket.io-client is a frontend dependency; reuse it from client folder
let ioClient;
try {
  ioClient = require("socket.io-client").io;
} catch (e) {
  ioClient = require("../client/node_modules/socket.io-client").io;
}

let passed = 0;
let failed = 0;
function check(name, condition) {
  if (condition) {
    console.log("PASS - " + name);
    passed = passed + 1;
  } else {
    console.log("FAIL - " + name);
    failed = failed + 1;
  }
}

function waitFor(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Timed out waiting for " + event)),
      timeoutMs
    );
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

async function runTests() {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedData();

  const server = http.createServer(app);
  initSocket(server);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const sockets = [];

  try {
    // Login as demo user and create a live room
    let res = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "demo@meetconnect.app",
        password: "demo1234",
      }),
    });
    let data = await res.json();
    const token = data.data.token;

    res = await fetch(base + "/api/meetings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ title: "Socket test room" }),
    });
    data = await res.json();
    const code = data.data.code;
    check("create room for socket test", !!code);

    function connect() {
      const socket = ioClient(base, { transports: ["websocket"] });
      sockets.push(socket);
      return socket;
    }

    // Host joins
    const host = connect();
    await waitFor(host, "connect");
    host.emit("join-meeting", { code, name: "Demo User", token });
    const hostJoined = await waitFor(host, "joined");
    check("host joins room", hostJoined.you.isHost === true);

    // Guest joins, host gets the join notice
    const guest = connect();
    await waitFor(guest, "connect");
    const hostSawGuest = waitFor(host, "user-joined");
    guest.emit("join-meeting", { code, name: "Guest One", token: null });
    const guestJoined = await waitFor(guest, "joined");
    const joinedNotice = await hostSawGuest;
    check("camera and mic default off in participant list", guestJoined.others[0].micOn === false && guestJoined.others[0].cameraOn === false);
    check(
      "guest joins and host is notified",
      guestJoined.others.length === 1 && joinedNotice.name === "Guest One"
    );

    // Chat message reaches the other user
    const hostChat = waitFor(host, "chat-message");
    guest.emit("chat-message", "Hello from guest");
    const chatMsg = await hostChat;
    check("chat message delivered", chatMsg.text === "Hello from guest");

    // Code change syncs to the other user
    const hostCode = waitFor(host, "code-change");
    guest.emit("code-change", {
      codeText: "console.log('hi');",
      codeLanguage: "javascript",
    });
    const codeMsg = await hostCode;
    check("code change synced", codeMsg.codeText === "console.log('hi');");

    // WebRTC signalling passes through to one user
    const guestSignal = waitFor(guest, "signal");
    host.emit("signal", {
      to: guest.id,
      data: { description: { type: "offer", sdp: "test" } },
    });
    const signalMsg = await guestSignal;
    check("webrtc signal passed through", signalMsg.from === host.id);

    // Repeated join from the same connection does not duplicate the user
    let duplicateNotice = false;
    host.on("user-joined", () => {
      duplicateNotice = true;
    });
    guest.emit("join-meeting", { code, name: "Guest One", token: null });
    const guestRejoined = await waitFor(guest, "joined");
    await new Promise((resolve) => setTimeout(resolve, 300));
    check(
      "repeated join does not duplicate participant",
      guestRejoined.others.length === 1 && duplicateNotice === false
    );

    // Same logged-in user joining from a second tab replaces the first,
    // and a new guest sees that user only once.
    const hostTab2 = connect();
    await waitFor(hostTab2, "connect");
    const hostReplaced = waitFor(host, "replaced");
    hostTab2.emit("join-meeting", { code, name: "Demo User", token });
    const tab2Joined = await waitFor(hostTab2, "joined");
    await hostReplaced;
    check("second tab replaces first tab", tab2Joined.you.isHost === true);

    const guest2 = connect();
    await waitFor(guest2, "connect");
    guest2.emit("join-meeting", { code, name: "Guest Two", token: null });
    const guest2Joined = await waitFor(guest2, "joined");
    const demoCount = guest2Joined.others.filter(
      (p) => p.name === "Demo User"
    ).length;
    check("participant list has each user once", demoCount === 1);

    // Non-host cannot use host controls (server rejects them)
    let guestControlWorked = false;
    guest2.on("lock-changed", () => { guestControlWorked = true; });
    guest2.on("mute-request", () => { guestControlWorked = true; });
    guest2.on("meeting-ended", () => { guestControlWorked = true; });
    guest2.emit("host-lock", true);
    guest2.emit("host-mute-all");
    guest2.emit("host-remove", hostTab2.id);
    guest2.emit("host-end");
    await new Promise((resolve) => setTimeout(resolve, 400));
    check("non-host host-controls rejected by server", guestControlWorked === false && hostTab2.connected);

    // Leave notice reaches the room
    const tab2SawLeave = waitFor(hostTab2, "user-left");
    guest.disconnect();
    const leaveMsg = await tab2SawLeave;
    check("leave notice delivered", leaveMsg.name === "Guest One");

    // Chat is saved before it is broadcast, so leaving and
    // rejoining does not lose the delivered message history.
    const historyGuest = connect();
    await waitFor(historyGuest, "connect");
    historyGuest.emit("join-meeting", {
      code,
      name: "History Guest",
      token: null,
    });
    const historyJoined = await waitFor(historyGuest, "joined");
    check(
      "chat history is present after leave and rejoin",
      historyJoined.chat.some(
        (message) => message.text === "Hello from guest"
      )
    );
    historyGuest.disconnect();

    // Chat acknowledgement lets the sender keep text on failure
    const chatAck = await new Promise((resolve) => {
      guest2.emit("chat-message", "Ack test message", resolve);
    });
    check("chat message acknowledgement confirms save", chatAck && chatAck.ok === true);

    // Signalling cannot reach a socket in a different meeting
    const outsider = connect();
    await waitFor(outsider, "connect");
    let outsiderSignal = false;
    outsider.on("signal", () => { outsiderSignal = true; });
    guest2.emit("signal", { to: outsider.id, data: { candidate: "x" } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    check("signal to another room is blocked", outsiderSignal === false);
    outsider.disconnect();

    // Sharing state is stored for later joiners
    guest2.emit("media-state", { micOn: false, cameraOn: false, sharing: true });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const shareGuest = connect();
    await waitFor(shareGuest, "connect");
    shareGuest.emit("join-meeting", { code, name: "Share Guest", token: null });
    const shareJoined = await waitFor(shareGuest, "joined");
    check(
      "later joiner sees sharing state",
      shareJoined.others.some((person) => person.sharing === true)
    );
    shareGuest.disconnect();

    // Host ends the meeting: everyone is told and nobody can rejoin
    const guestSawEnd = waitFor(guest2, "meeting-ended");
    hostTab2.emit("host-end");
    await guestSawEnd;
    check("host end reaches participants", true);
    const lateGuest = connect();
    await waitFor(lateGuest, "connect");
    const lateError = waitFor(lateGuest, "join-error");
    lateGuest.emit("join-meeting", { code, name: "Late Guest", token: null });
    const lateErrorMessage = await lateError;
    check(
      "ended meeting socket Join is blocked",
      /ended/i.test(lateErrorMessage)
    );

    // Instant meeting older than 2 hours: socket Join is expired
    // Raw driver update for createdAt (Mongoose keeps it immutable)
    await Meeting.collection.updateOne(
      { code },
      {
        $set: {
          endedAt: null,
          scheduledAt: null,
          createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
        },
      }
    );
    const expiredGuest = connect();
    await waitFor(expiredGuest, "connect");
    const expiredError = waitFor(expiredGuest, "join-error");
    expiredGuest.emit("join-meeting", { code, name: "Expired Guest", token: null });
    const expiredMessage = await expiredError;
    check(
      "expired instant meeting socket Join is blocked",
      /expired/i.test(expiredMessage)
    );

    // Scheduled meeting past its 60-minute window: socket Join closed
    await Meeting.updateOne(
      { code },
      {
        endedAt: null,
        scheduledAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        createdAt: new Date(),
      }
    );
    const closedGuest = connect();
    await waitFor(closedGuest, "connect");
    const closedError = waitFor(closedGuest, "join-error");
    closedGuest.emit("join-meeting", { code, name: "Closed Guest", token: null });
    const closedMessage = await closedError;
    check(
      "scheduled meeting past join window socket Join is blocked",
      /closed/i.test(closedMessage)
    );

    // Scheduled meeting far in the future: socket Join is too early
    await Meeting.updateOne(
      { code },
      {
        endedAt: null,
        scheduledAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
        createdAt: new Date(),
      }
    );
    const earlyGuest = connect();
    await waitFor(earlyGuest, "connect");
    const earlyError = waitFor(earlyGuest, "join-error");
    earlyGuest.emit("join-meeting", { code, name: "Early Guest", token: null });
    const earlyMessage = await earlyError;
    check(
      "scheduled meeting early socket Join is blocked",
      /opens 15 minutes before/i.test(earlyMessage)
    );

    // Same room starting in 10 minutes is inside the join window
    await Meeting.updateOne(
      { code },
      {
        endedAt: null,
        scheduledAt: new Date(Date.now() + 10 * 60 * 1000),
        createdAt: new Date(),
      }
    );
    const soonGuest = connect();
    await waitFor(soonGuest, "connect");
    const soonJoinedPromise = waitFor(soonGuest, "joined");
    soonGuest.emit("join-meeting", { code, name: "Soon Guest", token: null });
    const soonJoined = await soonJoinedPromise;
    check(
      "scheduled meeting inside join window socket Join works",
      !!soonJoined.you
    );

  } finally {
    sockets.forEach((s) => s.disconnect());
    server.close();
    await mongoose.disconnect();
    await mongo.stop();
  }

  console.log("Total: " + passed + " passed, " + failed + " failed");
  if (failed > 0) process.exit(1);
}

runTests().catch((error) => {
  console.log("FAIL - socket test crashed: " + error.message);
  process.exit(1);
});
