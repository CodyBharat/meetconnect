import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import { api, SOCKET_URL } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { joinState, friendlyDateTime } from "../utils/meetingTime";

const LANGUAGES = ["javascript", "python", "java", "cpp", "html"];
const STARTERS = {
  javascript: "// Write code together here\nconsole.log('Hello MeetConnect');\n",
  python: "# Write code together here\nprint('Hello MeetConnect')\n",
  java: "// Write code together here\n",
  cpp: "// Write code together here\n",
  html: "<!-- Write code together here -->\n",
};

function VideoTile({ stream, name, muted, badge }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="video-tile">
      {stream ? (
        <video ref={ref} autoPlay playsInline muted={muted} />
      ) : (
        <div className="video-placeholder">{(name || "?").slice(0, 1).toUpperCase()}</div>
      )}
      <span className="video-name">{name}{badge ? " · " + badge : ""}</span>
    </div>
  );
}

function MeetingRoom() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [meeting, setMeeting] = useState(null);
  const [loadingMeeting, setLoadingMeeting] = useState(true);
  const [joining, setJoining] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [joined, setJoined] = useState(false);
  // True the moment the host ends the meeting (socket event), so the
  // lobby Join button disables at once, without waiting for a reload
  // to fetch endedAt from the backend.
  const [meetingEnded, setMeetingEnded] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [participants, setParticipants] = useState([]); // {socketId,name,isHost,stream,micOn,cameraOn,sharing}
  const [localStream, setLocalStream] = useState(null);
  // Camera and mic start OFF. The user chooses before joining,
  // so joining never turns them on by surprise.
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [chat, setChat] = useState([]);
  const [chatText, setChatText] = useState("");
  const [codeText, setCodeText] = useState(STARTERS.javascript);
  const [language, setLanguage] = useState("javascript");
  const [output, setOutput] = useState("");
  const [tab, setTab] = useState("chat");

  const socketRef = useRef(null);
  const peersRef = useRef({}); // socketId -> RTCPeerConnection
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const codeTimerRef = useRef(null);
  const joinTimerRef = useRef(null);
  const joinedRef = useRef(false);
  const errorRef = useRef(null);

  useEffect(() => {
    setLoadingMeeting(true);
    setMeeting(null);
    setMeetingEnded(false);
    setLoadError("");
    api.get("/meetings/" + code)
      .then((res) => setMeeting(res.data))
      .catch((err) => setLoadError(err.message || "Meeting not found."))
      .finally(() => setLoadingMeeting(false));
    return () => leaveRoom(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Validation and join errors appear beside the form and are
  // scrolled into view, so they are not missed off-screen.
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  function upsertParticipant(socketId, patch) {
    setParticipants((old) => {
      const found = old.find((p) => p.socketId === socketId);
      if (found) return old.map((p) => (p.socketId === socketId ? { ...p, ...patch } : p));
      // Same logged-in user joining again replaces their old entry,
      // so one person never appears twice in the list.
      let list = old;
      if (patch.userId) {
        list = old.filter((p) => {
          if (p.userId && p.userId === patch.userId) {
            if (peersRef.current[p.socketId]) {
              peersRef.current[p.socketId].close();
              delete peersRef.current[p.socketId];
            }
            return false;
          }
          return true;
        });
      }
      return [...list, { socketId, name: patch.name || "Guest", micOn: false, cameraOn: false, ...patch }];
    });
  }

  // Host ended the meeting: mark it ended in local state right away.
  // The lobby then shows "Meeting ended" with Join/Copy disabled in
  // the same render, instead of looking joinable until a reload.
  function markMeetingEnded() {
    setMeetingEnded(true);
    setMeeting((old) =>
      old ? { ...old, endedAt: old.endedAt || new Date().toISOString() } : old
    );
  }

  // Joining failed: stop waiting, release camera, allow a fresh try
  function failJoin(message) {
    clearTimeout(joinTimerRef.current);
    setJoining(false);
    setError(message);
    if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }

  function createPeer(socketId, name, initiator) {
    if (peersRef.current[socketId]) return peersRef.current[socketId];
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    peersRef.current[socketId] = pc;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) =>
        pc.addTrack(track, localStreamRef.current));
    }
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit("signal", { to: socketId, data: { candidate: event.candidate } });
      }
    };
    pc.ontrack = (event) => {
      upsertParticipant(socketId, { name, stream: event.streams[0] });
    };
    if (initiator) {
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => socketRef.current.emit("signal", {
          to: socketId, data: { description: pc.localDescription },
        }))
        .catch(() => {});
    }
    return pc;
  }

  async function handleSignal(from, name, data) {
    const pc = createPeer(from, name, false);
    try {
      if (data.description) {
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socketRef.current.emit("signal", { to: from, data: { description: pc.localDescription } });
        }
      } else if (data.candidate) {
        await pc.addIceCandidate(data.candidate);
      }
    } catch (e) { /* one failed peer should not break the room */ }
  }

  // Ask the browser only for the devices the user switched on.
  // Used before joining and later when they turn camera/mic on.
  async function getLocalStream(wantMic, wantCamera) {
    if (!wantMic && !wantCamera) return null;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: wantMic,
      video: wantCamera,
    });
    if (!localStreamRef.current) {
      localStreamRef.current = stream;
    } else {
      stream.getTracks().forEach((track) => {
        const old = localStreamRef.current
          .getTracks()
          .find((t) => t.kind === track.kind);
        if (old) { old.stop(); localStreamRef.current.removeTrack(old); }
        localStreamRef.current.addTrack(track);
      });
    }
    setLocalStream(localStreamRef.current);
    // Send the new track to everyone already in the room
    Object.entries(peersRef.current).forEach(([socketId, pc]) => {
      stream.getTracks().forEach((track) => {
        const sender = pc.getSenders().find(
          (s) => s.track && s.track.kind === track.kind
        );
        if (sender) sender.replaceTrack(track);
        else pc.addTrack(track, localStreamRef.current);
      });
      if (pc.signalingState === "stable" && socketRef.current) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => socketRef.current.emit("signal", {
            to: socketId, data: { description: pc.localDescription },
          }))
          .catch(() => {});
      }
    });
    return localStreamRef.current;
  }

  async function joinRoom() {
    if (joining || joinedRef.current) return; // no double joins
    if (meetingEnded || (meeting && meeting.endedAt)) return; // ended alert already shows
    setError("");
    const name = user ? user.name : guestName.trim();
    if (!name) return setError("Please enter your name to join as guest.");
    setJoining(true);
    setNotice("");
    // Only ask for camera/mic the user switched on before joining.
    // Both off means no permission prompt at all.
    let joinMic = micOn;
    let joinCamera = cameraOn;
    try {
      await getLocalStream(joinMic, joinCamera);
    } catch (e) {
      setNotice("Camera/microphone not allowed. You joined with chat and code only.");
      joinMic = false; joinCamera = false;
      setMicOn(false); setCameraOn(false);
    }
    if (joinedRef.current) return;
    // Start the wait timer only now, so a slow permission prompt
    // can never make a successful join look like a failure.
    clearTimeout(joinTimerRef.current);
    joinTimerRef.current = setTimeout(() => {
      if (!joinedRef.current) {
        failJoin("Could not join the meeting. Please check the backend is running and try again.");
      }
    }, 15000);

    const socket = io(SOCKET_URL, { transports: ["websocket", "polling"] });
    socketRef.current = socket;
    socket.on("connect", () => {
      socket.emit("join-meeting", {
        code, name, token: localStorage.getItem("meetconnect_token"),
        micOn: joinMic, cameraOn: joinCamera,
      });
    });
    // A first connection try can fail and then succeed on retry.
    // Only give up after several failed tries, so a join that is
    // about to work never shows a false failure banner.
    let connectTries = 0;
    socket.on("connect_error", () => {
      connectTries += 1;
      if (!joinedRef.current && connectTries >= 4) {
        failJoin("Cannot connect to server. Please check the backend is running and try again.");
      }
    });
    socket.on("join-error", (msg) => {
      // Stale lobby (meeting ended after this page loaded): disable
      // Join at once instead of re-enabling it after the error.
      if (/ended/i.test(msg || "")) {
        markMeetingEnded();
        failJoin(""); // ended alert shows; no duplicate error banner
      } else {
        failJoin(msg);
      }
    });
    socket.on("joined", (data) => {
      clearTimeout(joinTimerRef.current);
      setJoining(false);
      setError(""); // joined fine: clear any earlier warning banner
      joinedRef.current = true;
      setMeetingEnded(false);
      setJoined(true);
      setIsHost(data.you.isHost);
      setIsLocked(data.isLocked);
      setChat(data.chat || []);
      if (data.codeText) setCodeText(data.codeText);
      if (data.codeLanguage) setLanguage(data.codeLanguage);
      data.others.forEach((other) => {
        upsertParticipant(other.socketId, { name: other.name, userId: other.userId, isHost: other.isHost, micOn: !!other.micOn, cameraOn: !!other.cameraOn });
        createPeer(other.socketId, other.name, true); // new joiner calls existing users
      });
    });
    socket.on("user-joined", (data) =>
      upsertParticipant(data.socketId, { name: data.name, userId: data.userId, isHost: data.isHost, micOn: !!data.micOn, cameraOn: !!data.cameraOn }));
    socket.on("user-left", ({ socketId }) => {
      if (peersRef.current[socketId]) { peersRef.current[socketId].close(); delete peersRef.current[socketId]; }
      setParticipants((old) => old.filter((p) => p.socketId !== socketId));
    });
    socket.on("signal", ({ from, name: fromName, data }) => handleSignal(from, fromName, data));
    socket.on("notice", (msg) => setNotice(msg));
    socket.on("chat-message", (msg) => setChat((old) => [...old, msg]));
    socket.on("code-change", ({ codeText: newCode, codeLanguage }) => {
      setCodeText(newCode); setLanguage(codeLanguage);
    });
    socket.on("code-output", ({ name: fromName, output: out }) =>
      setOutput(fromName + " ran the code:\n" + out));
    socket.on("media-state", (data) => upsertParticipant(data.socketId, data));
    socket.on("lock-changed", (locked) => setIsLocked(locked));
    socket.on("mute-request", () => setMic(false));
    socket.on("removed", (msg) => { setError(msg); leaveRoom(false); });
    socket.on("replaced", (msg) => { setError(msg); leaveRoom(false); });
    socket.on("meeting-ended", () => {
      // Mark ended before leaving, so the lobby that renders next
      // already has Join/Copy disabled. The lobby alert ("This
      // meeting has ended.") is the message, so no duplicate notice.
      markMeetingEnded();
      setNotice("");
      setError("");
      leaveRoom(false);
    });
  }

  function emitMedia(nextMic, nextCamera, nextSharing) {
    if (socketRef.current) {
      socketRef.current.emit("media-state", {
        micOn: nextMic, cameraOn: nextCamera, sharing: nextSharing,
      });
    }
  }

  async function setMic(on) {
    if (on && !(localStreamRef.current &&
        localStreamRef.current.getAudioTracks().length)) {
      try { await getLocalStream(true, false); }
      catch (e) { setNotice("Microphone not allowed by the browser."); return; }
    }
    setMicOn(on);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = on; });
    }
    emitMedia(on, cameraOn, sharing);
  }

  async function toggleCamera() {
    const on = !cameraOn;
    if (on && !(localStreamRef.current &&
        localStreamRef.current.getVideoTracks().length)) {
      try { await getLocalStream(false, true); }
      catch (e) { setNotice("Camera not allowed by the browser."); return; }
    }
    setCameraOn(on);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = on; });
    }
    emitMedia(micOn, on, sharing);
  }

  async function toggleShare() {
    if (sharing) return stopShare();
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screen;
      const screenTrack = screen.getVideoTracks()[0];
      Object.values(peersRef.current).forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
        if (sender) sender.replaceTrack(screenTrack);
      });
      setLocalStream(screen);
      setSharing(true);
      emitMedia(micOn, cameraOn, true);
      screenTrack.onended = stopShare;
    } catch (e) {
      setNotice("Screen sharing was cancelled or not allowed.");
    }
  }

  function stopShare() {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    const cameraTrack = localStreamRef.current
      ? localStreamRef.current.getVideoTracks()[0] : null;
    Object.values(peersRef.current).forEach((pc) => {
      const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
      if (sender && cameraTrack) sender.replaceTrack(cameraTrack);
    });
    setLocalStream(localStreamRef.current);
    setSharing(false);
    emitMedia(micOn, cameraOn, false);
  }

  function leaveRoom(goBack = true) {
    clearTimeout(joinTimerRef.current);
    joinedRef.current = false;
    setJoining(false);
    Object.values(peersRef.current).forEach((pc) => pc.close());
    peersRef.current = {};
    if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setJoined(false);
    setParticipants([]);
    if (goBack) navigate(user ? "/meetings" : "/");
  }

  function sendChat(event) {
    event.preventDefault();
    if (!chatText.trim() || !socketRef.current) return;
    socketRef.current.emit("chat-message", chatText.trim());
    setChatText("");
  }

  function changeCode(newCode, newLanguage) {
    setCodeText(newCode);
    setLanguage(newLanguage);
    clearTimeout(codeTimerRef.current);
    codeTimerRef.current = setTimeout(() => {
      if (socketRef.current) {
        socketRef.current.emit("code-change", { codeText: newCode, codeLanguage: newLanguage });
      }
    }, 300);
  }

  function runCode() {
    if (language !== "javascript") {
      const msg = "Run button works for JavaScript in this version. " +
        language + " code can be written and discussed together.";
      setOutput(msg);
      if (socketRef.current) socketRef.current.emit("code-output", msg);
      return;
    }
    const logs = [];
    const fakeConsole = { log: (...args) => logs.push(args.join(" ")) };
    try {
      // Small student-level runner for practice code only
      new Function("console", codeText)(fakeConsole);
      if (logs.length === 0) logs.push("Code ran with no output.");
    } catch (error) {
      logs.push("Error: " + error.message);
    }
    const result = logs.join("\n");
    setOutput(result);
    if (socketRef.current) socketRef.current.emit("code-output", result);
  }

  function copyLink() {
    if (!meeting || loadError || meetingEnded || meeting.endedAt) return;
    const link = window.location.origin + "/meet/" + code.toUpperCase();
    if (navigator.clipboard) navigator.clipboard.writeText(link);
    setNotice("Meeting link copied: " + link);
  }

  if (!joined) {
    const state = meeting && meeting.scheduledAt
      ? joinState(meeting.scheduledAt)
      : null;
    const invalidMeeting = !loadingMeeting && (!meeting || !!loadError);
    const endedMeeting = meetingEnded || !!(meeting && meeting.endedAt);
    const closedMeeting = !!(
      endedMeeting ||
      (meeting && state && state.state === "closed")
    );
    const cannotJoin = joining || loadingMeeting || invalidMeeting || closedMeeting;
    return (
      <div className="card narrow-card">
        <h1>{meeting ? meeting.title : "Live meeting"}</h1>
        <p>Meeting code: <strong>{code.toUpperCase()}</strong></p>
        {loadingMeeting && (
          <p className="muted" role="status">Loading meeting details...</p>
        )}
        {meeting && <p className="muted">Host: {meeting.hostName}</p>}
        {meeting && meeting.scheduledAt && (
          <>
            <p>Scheduled: <strong>{friendlyDateTime(meeting.scheduledAt)}</strong></p>
            <p
              className={state.canJoin ? "join-label join-label-live" : "join-label"}
              role="status"
            >
              {state.label}
            </p>
          </>
        )}
        {endedMeeting && (
          <p className="alert" role="alert">This meeting has ended.</p>
        )}
        {meeting && meeting.isLocked && !endedMeeting && (
          <p className="muted">This room is locked by the host. Only the host can join now.</p>
        )}
        {invalidMeeting && (
          <>
            <p className="alert" role="alert">
              {loadError || "Meeting not found. Please check the code or link."}
            </p>
            <p><Link to="/meetings">Back to Live Meetings</Link></p>
          </>
        )}
        {!user && (
          <>
            <label htmlFor="guest-name">Your name (guest join)</label>
            <input id="guest-name" value={guestName} maxLength="40"
              placeholder="Enter your name"
              disabled={cannotJoin}
              aria-describedby={error ? "join-error" : undefined}
              onChange={(e) => { setGuestName(e.target.value); setError(""); }} />
          </>
        )}
        <div className="prejoin-toggles">
          <button type="button" className="btn btn-outline" disabled={cannotJoin}
            aria-pressed={cameraOn} onClick={() => setCameraOn(!cameraOn)}>
            Camera: {cameraOn ? "On" : "Off"}
          </button>
          <button type="button" className="btn btn-outline" disabled={cannotJoin}
            aria-pressed={micOn} onClick={() => setMicOn(!micOn)}>
            Microphone: {micOn ? "On" : "Off"}
          </button>
        </div>
        <p className="hint">
          Camera and microphone start off. Turn on only what you want
          before joining. You can change them inside the room also.
        </p>
        {error && (
          <p className="alert" role="alert" id="join-error" ref={errorRef}>
            {error}
          </p>
        )}
        <div className="button-row join-actions">
          <button
            className="btn btn-join"
            onClick={joinRoom}
            disabled={cannotJoin}
          >
            {joining
              ? "Joining..."
              : invalidMeeting
                ? "Meeting not found"
                : endedMeeting
                  ? "Meeting ended"
                  : closedMeeting
                    ? "Join window closed"
                  : "Join live room"}
          </button>
          <button
            className="btn btn-outline"
            onClick={copyLink}
            disabled={loadingMeeting || invalidMeeting || closedMeeting}
          >
            Copy invite link
          </button>
        </div>
        {joining && (
          <p className="muted" role="status">
            Joining the room, please wait.
          </p>
        )}
                {notice && <p className="success" role="status">{notice}</p>}
      </div>
    );
  }

  return (
    <div className="room-page">
      <div className="card-top">
        <h1>{meeting ? meeting.title : "Live meeting"}</h1>
        <span className="badge">{code.toUpperCase()}{isLocked ? " · Locked" : ""}</span>
      </div>
      {notice && <p className="success" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="meeting-layout">
        <section>
          <div className="video-grid">
            <VideoTile stream={localStream} name={(user ? user.name : guestName) + " (You)"}
              muted badge={sharing ? "Sharing screen" : cameraOn ? "" : "Camera off"} />
            {participants.map((p) => (
              <VideoTile key={p.socketId} stream={p.cameraOn === false ? null : p.stream}
                name={p.name} badge={p.sharing ? "Sharing screen" : p.micOn === false ? "Muted" : ""} />
            ))}
          </div>

          <div className="button-row meeting-controls">
            <button className="btn btn-small" onClick={() => setMic(!micOn)}
              aria-label={micOn ? "Mute microphone" : "Unmute microphone"}>
              {micOn ? "Mute" : "Unmute"}
            </button>
            <button className="btn btn-small" onClick={toggleCamera}
              aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}>
              {cameraOn ? "Camera off" : "Camera on"}
            </button>
            <button className="btn btn-small" onClick={toggleShare}
              aria-label={sharing ? "Stop sharing screen" : "Share screen"}>
              {sharing ? "Stop share" : "Share"}
            </button>
            <button className="btn btn-small btn-outline" onClick={copyLink}
              aria-label="Copy invite link">Copy link</button>
            <button className="btn btn-small btn-danger" onClick={() => leaveRoom(true)}
              aria-label="Leave meeting">
              Leave
            </button>
          </div>

          {isHost && (
            <div className="card host-controls">
              <h3>Host controls</h3>
              <div className="button-row">
                <button className="btn btn-small btn-outline"
                  onClick={() => socketRef.current.emit("host-lock", !isLocked)}>
                  {isLocked ? "Unlock room" : "Lock room"}
                </button>
                <button className="btn btn-small btn-outline"
                  onClick={() => socketRef.current.emit("host-mute-all")}>
                  Mute everyone
                </button>
                <button className="btn btn-small btn-danger"
                  onClick={() => socketRef.current.emit("host-end")}>
                  End meeting for all
                </button>
              </div>
              {participants.map((p) => (
                <p key={p.socketId}>
                  {p.name}{" "}
                  <button className="btn btn-small btn-outline"
                    onClick={() => socketRef.current.emit("host-remove", p.socketId)}>
                    Remove
                  </button>
                </p>
              ))}
            </div>
          )}
          <p className="muted">
            Participants: You{participants.map((p) => ", " + p.name).join("")}
          </p>
        </section>

        <section className="card meeting-side">
          <div className="button-row">
            <button className={tab === "chat" ? "btn btn-small" : "btn btn-small btn-outline"}
              onClick={() => setTab("chat")}>Chat</button>
            <button className={tab === "code" ? "btn btn-small" : "btn btn-small btn-outline"}
              onClick={() => setTab("code")}>Code editor</button>
          </div>

          {tab === "chat" ? (
            <>
              <div className="chat-list" aria-live="polite">
                {chat.length === 0 && <p className="muted">No messages yet. Say hello.</p>}
                {chat.map((msg, index) => (
                  <p key={index}>
                    <strong>{msg.senderName}</strong>{" "}
                    <span className="muted">
                      {new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <br />{msg.text}
                  </p>
                ))}
              </div>
              <div className="button-row">
                {["👍", "👏", "😀", "❓"].map((emoji) => (
                  <button key={emoji} type="button" className="btn btn-small btn-outline"
                    onClick={() => setChatText(chatText + emoji)}>{emoji}</button>
                ))}
              </div>
              <form onSubmit={sendChat} className="chat-form">
                <label htmlFor="chat-input">Message</label>
                <input id="chat-input" value={chatText} maxLength="1000"
                  placeholder="Type message"
                  onChange={(e) => setChatText(e.target.value)} />
                <button className="btn btn-small" type="submit">Send</button>
              </form>
            </>
          ) : (
            <>
              <label htmlFor="code-language">Language</label>
              <select id="code-language" value={language}
                onChange={(e) => changeCode(STARTERS[e.target.value], e.target.value)}>
                {LANGUAGES.map((lang) => <option key={lang} value={lang}>{lang}</option>)}
              </select>
              <label htmlFor="shared-code">Shared code</label>
              <textarea id="shared-code" className="code-editor" rows="12" value={codeText}
                spellCheck="false"
                onChange={(e) => changeCode(e.target.value, language)} />
              <button className="btn btn-small" onClick={runCode}>Run code</button>
              {output && <pre className="code-output">{output}</pre>}
            </>
          )}
        </section>
      </div>
      <p><Link to="/meetings">Back to Live Meetings</Link></p>
    </div>
  );
}

export default MeetingRoom;
