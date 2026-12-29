// Simple API test using an in-memory MongoDB.
// Run with: npm test
process.env.JWT_SECRET = "test_secret_for_local_testing";
process.env.CLIENT_URL =
  "https://meetconnect.example.com, https://www.meetconnect.example.com";
delete process.env.GEMINI_API_KEY; // test AI coach in demo mode

const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const app = require("./app");
const seedData = require("./seed");
const calculateMatchScore = require("./utils/matchScore");
const Session = require("./models/Session");
const Meeting = require("./models/Meeting");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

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

async function request(base, method, path, body, token) {
  const options = { method, headers: { "Content-Type": "application/json" } };
  if (token) options.headers.Authorization = "Bearer " + token;
  if (body) options.body = JSON.stringify(body);
  const res = await fetch(base + path, options);
  const data = await res.json();
  return { status: res.status, data };
}

async function runTests() {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedData();

  const server = app.listen(0);
  const base = "http://127.0.0.1:" + server.address().port;
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const dayAfter = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

  try {
    // Health
    let r = await request(base, "GET", "/api/health");
    check("health check", r.status === 200 && r.data.success === true);

    // Frontend pure helpers: availability warning + duplicate tags.
    // 29 Dec 2026 is a Tuesday, 30 Dec 2026 is a Wednesday.
    const availabilityHelper = await import(
      pathToFileURL(
        path.join(__dirname, "../client/src/utils/availability.js")
      ).href
    );
    const tueEvening = [
      { day: "Tuesday", startTime: "19:00", endTime: "21:00" },
    ];
    check(
      "inside peer availability needs no warning",
      availabilityHelper.isOutsideAvailability(
        tueEvening,
        "2026-12-29T19:00"
      ) === false
    );
    check(
      "outside peer availability day warns",
      availabilityHelper.isOutsideAvailability(
        tueEvening,
        "2026-12-30T19:00"
      ) === true
    );
    check(
      "session ending after availability warns",
      availabilityHelper.isOutsideAvailability(
        tueEvening,
        "2026-12-29T20:30"
      ) === true
    );
    check(
      "no availability means no warning",
      availabilityHelper.isOutsideAvailability([], "2026-12-30T19:00") ===
        false
    );
    const tagsHelper = await import(
      pathToFileURL(path.join(__dirname, "../client/src/utils/tags.js")).href
    );
    check(
      "duplicate skill and interest tag is shown once",
      JSON.stringify(
        tagsHelper.uniqueTags(
          ["System Design", "Backend", "backend"],
          ["React", "system design"]
        )
      ) === JSON.stringify(["Backend"])
    );
    // Badge regression: mark-as-read sends the exact new count and
    // the header applies it immediately instead of refetching.
    const notificationsSource = fs.readFileSync(
      path.join(__dirname, "../client/src/pages/Notifications.jsx"),
      "utf8"
    );
    const headerSource = fs.readFileSync(
      path.join(__dirname, "../client/src/components/Header.jsx"),
      "utf8"
    );
    check(
      "mark as read sends immediate unread count to header",
      notificationsSource.includes("unreadCount:") &&
        notificationsSource.includes(
          'new CustomEvent("meetconnect-notifications-changed"'
        ) &&
        headerSource.includes("event.detail.unreadCount") &&
        headerSource.includes("setUnread(Math.max(0, count))")
    );
    const apiSource = fs.readFileSync(
      path.join(__dirname, "../client/src/services/api.js"),
      "utf8"
    );
    check(
      "header badge is a visible count and refreshes for new notifications",
      headerSource.includes('className="notification-badge"') &&
        headerSource.includes("res.unreadCount") &&
        headerSource.includes("setInterval(loadUnread, 30000)") &&
        notificationsSource.includes("detail: { unreadCount: count }")
    );
    const meetingTimeHelper = await import(
      pathToFileURL(
        path.join(__dirname, "../client/src/utils/meetingTime.js")
      ).href
    );
    check(
      "notification timestamp shows IST, not UTC",
      meetingTimeHelper
        .notificationDateTime("2026-12-29T17:02:00.000Z")
        .includes("10:32") &&
        meetingTimeHelper
          .notificationDateTime("2026-12-29T17:02:00.000Z")
          .includes("IST")
    );
    check(
      "api reads use no-store so badge data cannot be stale",
      apiSource.includes('cache: "no-store"')
    );
    const mySessionsSource = fs.readFileSync(
      path.join(__dirname, "../client/src/pages/MySessions.jsx"),
      "utf8"
    );
    const scheduleSource = fs.readFileSync(
      path.join(__dirname, "../client/src/pages/ScheduleSession.jsx"),
      "utf8"
    );
    const meetingRoomSource = fs.readFileSync(
      path.join(__dirname, "../client/src/pages/MeetingRoom.jsx"),
      "utf8"
    );
    check(
      "reschedule card uses PUT response and ignores stale list fetch",
      mySessionsSource.includes("scheduledAt: updated.scheduledAt") &&
        mySessionsSource.includes("sessionsVersionRef.current += 1") &&
        mySessionsSource.includes(
          "versionAtStart === sessionsVersionRef.current"
        )
    );
    check(
      "availability confirmation wording matches checkbox position",
      scheduleSource.includes("tick the confirmation above") &&
        !scheduleSource.includes("tick the confirmation below") &&
        mySessionsSource.includes(
          "confirmation in the warning box below on this session card"
        )
    );
    check(
      "schedule locks form, snapshots values and validates meeting link",
      scheduleSource.includes("const submitted = {") &&
        scheduleSource.includes("new URL(submitted.meetingLink)") &&
        scheduleSource.includes("topic: submitted.topic") &&
        scheduleSource.indexOf("sendingRef.current = true") <
          scheduleSource.indexOf("new URL(submitted.meetingLink)")
    );
    check(
      "ended or expired lobby hides join-window label",
      meetingRoomSource.includes("{!endedMeeting && !expiredMeeting && (") &&
        meetingRoomSource.includes("{state.label}")
    );

    // Register two new users
    r = await request(base, "POST", "/api/auth/register", {
      name: "Test One",
      email: "one@test.com",
      password: "test1234",
    });
    check("register user one", r.status === 201 && r.data.data.token);
    const tokenOne = r.data.data.token;
    check(
      "password hash is not returned",
      JSON.stringify(r.data).includes("passwordHash") === false
    );

    r = await request(base, "POST", "/api/auth/register", {
      name: "Test Two",
      email: "two@test.com",
      password: "test1234",
    });
    check("register user two", r.status === 201 && r.data.data.token);
    const tokenTwo = r.data.data.token;
    const userTwoId = r.data.data.user.id;

    // Login
    r = await request(base, "POST", "/api/auth/login", {
      email: "demo@meetconnect.app",
      password: "demo1234",
    });
    check("demo login works", r.status === 200 && r.data.data.token);

    r = await request(base, "POST", "/api/auth/login", {
      email: "demo@meetconnect.app",
      password: "wrongpass",
    });
    check("wrong login is rejected", r.status === 401);

    // Protected route without token
    r = await request(base, "GET", "/api/auth/me");
    check("protected route without token is rejected", r.status === 401);

    // Me
    r = await request(base, "GET", "/api/auth/me", null, tokenOne);
    check("get my profile", r.status === 200 && r.data.data.name === "Test One");

    // Update profiles so match score can be checked
    r = await request(
      base,
      "PUT",
      "/api/users/me",
      {
        headline: "React learner",
        skills: ["React", "JavaScript"],
        interests: ["Frontend"],
        experienceLevel: "Fresher",
        availability: [{ day: "Monday", startTime: "18:00", endTime: "20:00" }],
      },
      tokenOne
    );
    check("update my profile", r.status === 200 && r.data.data.skills.length === 2);

    r = await request(
      base,
      "PUT",
      "/api/users/me",
      {
        skills: ["React", "JavaScript", "CSS"],
        interests: ["Frontend"],
        experienceLevel: "Fresher",
        availability: [{ day: "Monday", startTime: "18:00", endTime: "20:00" }],
      },
      tokenTwo
    );
    check("update peer profile", r.status === 200);

    // Peers list and match score
    // Shared skills 2 = 20, shared interest 1 = 10, same level = 20, availability = 10, total 60
    r = await request(base, "GET", "/api/users/peers?search=Test Two", null, tokenOne);
    check(
      "peers list with correct match score 60",
      r.status === 200 &&
        r.data.data.length === 1 &&
        r.data.data[0].matchScore === 60
    );

    r = await request(base, "GET", "/api/users/peers?skill=React", null, tokenOne);
    check(
      "peers filter by skill",
      r.status === 200 && r.data.data.length > 0 &&
        r.data.data.every((p) => p.skills.includes("React"))
    );

    r = await request(base, "GET", "/api/users/" + userTwoId, null, tokenOne);
    check("get one peer profile", r.status === 200 && r.data.data.name === "Test Two");

    // Create session
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "React", scheduledAt: tomorrow, message: "Please practice with me" },
      tokenOne
    );
    check("create session request", r.status === 201 && r.data.data.status === "requested");
    const sessionId = r.data.data._id;

    // Double booking at same time
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "DSA", scheduledAt: tomorrow },
      tokenOne
    );
    check("double booking is rejected", r.status === 400);

    // Peer notification
    r = await request(base, "GET", "/api/notifications", null, tokenTwo);
    check(
      "peer got session request notification",
      r.status === 200 && r.data.data.length === 1 && r.data.data[0].isRead === false
    );
    check(
      "notifications list returns exact unread count for header badge",
      r.data.unreadCount === 1
    );
    const notificationId = r.data.data[0]._id;

    // Accept
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + sessionId + "/respond",
      { action: "accept" },
      tokenTwo
    );
    check("peer accepts session", r.status === 200 && r.data.data.status === "accepted");

    // Reschedule to day after, then complete
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + sessionId + "/reschedule",
      { scheduledAt: dayAfter },
      tokenOne
    );
    check("reschedule session", r.status === 200);

    r = await request(base, "GET", "/api/sessions?status=accepted", null, tokenOne);
    check("sessions filter by status", r.status === 200 && r.data.data.length === 1);

    // A future session cannot be completed early
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + sessionId + "/complete",
      {},
      tokenOne
    );
    check(
      "future session cannot be completed early",
      r.status === 400 && r.data.message.includes("not happened yet")
    );

    // Move the session time to the past, like real life after it happens
    await Session.updateOne(
      { _id: sessionId },
      { scheduledAt: new Date(Date.now() - 60 * 60 * 1000) }
    );
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + sessionId + "/complete",
      {},
      tokenOne
    );
    check("complete session", r.status === 200 && r.data.data.status === "completed");

    // Feedback and rating
    r = await request(
      base,
      "POST",
      "/api/sessions/" + sessionId + "/feedback",
      { rating: 5, strengths: "Good React basics", improvements: "Speak slowly", comments: "Nice session" },
      tokenOne
    );
    check("give feedback after completion", r.status === 201);

    r = await request(base, "GET", "/api/users/" + userTwoId, null, tokenOne);
    check(
      "peer rating and total sessions updated",
      r.status === 200 && r.data.data.averageRating === 5 && r.data.data.totalSessions === 1
    );

    r = await request(
      base,
      "POST",
      "/api/sessions/" + sessionId + "/feedback",
      { rating: 4 },
      tokenOne
    );
    check("second feedback is rejected", r.status === 400);

    // Mark notification read
    r = await request(
      base,
      "PUT",
      "/api/notifications/" + notificationId + "/read",
      {},
      tokenTwo
    );
    check("mark notification as read", r.status === 200 && r.data.data.isRead === true);

    // Cancel flow on a new session
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "HR", scheduledAt: tomorrow },
      tokenOne
    );
    const cancelId = r.data.data._id;
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + cancelId + "/cancel",
      {},
      tokenOne
    );
    check("cancel session", r.status === 200 && r.data.data.status === "cancelled");

    // AI Interview Coach (demo mode, no API key in test)
    r = await request(base, "POST", "/api/ai/coach", {
      topic: "React",
      mode: "question",
    });
    check("ai coach without token is rejected", r.status === 401);

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "question" },
      tokenOne
    );
    check(
      "ai coach demo practice question",
      r.status === 200 && r.data.data.reply && r.data.data.mode === "demo"
    );

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "DSA", mode: "doubt", message: "What is binary search?" },
      tokenOne
    );
    check(
      "ai coach demo doubt reply",
      r.status === 200 && r.data.data.reply && r.data.data.mode === "demo"
    );

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "Cooking", mode: "question" },
      tokenOne
    );
    check("ai coach invalid topic is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "joke" },
      tokenOne
    );
    check("ai coach invalid mode is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "feedback" },
      tokenOne
    );
    check("ai coach feedback without message is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      {
        topic: "React",
        mode: "feedback",
        question: "What is the difference between state and props?",
        message: "State is inside a component, props come from parent.",
      },
      tokenOne
    );
    check(
      "ai coach feedback with question context works",
      r.status === 200 && r.data.data.reply && r.data.data.mode === "demo"
    );

    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "feedback", question: 123, message: "Answer" },
      tokenOne
    );
    check("ai coach question as number is rejected", r.status === 400);

    // ---------- Extra checks for validation and bug fixes ----------

    // Duplicate email with different case and spaces around it
    r = await request(base, "POST", "/api/auth/register", {
      name: "Copy Cat",
      email: "  ONE@test.com ",
      password: "test1234",
    });
    check(
      "duplicate email with different case and spaces is rejected",
      r.status === 400 && r.data.message === "Email is already registered"
    );

    r = await request(base, "POST", "/api/auth/register", {
      name: "   ",
      email: "spaces@test.com",
      password: "test1234",
    });
    check("spaces-only name is rejected", r.status === 400);

    r = await request(base, "POST", "/api/auth/register", {
      name: "Bad Email",
      email: "not-an-email",
      password: "test1234",
    });
    check("bad email format is rejected", r.status === 400);

    r = await request(base, "POST", "/api/auth/register", {
      name: 123,
      email: "number@test.com",
      password: "test1234",
    });
    check("non-text name is rejected with 400", r.status === 400);

    r = await request(base, "POST", "/api/auth/login", {
      email: "one@test.com",
      password: 123456,
    });
    check("non-text password is rejected with 400", r.status === 400);

    // Login trims spaces and ignores email case
    r = await request(base, "POST", "/api/auth/login", {
      email: "  One@Test.com ",
      password: "test1234",
    });
    check("login trims email and ignores case", r.status === 200);

    // Register trims name and email before saving
    r = await request(base, "POST", "/api/auth/register", {
      name: "  Test Three  ",
      email: " Three@Test.com ",
      password: "test1234",
    });
    check(
      "register trims name and email",
      r.status === 201 &&
        r.data.data.user.name === "Test Three" &&
        r.data.data.user.email === "three@test.com"
    );
    const tokenThree = r.data.data.token;
    const userThreeId = r.data.data.user.id;

    // Profile validation: wrong input is 400, never 500
    r = await request(base, "PUT", "/api/users/me", { skills: "React" }, tokenThree);
    check("profile skills as text is rejected", r.status === 400);

    r = await request(
      base, "PUT", "/api/users/me", { skills: ["React", 42] }, tokenThree
    );
    check("profile skill as number is rejected", r.status === 400);

    r = await request(
      base, "PUT", "/api/users/me", { headline: 123 }, tokenThree
    );
    check("profile headline as number is rejected", r.status === 400);

    r = await request(
      base, "PUT", "/api/users/me", { experienceLevel: "" }, tokenThree
    );
    check("profile empty experience level is rejected", r.status === 400);

    r = await request(
      base, "PUT", "/api/users/me", { experienceLevel: "Expert" }, tokenThree
    );
    check("profile wrong experience level is rejected", r.status === 400);

    r = await request(
      base,
      "PUT",
      "/api/users/me",
      { availability: [{ day: "Funday", startTime: "18:00", endTime: "20:00" }] },
      tokenThree
    );
    check("profile availability wrong day is rejected", r.status === 400);

    r = await request(
      base,
      "PUT",
      "/api/users/me",
      { availability: [{ day: "Monday", startTime: "20:00", endTime: "18:00" }] },
      tokenThree
    );
    check("profile availability end before start is rejected", r.status === 400);

    r = await request(
      base,
      "PUT",
      "/api/users/me",
      { availability: [{ day: "Monday", startTime: "25:00", endTime: "26:00" }] },
      tokenThree
    );
    check("profile availability wrong time format is rejected", r.status === 400);

    // Duplicate skills/interests are saved only once
    r = await request(
      base,
      "PUT",
      "/api/users/me",
      {
        skills: ["React", " react ", "GraphQL", "REACT"],
        interests: ["Frontend", "frontend"],
        experienceLevel: "Fresher",
        availability: [{ day: "monday", startTime: "18:00", endTime: "20:00" }],
      },
      tokenThree
    );
    check(
      "profile duplicate skills and interests are removed",
      r.status === 200 &&
        r.data.data.skills.length === 2 &&
        r.data.data.interests.length === 1 &&
        r.data.data.availability[0].day === "Monday"
    );

    // Match score does not double-count duplicate skills/interests:
    // 1 shared skill = 10, 1 shared interest = 10, same level = 20,
    // availability = 10, total 50
    const dupScore = calculateMatchScore(
      {
        skills: ["React", "React", " react "],
        interests: ["Frontend", "Frontend"],
        experienceLevel: "Fresher",
      },
      {
        skills: ["react", "REACT"],
        interests: ["frontend", "FRONTEND"],
        experienceLevel: "Fresher",
        availability: [{ day: "Monday", startTime: "18:00", endTime: "20:00" }],
      }
    );
    check("match score does not double-count duplicates", dupScore === 50);

    // Peers search also matches skills, and filter spaces are trimmed
    r = await request(
      base, "GET", "/api/users/peers?search=%20graphql%20", null, tokenOne
    );
    check(
      "peers search matches skills",
      r.status === 200 &&
        r.data.data.length === 1 &&
        r.data.data[0].id === userThreeId
    );

    r = await request(base, "GET", "/api/users/peers", null, tokenOne);
    check(
      "peers list does not return password hash",
      r.status === 200 && JSON.stringify(r.data).includes("passwordHash") === false
    );

    // Wrong-format ids are 404, never 500
    r = await request(base, "GET", "/api/users/not-an-id", null, tokenOne);
    check("invalid peer id is 404", r.status === 404);

    r = await request(
      base, "PUT", "/api/sessions/not-an-id/respond", { action: "accept" }, tokenOne
    );
    check("invalid session id is 404", r.status === 404);

    r = await request(
      base, "PUT", "/api/notifications/not-an-id/read", {}, tokenOne
    );
    check("invalid notification id is 404", r.status === 404);

    const inFiveDays = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: "not-an-id", topic: "React", scheduledAt: inFiveDays },
      tokenOne
    );
    check("session with invalid peer id is 404", r.status === 404);

    r = await request(
      base,
      "POST",
      "/api/sessions",
      {
        peerId: userTwoId,
        topic: "React",
        scheduledAt: inFiveDays,
        meetingLink: "not-a-link",
      },
      tokenOne
    );
    check("session with bad meeting link is rejected", r.status === 400);
    const badLinkSessions = await Session.countDocuments({
      meetingLink: "not-a-link",
    });
    check(
      "bad meeting link creates no session",
      badLinkSessions === 0
    );

    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "React", scheduledAt: inFiveDays, message: 123 },
      tokenOne
    );
    check("session with non-text message is rejected", r.status === 400);

    // Notification of another user cannot be read, reading twice is fine
    r = await request(
      base, "PUT", "/api/notifications/" + notificationId + "/read", {}, tokenOne
    );
    check("other user notification is 403", r.status === 403);

    r = await request(
      base, "PUT", "/api/notifications/" + notificationId + "/read", {}, tokenTwo
    );
    check(
      "mark notification read again is fine",
      r.status === 200 && r.data.data.isRead === true
    );

    // Wrong status filter is rejected
    r = await request(base, "GET", "/api/sessions?status=bogus", null, tokenOne);
    check("invalid session status filter is rejected", r.status === 400);

    // hasGivenFeedback tells who already gave feedback for a session
    r = await request(base, "GET", "/api/sessions?status=completed", null, tokenOne);
    const completedForOne = r.data.data.find((s) => s._id === sessionId);
    check(
      "hasGivenFeedback is true after giving feedback",
      r.status === 200 && completedForOne && completedForOne.hasGivenFeedback === true
    );

    r = await request(base, "GET", "/api/sessions?status=completed", null, tokenTwo);
    const completedForTwo = r.data.data.find((s) => s._id === sessionId);
    check(
      "hasGivenFeedback is false before giving feedback",
      r.status === 200 && completedForTwo && completedForTwo.hasGivenFeedback === false
    );

    check(
      "sessions list does not return password hash",
      JSON.stringify(r.data).includes("passwordHash") === false
    );

    // Overlapping sessions clash: sessions are 45 minutes long
    const baseTime = Date.now() + 3 * 24 * 60 * 60 * 1000;
    const at = (minutes) => new Date(baseTime + minutes * 60 * 1000).toISOString();

    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userThreeId, topic: "React", scheduledAt: at(0) },
      tokenOne
    );
    check("create session for overlap checks", r.status === 201);

    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "DSA", scheduledAt: at(30) },
      tokenOne
    );
    check("overlapping session 30 minutes later is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userThreeId, topic: "DSA", scheduledAt: at(30) },
      tokenTwo
    );
    check("overlapping session for the peer is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userThreeId, topic: "HR", scheduledAt: at(45) },
      tokenOne
    );
    check("session exactly 45 minutes later is allowed", r.status === 201);
    const after45Id = r.data.data._id;
    await request(base, "PUT", "/api/sessions/" + after45Id + "/cancel", {}, tokenOne);

    // Rescheduling into an overlapping time is also rejected
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: userTwoId, topic: "JavaScript", scheduledAt: inFiveDays },
      tokenOne
    );
    const moveId = r.data.data._id;
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + moveId + "/reschedule",
      { scheduledAt: at(30) },
      tokenOne
    );
    check("reschedule into overlapping time is rejected", r.status === 400);
    await request(base, "PUT", "/api/sessions/" + moveId + "/cancel", {}, tokenOne);

    // Feedback rating checks and seeded average rating.
    // Demo user starts with averageRating 4.5 from 4 past sessions.
    r = await request(base, "POST", "/api/auth/login", {
      email: "demo@meetconnect.app",
      password: "demo1234",
    });
    const tokenDemo = r.data.data.token;
    const demoId = r.data.data.user.id;

    const inSixDays = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString();
    r = await request(
      base,
      "POST",
      "/api/sessions",
      { peerId: demoId, topic: "React", scheduledAt: inSixDays },
      tokenOne
    );
    const demoSessionId = r.data.data._id;
    await request(
      base, "PUT", "/api/sessions/" + demoSessionId + "/respond",
      { action: "accept" }, tokenDemo
    );
    await Session.updateOne(
      { _id: demoSessionId },
      { scheduledAt: new Date(Date.now() - 60 * 60 * 1000) }
    );
    r = await request(
      base, "PUT", "/api/sessions/" + demoSessionId + "/complete", {}, tokenOne
    );
    check("complete session with demo user", r.status === 200);

    r = await request(
      base, "PUT", "/api/sessions/" + demoSessionId + "/complete", {}, tokenOne
    );
    check("completing the same session again is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/sessions/" + demoSessionId + "/feedback",
      { rating: 4.5 },
      tokenOne
    );
    check("rating 4.5 is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/sessions/" + demoSessionId + "/feedback",
      { rating: true },
      tokenOne
    );
    check("rating as true/false is rejected", r.status === 400);

    r = await request(
      base,
      "POST",
      "/api/sessions/" + demoSessionId + "/feedback",
      { rating: 5, strengths: 123 },
      tokenOne
    );
    check("feedback strengths as number is rejected", r.status === 400);

    // Rating sent as text "5" by a form is accepted.
    // New average: (4.5 x 4 + 5) / 5 = 4.6, totalSessions 4 + 1 = 5
    r = await request(
      base,
      "POST",
      "/api/sessions/" + demoSessionId + "/feedback",
      { rating: "5", strengths: "Clear explanations" },
      tokenOne
    );
    check("feedback with rating as text is accepted", r.status === 201);

    r = await request(base, "GET", "/api/users/" + demoId, null, tokenOne);
    check(
      "seeded average rating is kept and updated properly",
      r.status === 200 &&
        r.data.data.averageRating === 4.6 &&
        r.data.data.ratingCount === 5 &&
        r.data.data.totalSessions === 5
    );

    // AI coach message must be text
    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "doubt", message: 123 },
      tokenOne
    );
    check("ai coach message as number is rejected", r.status === 400);

    // CORS allows the local frontend and the CLIENT_URL addresses
    let corsRes = await fetch(base + "/api/health", {
      headers: { Origin: "http://localhost:5173" },
    });
    check(
      "CORS allows localhost frontend",
      corsRes.headers.get("access-control-allow-origin") ===
        "http://localhost:5173"
    );

    corsRes = await fetch(base + "/api/health", {
      headers: { Origin: "http://127.0.0.1:5173" },
    });
    check(
      "CORS allows 127.0.0.1 frontend",
      corsRes.headers.get("access-control-allow-origin") ===
        "http://127.0.0.1:5173"
    );

    corsRes = await fetch(base + "/api/health", {
      headers: { Origin: "https://meetconnect.example.com" },
    });
    check(
      "CORS allows CLIENT_URL frontend",
      corsRes.headers.get("access-control-allow-origin") ===
        "https://meetconnect.example.com"
    );

    // Invalid JSON body gets a JSON 400 reply, not an HTML page
    const badJsonRes = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    const badJsonData = await badJsonRes.json();
    check(
      "invalid JSON body is rejected with JSON 400",
      badJsonRes.status === 400 &&
        badJsonData.success === false &&
        badJsonData.message === "Invalid request data"
    );

    // Unknown route is JSON 404
    r = await request(base, "GET", "/api/unknown-route", null, tokenOne);
    check(
      "unknown route is JSON 404",
      r.status === 404 && r.data.success === false
    );

    // Security headers are present
    const headerRes = await fetch(base + "/api/health");
    check(
      "security headers are present",
      headerRes.headers.get("x-content-type-options") === "nosniff" &&
        headerRes.headers.get("x-frame-options") === "DENY"
    );

    // Live meeting room API
    r = await request(base, "POST", "/api/meetings", { title: "DSA practice room" }, tokenOne);
    check("create live meeting", r.status === 201 && /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(r.data.data.code));
    const meetingCode = r.data.data.code;
    r = await request(base, "GET", "/api/meetings/mine", null, tokenOne);
    check("list my meetings", r.status === 200 && r.data.data.some((m) => m.code === meetingCode));
    r = await request(base, "GET", "/api/meetings/" + meetingCode);
    check("guest can read meeting by code", r.status === 200 && r.data.data.title === "DSA practice room");
    check("fresh instant meeting is not expired", r.data.data.expired === false);

    // Instant meeting older than 2 hours is expired, not Open forever
    // Raw driver update: Mongoose keeps createdAt immutable, and
    // this test needs an old meeting without waiting 2 hours.
    await Meeting.collection.updateOne(
      { code: meetingCode },
      { $set: { createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) } }
    );
    r = await request(base, "GET", "/api/meetings/" + meetingCode);
    check("old instant meeting is expired", r.status === 200 && r.data.data.expired === true);
    r = await request(base, "GET", "/api/meetings/mine", null, tokenOne);
    const listedOld = r.data.data.find((m) => m.code === meetingCode);
    check("my meetings marks old instant meeting expired", !!listedOld && listedOld.expired === true);
    r = await request(base, "GET", "/api/meetings/ZZZ-ZZZ");
    check("unknown meeting code is 404", r.status === 404);

    // Scheduled meeting join window: far future cannot join yet,
    // starting in 10 minutes can join (opens 15 minutes before).
    const farFuture = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    r = await request(
      base,
      "POST",
      "/api/meetings",
      { title: "Far future room", scheduledAt: farFuture.toISOString() },
      tokenOne
    );
    check(
      "far scheduled meeting cannot join early",
      r.status === 201 &&
        r.data.data.canJoin === false &&
        Math.abs(
          new Date(r.data.data.joinOpensAt) -
            (farFuture.getTime() - 15 * 60 * 1000)
        ) < 1000
    );
    const startingSoon = new Date(Date.now() + 10 * 60 * 1000);
    r = await request(
      base,
      "POST",
      "/api/meetings",
      { title: "Starting soon room", scheduledAt: startingSoon.toISOString() },
      tokenOne
    );
    check(
      "scheduled meeting inside join window can join",
      r.status === 201 && r.data.data.canJoin === true
    );
    r = await request(base, "POST", "/api/meetings", { title: "No login room" });
    check("create meeting needs login", r.status === 401);

    // Accepted session gets a live room and Join Now reminder.
    // Session starts in 10 minutes, so it is inside the join window
    // (15 minutes before to 60 minutes after).
    const soon = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    r = await request(base, "POST", "/api/sessions", {
      peerId: userTwoId,
      topic: "React",
      scheduledAt: soon,
      message: "Join now test",
    }, tokenOne);
    check("create soon session", r.status === 201);
    const soonSessionId = r.data.data._id;

    // No live room before the peer accepts
    r = await request(base, "POST", "/api/sessions/" + soonSessionId + "/meeting-room", {}, tokenOne);
    check("meeting room blocked before accept", r.status === 400);

    r = await request(base, "PUT", "/api/sessions/" + soonSessionId + "/respond", { action: "accept" }, tokenTwo);
    check(
      "accept creates live room code",
      r.status === 200 && /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(r.data.data.meetingCode || "")
    );
    const roomCode = r.data.data.meetingCode;

    // Both users can ask for the room and get the same code
    r = await request(base, "POST", "/api/sessions/" + soonSessionId + "/meeting-room", {}, tokenOne);
    check("requester Join Now room code", r.status === 200 && r.data.data.code === roomCode);
    r = await request(base, "POST", "/api/sessions/" + soonSessionId + "/meeting-room", {}, tokenTwo);
    check("peer Join Now same room code", r.status === 200 && r.data.data.code === roomCode);

    // A third user cannot get the room
    r = await request(base, "POST", "/api/sessions/" + soonSessionId + "/meeting-room", {}, tokenThree);
    check("outsider cannot get session room", r.status === 403);

    // Sessions list carries the room code for the Join Now button
    r = await request(base, "GET", "/api/sessions", null, tokenOne);
    const listedSoon = r.data.data.find((s) => s._id === soonSessionId);
    check("sessions list has meeting code", !!listedSoon && listedSoon.meetingCode === roomCode);

    // Reminder notification is created once, not again and again
    r = await request(base, "GET", "/api/notifications", null, tokenOne);
    const reminders1 = r.data.data.filter((n) => n.type === "session_reminder");
    check(
      "join reminder notification created",
      reminders1.length === 1 && reminders1[0].meetingCode === roomCode
    );
    r = await request(base, "GET", "/api/notifications", null, tokenOne);
    const reminders2 = r.data.data.filter((n) => n.type === "session_reminder");
    check("join reminder is not repeated", reminders2.length === 1);

    // Accepted notification also carries the code for Join Now
    check(
      "accepted notification has meeting code",
      r.data.data.some(
        (n) => n.type === "session_accepted" && n.meetingCode === roomCode
      )
    );

    // Reschedule moves the live room to the new time
    const later = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    r = await request(base, "PUT", "/api/sessions/" + soonSessionId + "/reschedule", { scheduledAt: later }, tokenOne);
    check("reschedule accepted session", r.status === 200);
    r = await request(base, "GET", "/api/meetings/" + roomCode);
    check(
      "live room moved to new time",
      r.status === 200 &&
        Math.abs(new Date(r.data.data.scheduledAt) - new Date(later)) < 1000
    );

    // Host-ended room stays ended when pages load, and Join is blocked
    await Meeting.updateOne({ code: roomCode }, { endedAt: new Date() });
    r = await request(base, "GET", "/api/sessions", null, tokenOne);
    const listedEnded = r.data.data.find((s) => s._id === soonSessionId);
    check(
      "sessions list marks ended meeting for disabled Join",
      !!listedEnded && !!listedEnded.meetingEndedAt
    );
    r = await request(base, "GET", "/api/notifications", null, tokenOne);
    check(
      "notification marks ended meeting for disabled Join",
      r.data.data.some(
        (n) =>
          n.meetingCode === roomCode &&
          n.relatedSession &&
          !!n.relatedSession.meetingEndedAt
      )
    );
    r = await request(
      base,
      "POST",
      "/api/sessions/" + soonSessionId + "/meeting-room",
      {},
      tokenOne
    );
    check("ended session meeting Join is blocked", r.status === 410);
    r = await request(base, "GET", "/api/meetings/" + roomCode);
    check("ended meeting is not reopened by page loads", !!r.data.data.endedAt);

    // Explicit reschedule to a new time opens the room again
    const reopenedAt = new Date(Date.now() + 45 * 60 * 1000).toISOString();
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + soonSessionId + "/reschedule",
      { scheduledAt: reopenedAt },
      tokenOne
    );
    check("reschedule ended session", r.status === 200);
    r = await request(base, "GET", "/api/meetings/" + roomCode);
    check("explicit reschedule reopens ended room", !r.data.data.endedAt);

    // Cancel ends the live room
    r = await request(base, "PUT", "/api/sessions/" + soonSessionId + "/cancel", {}, tokenOne);
    check("cancel accepted session", r.status === 200);
    r = await request(base, "GET", "/api/meetings/" + roomCode);
    check("cancel ends live room", r.status === 200 && !!r.data.data.endedAt);

    // A requested session whose time passed cannot be accepted
    const staleAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    r = await request(base, "POST", "/api/sessions", {
      peerId: userTwoId,
      topic: "DSA",
      scheduledAt: staleAt,
      message: "Stale request test",
    }, tokenOne);
    check("create stale-test session", r.status === 201);
    const staleSessionId = r.data.data._id;
    await Session.updateOne(
      { _id: staleSessionId },
      { scheduledAt: new Date(Date.now() - 60 * 60 * 1000) }
    );
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + staleSessionId + "/respond",
      { action: "accept" },
      tokenTwo
    );
    check("past requested session cannot be accepted", r.status === 400);

    // Accepted session long past its join window: room is closed
    const pastAt = new Date(Date.now() + 25 * 60 * 1000).toISOString();
    r = await request(base, "POST", "/api/sessions", {
      peerId: userTwoId,
      topic: "JavaScript",
      scheduledAt: pastAt,
      message: "Past accepted test",
    }, tokenOne);
    const pastSessionId = r.data.data._id;
    r = await request(
      base,
      "PUT",
      "/api/sessions/" + pastSessionId + "/respond",
      { action: "accept" },
      tokenTwo
    );
    check("accept past-test session while future", r.status === 200);
    await Session.updateOne(
      { _id: pastSessionId },
      { scheduledAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }
    );
    r = await request(
      base,
      "POST",
      "/api/sessions/" + pastSessionId + "/meeting-room",
      {},
      tokenOne
    );
    check("past accepted session join window is closed", r.status === 410);

    // Exhaustive pre-send audit regressions
    r = await request(base, "GET", "/api/users/peers", null, tokenOne);
    check(
      "peers list does not expose peer email addresses",
      r.status === 200 && !JSON.stringify(r.data).includes("@test.com")
    );
    r = await request(base, "GET", "/api/auth/me", null, tokenOne);
    check(
      "my profile still includes my own email",
      r.status === 200 && r.data.data.email === "one@test.com"
    );
    r = await request(
      base,
      "POST",
      "/api/meetings",
      {
        title: "Past scheduled room",
        scheduledAt: new Date(Date.now() - 60000).toISOString(),
      },
      tokenOne
    );
    check("past scheduled meeting is rejected", r.status === 400);
    r = await request(base, "POST", "/api/meetings", null, tokenOne);
    check("meeting with empty body is 400 not 500", r.status === 400);
    r = await request(
      base,
      "POST",
      "/api/ai/coach",
      { topic: "React", mode: "feedback", message: "My answer" },
      tokenOne
    );
    check("ai feedback without question is rejected", r.status === 400);
    r = await request(
      base,
      "PUT",
      "/api/users/me",
      {
        skills: ["React", "DSA"],
        interests: ["react", "Frontend"],
        availability: [
          { day: "Monday", startTime: "18:00", endTime: "20:00" },
          { day: "Monday", startTime: "18:00", endTime: "20:00" },
        ],
      },
      tokenThree
    );
    check(
      "profile removes cross tags and duplicate availability",
      r.status === 200 &&
        r.data.data.interests.length === 1 &&
        r.data.data.availability.length === 1
    );
    r = await request(
      base,
      "PUT",
      "/api/users/me",
      {
        availability: [
          { day: "Monday", startTime: "18:00", endTime: "20:00" },
          { day: "Monday", startTime: "19:00", endTime: "21:00" },
        ],
      },
      tokenThree
    );
    check("overlapping availability is rejected", r.status === 400);
    const seedSource = fs.readFileSync(path.join(__dirname, "seed.js"), "utf8");
    check(
      "clean seed also deletes old meetings chat and code",
      seedSource.includes("Meeting.deleteMany({})")
    );
    const roomSource = fs.readFileSync(
      path.join(__dirname, "../client/src/pages/MeetingRoom.jsx"),
      "utf8"
    );
    check(
      "room reconnect rejoins and screen share adds track when camera off",
      roomSource.includes("Trying to reconnect") &&
        roomSource.includes("pc.addTrack(screenTrack, screen)") &&
        roomSource.includes('chat-message", text, (result)')
    );
    const postman = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, "../MeetConnect-API.postman_collection.json"),
        "utf8"
      )
    );
    check(
      "postman collection covers meetings and session room",
      postman.item.length === 21 &&
        postman.item.some((item) => item.name === "Create Live Meeting") &&
        postman.item.some((item) => item.name === "Session Join Now Room")
    );

    // Rate limit blocks after many failed login attempts
    let rateStatus = 0;
    for (let i = 0; i < 15; i++) {
      const attempt = await request(base, "POST", "/api/auth/login", {
        email: "demo@meetconnect.app",
        password: "wrong-password",
      });
      rateStatus = attempt.status;
      if (rateStatus === 429) break;
    }
    check("login rate limit returns 429", rateStatus === 429);
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongo.stop();
  }

  console.log("Total: " + passed + " passed, " + failed + " failed");
  if (failed > 0) process.exit(1);
}

runTests().catch((error) => {
  console.log("FAIL - test crashed: " + error.message);
  process.exit(1);
});
