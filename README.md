# MeetConnect

MeetConnect helps students and job seekers find a peer for mock interview practice. You can make your profile, find a peer with matching skills, schedule a session, join a live meeting room, and give feedback after the session.

## Links

- Live website: https://meetconnect-d7d9csbubwdscchj.indiasouthcentral-01.azurewebsites.net
- Backup website: https://meetconnect-nu.vercel.app
- GitHub: https://github.com/CodyBharat/meetconnect
- Backend API: https://meetconnect-api-bharat-b7gea4ajbvgydqhj.indiasouthcentral-01.azurewebsites.net
- Backend health: https://meetconnect-api-bharat-b7gea4ajbvgydqhj.indiasouthcentral-01.azurewebsites.net/api/health
- API documentation: MeetConnect-API.postman_collection.json in this repo

Deployment: full Azure — frontend and backend are two Azure App Service web apps sharing one Basic B1 App Service plan in India South Central, database on MongoDB Atlas. The Vercel link is kept only as a backup. The frontend web app runs a small Node static server (`client/server.js`, built-in modules only) that serves the Vite build and falls back to `index.html` for React Router pages.

## Features

- Register and login with JWT, with login rate limiting and security headers
- Profile with headline, bio, skills, interests, experience and availability. After saving, the website takes the user to Find Peers
- Find peers with search and filters
- Match score out of 100 for every peer
- Schedule mock interview on topics like DSA, React, HR, System Design and JavaScript. If the chosen time is outside the peer availability, a clear warning asks for confirmation before sending or rescheduling
- Accept, decline, reschedule, cancel and complete sessions. A session can be marked completed only after its scheduled time
- Double booking check: sessions are 45 minutes, overlapping sessions are rejected
- Feedback with rating after completed session
- Notifications for session updates, with a starting-soon reminder and Join Now button
- Accepted session gets its own live room. Join Now opens 15 minutes before the session on Home, My Sessions and Notifications, shows starting now at session time, and stays open for 60 minutes if user is late
- Live meeting room: create instant or scheduled meeting, join by code/link, guest name join, WebRTC video/audio, mic/camera toggles, screen sharing, Socket.io chat with saved history, shared code editor with language selection and JavaScript run output, join/leave notices, host lock/mute/remove/end controls
- AI Interview Coach: practice question, ask a doubt, or check your answer against the interview question
- 15 demo users from seed file, so peer list is not empty. Demo login sees 14 peers
- Professional navy and blue design, easy to use on mobile and desktop

## Tech Stack

- Frontend: React, Vite, React Router, Context API, hand-written CSS
- Backend: Node.js, Express, Socket.io for live meeting signalling/chat/code sync
- Live video/audio: WebRTC peer-to-peer (STUN server for connection setup)
- Database: MongoDB with Mongoose
- Auth: JWT and bcryptjs
- AI: Google Gemini API (optional, demo mode works without key)
- Other: cors, dotenv

## Folder Structure

```
meetconnect/
  client/        React frontend
    src/pages/   Home, Login, Register, FindPeers, PeerProfile,
                 ScheduleSession, MySessions, Profile, Notifications, AiCoach,
                 Meetings, MeetingRoom
    src/components/  Header, ProtectedRoute, JoinNowButton
    src/context/     AuthContext
    src/services/    api.js
  server/        Node and Express backend
    models/      User, Session, Feedback, Notification, Meeting
    routes/      auth, users, sessions, notifications, ai, meetings
    socket.js    Socket.io signalling, chat, code sync, host controls
    middleware/  auth.js, rateLimit.js
    utils/       matchScore.js, meetingRoom.js
    seed.js      demo users
    test-api.js  simple API test
    test-socket.js  Socket.io live room test
  README.md
  MeetConnect-API.postman_collection.json
```

## How To Run

First start MongoDB on your computer, or use MongoDB Atlas.

### Backend

```
cd server
npm install
```

Make a `.env` file in server folder. See `.env.example`.

```
MONGO_URI=mongodb://127.0.0.1:27017/meetconnect
JWT_SECRET=your_secret_key_here
PORT=5000
CLIENT_URL=http://localhost:5173
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
```

