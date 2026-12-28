# MeetConnect

MeetConnect helps students and job seekers find a peer for mock interview practice. You can make your profile, find a peer with matching skills, schedule a session, and give feedback after the session.

API documentation: MeetConnect-API.postman_collection.json in this repo.

## Features

- Register and login with JWT, with login rate limiting and security headers
- Profile with headline, bio, skills, interests, experience and availability. After saving, the website takes the user to Find Peers
- Find peers with search and filters
- Match score out of 100 for every peer
- Schedule mock interview on topics like DSA, React, HR, System Design and JavaScript
- Accept, decline, reschedule, cancel and complete sessions
- Double booking check: sessions are 45 minutes, overlapping sessions are rejected
- Feedback with rating after completed session
- Notifications for session updates
- AI Interview Coach: practice question, ask a doubt, or check your answer
- Demo users from seed file, so peer list is not empty
- Professional navy and blue design, easy to use on mobile and desktop

## Tech Stack

- Frontend: React, Vite, React Router, Context API, hand-written CSS
- Backend: Node.js, Express
- Database: MongoDB with Mongoose
- Auth: JWT and bcryptjs
- AI: Google Gemini API (optional, demo mode works without key)
- Other: cors, dotenv

## Folder Structure

```
meetconnect/
  client/        React frontend
    src/pages/   Home, Login, Register, FindPeers, PeerProfile,
                 ScheduleSession, MySessions, Profile, Notifications, AiCoach
    src/components/  Header, ProtectedRoute
    src/context/     AuthContext
    src/services/    api.js
  server/        Node and Express backend
    models/      User, Session, Feedback, Notification
    routes/      auth, users, sessions, notifications, ai
    middleware/  auth.js, rateLimit.js
    utils/       matchScore.js
    seed.js      demo users
    test-api.js  simple API test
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

Then add demo users and start server. Note: seed resets MeetConnect demo data in that database, so run it only for first setup or a full reset:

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
| GET | /api/notifications | My notifications | Yes |
| PUT | /api/notifications/:id/read | Mark notification read | Yes |
| POST | /api/ai/coach | AI Interview Coach: topic, mode (question/doubt/feedback), message | Yes |

All responses are JSON. Success response has `success: true` and `data`. Error response has `success: false` and `message`.

## AI Interview Coach

Sometimes no peer is free. Then student can practice alone with AI Coach page. User selects topic (DSA, React, JavaScript, HR, System Design) and mode: practice question, ask a doubt, or check my answer.

Backend calls Google Gemini API. API key is kept in server `.env` file as `GEMINI_API_KEY`. Key is never kept in frontend code. User text is sent to Google only when the key is added.

If key is not added, demo mode works. Demo mode gives built-in practice questions and clearly shows demo mode message on page. I did not fake AI answers.

## Match Score

Match score is out of 100.

- Shared skills: 10 points each, maximum 50
- Shared interests: 10 points each, maximum 20
- Same experience level: 20 points. One level apart: 10 points
- Peer has availability: 10 points

Peers are sorted by match score, highest first.

## Database Schema

**users**: name, email, passwordHash, headline, bio, skills, interests, experienceLevel, availability (day, startTime, endTime), averageRating, ratingCount, totalSessions, createdAt, updatedAt

**sessions**: requester, peer, topic, scheduledAt, durationMinutes, message, meetingLink, status (requested, accepted, declined, completed, cancelled), createdAt, updatedAt

**feedback**: session, fromUser, toUser, rating, strengths, improvements, comments, createdAt

**notifications**: user, type, message, relatedSession, isRead, createdAt

## Testing

I wrote a simple test file in server folder. It uses in-memory MongoDB, so real database is not needed.

```
cd server
npm test
```

It has 82 tests. It tests health, register, login, wrong inputs, profile validation, peers and match score, session flow, overlapping double booking, feedback, rating, notifications, CORS, security headers, login rate limit and AI coach demo mode.

## Future Scope

- Video call inside the website
- Email reminders before session
- Calendar sync
- Chat between peers
- OTP login verification

## Author

Bharat Sharma — full-stack developer.