Then add demo users and start server. Note: seed resets MeetConnect demo data in that database, including old live meetings, chat and shared code, so run it only for first setup or a full reset:

```
npm run seed
npm start
```

Server runs on http://localhost:5000

### Frontend

```
cd client
npm install
npm run dev
```

Frontend runs on http://localhost:5173

Make a `.env` file in client folder so frontend knows the backend address:

```
VITE_API_URL=http://localhost:5000/api
```

### If port 5000 is busy

If another app is using port 5000 on your computer, run backend on another port, for example 5001. Change BOTH places:

1. In `server/.env`: `PORT=5001`
2. In `client/.env`: `VITE_API_URL=http://localhost:5001/api`

Then restart backend and frontend, and hard refresh the browser (Cmd + Shift + R on Mac). If only one side is changed, login and register will show a cannot-connect error.

## Demo Login

Email: demo@meetconnect.app
Password: demo1234

All seeded demo users have same password demo1234.

## API List

| Method | Path | Work | Login needed |
| --- | --- | --- | --- |
| GET | /api/health | Check API is running | No |
| POST | /api/auth/register | Register and get token | No |
| POST | /api/auth/login | Login and get token | No |
| GET | /api/auth/me | My profile | Yes |
| PUT | /api/users/me | Update my profile | Yes |
| GET | /api/users/peers | Find peers. Filters: search, skill, interest, experience | Yes |
| GET | /api/users/:id | One peer profile | Yes |
| POST | /api/sessions | Request a session | Yes |
| GET | /api/sessions | My sessions. Filter: status | Yes |
| PUT | /api/sessions/:id/respond | Accept or decline | Yes |
| PUT | /api/sessions/:id/reschedule | Change session time | Yes |
| PUT | /api/sessions/:id/cancel | Cancel session | Yes |
| PUT | /api/sessions/:id/complete | Mark session completed | Yes |
| POST | /api/sessions/:id/feedback | Give feedback | Yes |
| POST | /api/sessions/:id/meeting-room | Join Now live room code for accepted session | Yes |
| GET | /api/notifications | My notifications | Yes |
| PUT | /api/notifications/:id/read | Mark notification read | Yes |
| POST | /api/meetings | Create live meeting room | Yes |
| GET | /api/meetings/mine | My created meetings | Yes |
| GET | /api/meetings/:code | Meeting info for join link/guest | No |
| POST | /api/ai/coach | AI Interview Coach: topic, mode (question/doubt/feedback), message | Yes |

All responses are JSON. Success response has `success: true` and `data`. Error response has `success: false` and `message`.

## AI Interview Coach

Sometimes no peer is free. Then student can practice alone with AI Coach page. User selects topic (DSA, React, JavaScript, HR, System Design) and mode: practice question, ask a doubt, or check my answer. A request is sent only when the user presses Send; changing topic or mode never sends by itself.

Backend calls Google Gemini API (gemini-3.8-flash). In check-my-answer mode, the interview question is also sent, so the answer is checked against the correct question. API key is kept in server `.env` file as `GEMINI_API_KEY`. Key is never kept in frontend code. User text is sent to Google only when the key is added.

If key is not added, demo mode works. Demo mode gives built-in practice questions and clearly shows demo mode message on page. I did not fake AI answers.

## Live Meeting Room

When a peer accepts a session, a live room is created for that session automatically. Both users see the room code, and Join Now appears 15 minutes before the session time on Home, My Sessions and Notifications. At session time it says starting now, and it stays available for 60 minutes after, so a late user can still join. Rescheduling moves the room to the new time and cancelling ends it. If the host ends the meeting, everyone in the room returns to the meeting lobby with Join already disabled as **Meeting ended** at once, with no reload needed (the `meeting-ended` Socket.io event updates the page state). Join also stays disabled on Home, My Sessions, Notifications, Live Meetings and the direct room link; loading those pages does not reopen it. Only an explicit reschedule to a new time opens the room again.

Logged-in user can also create an instant or scheduled meeting from Live Meetings page and share the code or link. Scheduled meetings show date and time on Home and Live Meetings page, with a reminder highlight when it is time to join. Join opens 15 minutes before the scheduled time and closes 60 minutes after it; the invite link can still be copied before that. Guest can open the link and join with only a name. Camera and microphone start off; the user switches them on before joining or inside the room. Switching the camera on in the lobby shows a private preview before joining, and the same stream is reused in the room. Instant meeting links expire after 2 hours, so old links show Expired with Join and Copy disabled instead of staying open forever. Sessions whose time has passed move to History as expired. Inside the room, WebRTC connects camera/microphone directly between browsers. Socket.io on the backend only passes connection signals, chat messages, shared code and host controls. Host can lock the room, mute everyone, remove a participant and end the meeting. Invalid or closed meeting links disable Join and Copy actions, validation messages appear beside their form, and phone layout keeps the header and call controls reachable without covering room content. Screen sharing replaces the camera video. Shared code editor supports JavaScript, Python, Java, C++ and HTML selection; Run button executes JavaScript and shares output with the room.

## Match Score

Match score is out of 100.

- Shared skills: 10 points each, maximum 50
- Shared interests: 10 points each, maximum 20
- Same experience level: 20 points. One level apart: 10 points
- Peer has availability: 10 points

Peers are sorted by match score, highest first.

## Database Schema

**users**: name, email, passwordHash, headline, bio, skills, interests, experienceLevel, availability (day, startTime, endTime), averageRating, ratingCount, totalSessions, createdAt, updatedAt

**sessions**: requester, peer, topic, scheduledAt, durationMinutes, message, meetingLink, meetingCode, status (requested, accepted, declined, completed, cancelled), createdAt, updatedAt

**feedback**: session, fromUser, toUser, rating, strengths, improvements, comments, createdAt

**meetings**: code, title, host, hostName, scheduledAt, session, isLocked, endedAt, chat (senderName, text, createdAt), codeText, codeLanguage, createdAt, updatedAt

**notifications**: user, type, message, relatedSession, meetingCode, reminderAt, isRead, createdAt

## Testing

I wrote a simple test file in server folder. It uses in-memory MongoDB, so real database is not needed.

```
cd server
npm test
```

It has 144 tests. It tests health, register, login, wrong inputs, profile validation, peers and match score, session flow, overlapping double booking, feedback, rating, notifications, CORS, security headers, login rate limit, AI coach demo mode live meeting create/list/guest-code API, accepted-session live room, Join Now reminder, ended-meeting Join blocking, expired instant meetings, past-session expiry, reschedule/cancel room sync, availability warning logic, duplicate tag removal, immediate notification badge update with server unread count, 30-second badge refresh and no-store API reads, invalid meeting link creating no session, IST notification timestamps, immediate reschedule card update, availability confirmation wording, ended-lobby message, scheduled meeting join window, peer email privacy, past scheduled meeting rejection, AI feedback question requirement, overlapping availability rejection, clean seed deleting old meetings, and Postman meeting coverage. A second test file, `npm run test:socket`, has 22 Socket.io tests: join with camera/mic off by default, chat saved before broadcast and present after leave/rejoin, code sync, signalling, repeated-join and second-tab participant de-duplication, non-host host-control rejection, leave, host end, blocked rejoin after the meeting ends, and blocked Join for expired instant, too-early scheduled and past scheduled meetings, allowed Join inside the scheduled window, chat acknowledgement, cross-room signalling block, and sharing state for later joiners.

## Future Scope

- Meeting recording and playback (not built in this version)
- Whiteboard, breakout rooms, polls and meeting analytics (not built)
- Dark/light mode toggle and profile picture upload (not built)
- Syntax highlighting in the shared code editor and running Python, Java, C++ or HTML code (editor supports writing those languages; Run executes JavaScript only)
- TURN server for stronger video connection on strict networks
- Email reminders before session
- Calendar sync
- Chat between peers
- OTP login verification

## Author

Bharat Sharma — full-stack developer.
