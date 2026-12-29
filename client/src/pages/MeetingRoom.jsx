import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import { api, SOCKET_URL } from "../services/api";
import { useAuth } from "../context/AuthContext";
import {
  joinState,
  friendlyDateTime,
  isInstantMeetingExpired,
} from "../utils/meetingTime";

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
    if (ref.current) ref.current.srcObject = stream || null;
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
  const { user, loading: authLoading } = useAuth();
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
  const [noticeIsError, setNoticeIsError] = useState(false);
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
  // True from the first Leave tap, so Leave shows "Leaving..." and
  // cannot be tapped again while the room closes.
  const [leaving, setLeaving] = useState(false);
  // In-page End confirmation. A native confirm() dialog can be
  // auto-dismissed by some browsers/automation, so the host gets
  // clear Cancel / End for all buttons inside the page instead.
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [ending, setEnding] = useState(false);
  const [now, setNow] = useState(new Date());

  const socketRef = useRef(null);
  const peersRef = useRef({}); // socketId -> RTCPeerConnection
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const codeTimerRef = useRef(null);
  const joinTimerRef = useRef(null);
  const joinedRef = useRef(false);
  const leavingRef = useRef(false);
  const errorRef = useRef(null);
  const previewRef = useRef(null);
  const mediaBusyRef = useRef(false);
  const codeDirtyRef = useRef(false);
  const joinPayloadRef = useRef(null);

  // Re-check the clock so a scheduled room opens on time
  // without the user reloading the lobby page.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Show the pre-join camera preview as soon as the camera stream
  // exists, so the user can check framing before joining.
  useEffect(() => {
    if (previewRef.current && localStream) {
      previewRef.current.srcObject = localStream;
    }
  }, [localStream, cameraOn, joined]);

  // If the meeting turns out ended/expired/not found while the
  // preview is on, stop the camera and mic straight away.
  useEffect(() => {
    if (joined) return;
    const scheduledState =
      meeting && meeting.scheduledAt
        ? joinState(meeting.scheduledAt, now)
        : null;
    const unusable =
      meetingEnded ||
      (meeting && (meeting.endedAt || isInstantMeetingExpired(meeting))) ||
      (scheduledState && !scheduledState.canJoin) ||
      (!loadingMeeting && loadError);
    if (unusable && localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setCameraOn(false);
      setMicOn(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meeting, meetingEnded, loadError, loadingMeeting, joined, now]);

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
    setShowEndConfirm(false);
    setEnding(false);
    setMeetingEnded(true);
    setMeeting((old) =>
      old ? { ...old, endedAt: old.endedAt || new Date().toISOString() } : old
    );
  }

  function showNotice(message, isError = false) {
    setNotice(message);
    setNoticeIsError(isError);
  }

  // Stop and remove tracks of one kind ("video" or "audio").
  // Used when a pre-join toggle goes off, so the camera light and
  // microphone really turn off, not only hide.
  function stopLocalTracks(kind) {
    if (!localStreamRef.current) return;
    localStreamRef.current
      .getTracks()
      .filter((t) => !kind || t.kind === kind)
      .forEach((t) => {
        t.stop();
        localStreamRef.current.removeTrack(t);
      });
    const remaining = localStreamRef.current.getTracks();
    if (remaining.length === 0) {
      localStreamRef.current = null;
      setLocalStream(null);
    } else {
      // New stream object so React and the preview video update
      localStreamRef.current = new MediaStream(remaining);
      setLocalStream(localStreamRef.current);
    }
  }

  // Joining failed: stop waiting and allow a fresh try. The
  // pre-join preview stays on for a normal failure so the user can
  // retry without a second permission prompt; it is stopped only
  // when the meeting itself is ended/expired.
  function failJoin(message, stopPreview = false) {
    clearTimeout(joinTimerRef.current);
    setJoining(false);
    setError(message);
    if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
    if (stopPreview) {
      stopLocalTracks();
      setCameraOn(false);
      setMicOn(false);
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
    // New stream object so the preview/room video re-attaches when
    // a track is added to a stream that already existed (for
    // example camera added after microphone in the lobby).
    localStreamRef.current = new MediaStream(
      localStreamRef.current.getTracks()
    );
    setLocalStream(localStreamRef.current);
    // Send the new track to everyone already in the room
    Object.entries(peersRef.current).forEach(([socketId, pc]) => {
      stream.getTracks().forEach((track) => {
        // While sharing, the video sender carries the screen.
        // Turning camera on must not replace the shared screen.
        if (track.kind === "video" && screenStreamRef.current) return;
        const sender = pc.getSenders().find(
          (s) => s.track && s.track.kind === track.kind
        );
        if (sender) sender.replaceTrack(track).catch(() => {});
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

  // Pre-join toggles really start/stop the devices in the lobby.
  // The same stream is reused when joining, so the browser asks
  // for permission only once.
  async function togglePrejoinCamera() {
    if (joining || joinedRef.current || mediaBusyRef.current) return;
    mediaBusyRef.current = true;
    try {
    if (cameraOn) {
      setCameraOn(false);
      stopLocalTracks("video");
      return;
    }
    try {
      await getLocalStream(false, true);
      setCameraOn(true);
      showNotice("");
    } catch (e) {
      setCameraOn(false);
      showNotice("Camera not allowed by the browser. You can still join with chat and code.", true);
    }
    } finally {
      mediaBusyRef.current = false;
    }
  }

  async function togglePrejoinMic() {
    if (joining || joinedRef.current || mediaBusyRef.current) return;
    mediaBusyRef.current = true;
    try {
    if (micOn) {
      setMicOn(false);
      stopLocalTracks("audio");
      return;
    }
    try {
      await getLocalStream(true, false);
      setMicOn(true);
      showNotice("");
    } catch (e) {
      setMicOn(false);
      showNotice("Microphone not allowed by the browser. You can still join with chat and code.", true);
    }
    } finally {
      mediaBusyRef.current = false;
    }
  }

  async function joinRoom() {
    if (joining || joinedRef.current) return; // no double joins
    if (meetingEnded || (meeting && meeting.endedAt)) return; // ended alert already shows
    if (meeting && isInstantMeetingExpired(meeting)) return; // expired alert already shows
    if (meeting && meeting.scheduledAt && !joinState(meeting.scheduledAt).canJoin) {
      return setError("Join opens 15 minutes before the scheduled time.");
    }
    setError("");
    const name = user ? user.name : guestName.trim();
    if (!name) return setError("Please enter your name to join as guest.");
    setJoining(true);
    leavingRef.current = false;
    setLeaving(false);
    showNotice("");
    // Only ask for camera/mic the user switched on before joining.
    // Both off means no permission prompt at all.
    let joinMic = micOn;
    let joinCamera = cameraOn;
    // Reuse the lobby preview stream: only ask the browser for a
    // device that is switched on but has no track yet.
    const haveMic = !!(
      localStreamRef.current &&
      localStreamRef.current.getAudioTracks().length
    );
    const haveCamera = !!(
      localStreamRef.current &&
      localStreamRef.current.getVideoTracks().length
    );
    try {
      await getLocalStream(joinMic && !haveMic, joinCamera && !haveCamera);
    } catch (e) {
      showNotice("Camera/microphone not allowed. You joined with chat and code only.", true);
      joinMic = haveMic;
      joinCamera = haveCamera;
      setMicOn(haveMic);
      setCameraOn(haveCamera);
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
    joinPayloadRef.current = {
      code, name, token: localStorage.getItem("meetconnect_token"),
      micOn: joinMic, cameraOn: joinCamera,
    };
    let firstConnect = true;
    socket.on("connect", () => {
      // After a network drop Socket.io reconnects with a new id.
      // Join the room again with current media state instead of
      // staying on screen while the server thinks we left.
      socket.emit("join-meeting", {
        ...joinPayloadRef.current,
        micOn: firstConnect ? joinMic : micOn,
        cameraOn: firstConnect ? joinCamera : cameraOn,
      });
      firstConnect = false;
    });
    socket.on("disconnect", () => {
      if (joinedRef.current && !leavingRef.current) {
        showNotice("Connection lost. Trying to reconnect...", true);
      }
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
      // Stale lobby (meeting ended/expired after this page loaded):
      // disable Join at once instead of re-enabling it after error.
      if (/ended/i.test(msg || "")) {
        markMeetingEnded();
        failJoin("", true); // ended alert shows; no duplicate banner
      } else if (/expired/i.test(msg || "")) {
        setMeeting((old) => (old ? { ...old, expired: true } : old));
        failJoin("", true); // expired alert shows
      } else {
        failJoin(msg);
      }
    });
    socket.on("joined", (data) => {
      clearTimeout(joinTimerRef.current);
      clearTimeout(codeTimerRef.current);
      codeDirtyRef.current = false;
      setJoining(false);
      setError(""); // joined fine: clear any earlier warning banner
      joinedRef.current = true;
      leavingRef.current = false;
      setLeaving(false);
      showNotice("");
      setParticipants([]);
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
    socket.on("notice", (msg) => showNotice(msg, /could not|not sent|no longer/i.test(msg || "")));
    socket.on("chat-message", (msg) => setChat((old) => [...old, msg]));
    socket.on("code-change", ({ codeText: newCode, codeLanguage }) => {
      // Do not overwrite code this user is actively typing. Their
      // pending save will share the newest local version shortly.
      if (codeDirtyRef.current) return;
      setCodeText(newCode); setLanguage(codeLanguage);
      setOutput("");
    });
    socket.on("code-output", ({ name: fromName, output: out }) =>
      setOutput(fromName + " ran the code:\n" + out));
    socket.on("media-state", (data) => {
      setParticipants((old) =>
        old.some((p) => p.socketId === data.socketId)
          ? old.map((p) => (p.socketId === data.socketId ? { ...p, ...data } : p))
          : old
      );
    });
    socket.on("lock-changed", (locked) => setIsLocked(locked));
    socket.on("mute-request", () => setMic(false));
    socket.on("removed", (msg) => { setError(msg); leaveRoom(false); });
    socket.on("replaced", (msg) => { setError(msg); leaveRoom(false); });
    socket.on("meeting-ended", () => {
      // Mark ended before leaving, so the lobby that renders next
      // already has Join/Copy disabled. The lobby alert ("This
      // meeting has ended.") is the message, so no duplicate notice.
      markMeetingEnded();
      showNotice("");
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
    if (mediaBusyRef.current) return;
    mediaBusyRef.current = true;
    try {
    if (on && !(localStreamRef.current &&
        localStreamRef.current.getAudioTracks().length)) {
      try { await getLocalStream(true, false); }
      catch (e) { showNotice("Microphone not allowed by the browser.", true); return; }
    }
    setMicOn(on);
    if (!on) stopLocalTracks("audio"); // mic really off, not only muted
    emitMedia(on, cameraOn, sharing);
    } finally {
      mediaBusyRef.current = false;
    }
  }

  async function toggleCamera() {
    if (mediaBusyRef.current) return;
    mediaBusyRef.current = true;
    try {
    const on = !cameraOn;
    if (on && !(localStreamRef.current &&
        localStreamRef.current.getVideoTracks().length)) {
      try { await getLocalStream(false, true); }
      catch (e) { showNotice("Camera not allowed by the browser.", true); return; }
    }
    setCameraOn(on);
    if (!on && !sharing) stopLocalTracks("video"); // camera light off
    if (!on && sharing && localStreamRef.current) {
      // While sharing, keep the track so Stop share can restore it
      localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = false; });
    }
    if (on && localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = true; });
    }
    emitMedia(micOn, on, sharing);
    } finally {
      mediaBusyRef.current = false;
    }
  }

  async function toggleShare() {
    if (sharing) return stopShare();
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = screen;
      const screenTrack = screen.getVideoTracks()[0];
      Object.entries(peersRef.current).forEach(([socketId, pc]) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
        if (sender) {
          sender.replaceTrack(screenTrack).catch(() => {});
        } else {
          // Camera was off, so there is no video sender yet. Add
          // the screen track and renegotiate, otherwise nobody
          // else would ever see the shared screen.
          pc.addTrack(screenTrack, screen);
          if (pc.signalingState === "stable" && socketRef.current) {
            pc.createOffer()
              .then((offer) => pc.setLocalDescription(offer))
              .then(() => socketRef.current.emit("signal", {
                to: socketId,
                data: { description: pc.localDescription },
              }))
              .catch(() => {});
          }
        }
      });
      setLocalStream(screen);
      setSharing(true);
      emitMedia(micOn, cameraOn, true);
      screenTrack.onended = stopShare;
    } catch (e) {
      showNotice("Screen sharing was cancelled or not allowed.", true);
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
      if (sender) {
        sender
          .replaceTrack(cameraOn && cameraTrack ? cameraTrack : null)
          .catch(() => {});
      }
    });
    setLocalStream(localStreamRef.current);
    setSharing(false);
    emitMedia(micOn, cameraOn, false);
  }

  function leaveRoom(goBack = true) {
    // First tap wins: repeated taps (easy on a phone sticky bar)
    // do nothing, and the button shows "Leaving..." at once.
    if (goBack && leavingRef.current) return;
    if (goBack) {
      leavingRef.current = true;
      setLeaving(true);
    }
    try {
      clearTimeout(joinTimerRef.current);
      joinedRef.current = false;
      setJoining(false);
      Object.values(peersRef.current).forEach((pc) => {
        try { pc.close(); } catch (e) { /* already closed */ }
      });
      peersRef.current = {};
      if (socketRef.current) {
        try { socketRef.current.disconnect(); } catch (e) { /* ignore */ }
        socketRef.current = null;
      }
      stopLocalTracks();
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setSharing(false);
      setCameraOn(false);
      setMicOn(false);
      setShowEndConfirm(false);
      setEnding(false);
      setJoined(false);
      setParticipants([]);
    } finally {
      // Navigate promptly even if some cleanup step was slow.
      if (goBack) navigate(user ? "/meetings" : "/");
    }
  }

  function endMeetingForAll() {
    if (ending || !socketRef.current) return;
    setEnding(true);
    socketRef.current.emit("host-end");
    setTimeout(() => {
      // If the server never confirms, allow the host to retry
      // instead of leaving Ending... disabled forever.
      setEnding((old) => {
        if (old) showNotice("Meeting could not be ended. Please try again.", true);
        return false;
      });
    }, 8000);
    // The server replies with "meeting-ended" to everyone in the
    // room, including the host. That handler marks the meeting
    // ended at once, so the lobby Join button is grey/disabled
    // without a reload.
  }

  function sendChat(event) {
    event.preventDefault();
    const text = chatText.trim();
    if (!text || !socketRef.current) return;
    socketRef.current.emit("chat-message", text, (result) => {
      if (result && result.ok) {
        setChatText((old) => (old.trim() === text ? "" : old));
      }
      // On failure the typed text stays, so it can be sent again.
    });
  }

  function changeCode(newCode, newLanguage) {
    setCodeText(newCode);
    setLanguage(newLanguage);
    setOutput("");
    codeDirtyRef.current = true;
    clearTimeout(codeTimerRef.current);
    codeTimerRef.current = setTimeout(() => {
      codeDirtyRef.current = false;
      if (socketRef.current) {
        socketRef.current.emit("code-change", { codeText: newCode, codeLanguage: newLanguage });
      }
    }, 300);
  }

  function changeLanguage(newLanguage) {
    const starters = Object.values(STARTERS);
    const isStarter = starters.includes(codeText) || !codeText.trim();
    // Changing language must not delete code the room wrote.
    changeCode(isStarter ? STARTERS[newLanguage] : codeText, newLanguage);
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
    const formatValue = (value) => {
      if (typeof value === "string") return value;
      try {
        const text = JSON.stringify(value);
        return text === undefined ? String(value) : text;
      } catch (error) {
        return String(value);
      }
    };
    const addLog = (...args) =>
      logs.push(args.map(formatValue).join(" ").slice(0, 2000));
    const fakeConsole = {
      log: addLog,
      info: addLog,
      warn: addLog,
      error: addLog,
      table: addLog,
    };
    try {
      // Small student-level runner for practice code only
      new Function("console", codeText)(fakeConsole);
      if (logs.length === 0) logs.push("Code ran with no output.");
    } catch (error) {
      logs.push("Error: " + error.message);
    }
    const result = logs.join("\n").slice(0, 4000);
    setOutput(result);
    if (socketRef.current) socketRef.current.emit("code-output", result);
  }

  function copyLink() {
    if (
      !meeting ||
      loadError ||
      meetingEnded ||
      meeting.endedAt ||
      isInstantMeetingExpired(meeting)
    ) {
      return;
    }
    const link = window.location.origin + "/meet/" + code.toUpperCase();
    if (!navigator.clipboard) {
      showNotice("Copy this meeting link: " + link, true);
      return;
    }
    navigator.clipboard
      .writeText(link)
      .then(() => showNotice("Meeting link copied: " + link))
      .catch(() => showNotice("Copy this meeting link: " + link, true));
  }

  if (!joined) {
    const state = meeting && meeting.scheduledAt
      ? joinState(meeting.scheduledAt, now)
      : null;
    const invalidMeeting = !loadingMeeting && (!meeting || !!loadError);
    const endedMeeting = meetingEnded || !!(meeting && meeting.endedAt);
    const expiredMeeting = !!(
      meeting && !endedMeeting && isInstantMeetingExpired(meeting)
    );
    const closedMeeting = !!(
      endedMeeting ||
      expiredMeeting ||
      (meeting && state && state.state === "closed")
    );
    const tooEarly = !!(
      meeting && state && state.state === "upcoming" && !closedMeeting
    );
    const isMeetingHost =
      user && meeting && meeting.hostId && String(meeting.hostId) === String(user.id);
    const lockedForMe = !!(meeting && meeting.isLocked && !isMeetingHost);
    const cannotJoin =
      joining ||
      authLoading ||
      loadingMeeting ||
      invalidMeeting ||
      closedMeeting ||
      tooEarly ||
      lockedForMe;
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
            {/* Ended/expired rooms get only their ended/expired
                alert below. Never also say "Starting soon - join
                now" for a room that cannot be joined. */}
            {!endedMeeting && !expiredMeeting && (
              <p
                className={state.canJoin ? "join-label join-label-live" : "join-label"}
                role="status"
              >
                {state.label}
              </p>
            )}
          </>
        )}
        {endedMeeting && (
          <p className="alert" role="alert">This meeting has ended.</p>
        )}
        {tooEarly && (
          <p className="warning" role="status">
            Join opens 15 minutes before the scheduled time. You can copy
            the invite link now and come back then.
          </p>
        )}
        {expiredMeeting && (
          <p className="alert" role="alert">
            This meeting link has expired. Instant meeting links work
            for 2 hours. Please create a new meeting.
          </p>
        )}
        {meeting && meeting.isLocked && !endedMeeting && !expiredMeeting && (
          <p className="muted">
            {isMeetingHost
              ? "This room is locked. As host, you can still join."
              : "This room is locked by the host. Only the host can join now."}
          </p>
        )}
        {invalidMeeting && (
          <>
            <p className="alert" role="alert">
              {loadError || "Meeting not found. Please check the code or link."}
            </p>
            <p><Link to={user ? "/meetings" : "/"}>{user ? "Back to Live Meetings" : "Back to Home"}</Link></p>
          </>
        )}
        {!user && !authLoading && (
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
            aria-pressed={cameraOn} onClick={togglePrejoinCamera}>
            Camera: {cameraOn ? "On" : "Off"}
          </button>
          <button type="button" className="btn btn-outline" disabled={cannotJoin}
            aria-pressed={micOn} onClick={togglePrejoinMic}>
            Microphone: {micOn ? "On" : "Off"}
          </button>
        </div>
        {cameraOn && localStream && (
          <div className="prejoin-preview">
            <video ref={previewRef} autoPlay playsInline muted
              aria-label="Camera preview" />
            <p className="hint">
              This is your camera preview. Only you can see it before
              joining. Microphone is {micOn ? "on" : "off"}.
            </p>
          </div>
        )}
        {cameraOn && !localStream && (
          <p className="hint" role="status">Starting camera preview...</p>
        )}
        {!cameraOn && micOn && (
          <p className="hint" role="status">
            Microphone is on. Camera is off, so there is no preview.
          </p>
        )}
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
            className={joining ? "btn btn-join btn-joining" : "btn btn-join"}
            onClick={joinRoom}
            disabled={cannotJoin}
          >
            {joining
              ? "Joining..."
              : invalidMeeting
                ? "Meeting not found"
                : endedMeeting
                  ? "Meeting ended"
                  : expiredMeeting
                    ? "Meeting expired"
                    : closedMeeting
                      ? "Join window closed"
                      : tooEarly
                        ? "Join opens 15 minutes before"
                        : lockedForMe
                          ? "Room locked"
                          : authLoading
                            ? "Checking login..."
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
                {notice && (
          <p className={noticeIsError ? "alert" : "success"} role="status">
            {notice}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="room-page">
      <div className="card-top">
        <h1>{meeting ? meeting.title : "Live meeting"}</h1>
        <span className="badge">{code.toUpperCase()}{isLocked ? " · Locked" : ""}</span>
      </div>
      {notice && (
          <p className={noticeIsError ? "alert" : "success"} role="status">
            {notice}
          </p>
        )}
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="meeting-layout">
        <section>
          <div className="video-grid">
            <VideoTile stream={cameraOn || sharing ? localStream : null} name={(user ? user.name : guestName) + " (You)"}
              muted badge={sharing ? "Sharing screen" : cameraOn ? "" : "Camera off"} />
            {participants.map((p) => (
              <VideoTile key={p.socketId} stream={p.cameraOn === false ? null : p.stream}
                name={p.name} badge={p.sharing ? "Sharing screen" : p.micOn === false ? "Muted" : ""} />
            ))}
          </div>

          <div className="button-row meeting-controls">
            <button className="btn btn-small" disabled={leaving} onClick={() => setMic(!micOn)}
              aria-label={micOn ? "Mute microphone" : "Unmute microphone"}>
              {micOn ? "Mute" : "Unmute"}
            </button>
            <button className="btn btn-small" disabled={leaving} onClick={toggleCamera}
              aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}>
              {cameraOn ? "Camera off" : "Camera on"}
            </button>
            <button className="btn btn-small" disabled={leaving} onClick={toggleShare}
              aria-label={sharing ? "Stop sharing screen" : "Share screen"}>
              {sharing ? "Stop share" : "Share"}
            </button>
            <button className="btn btn-small btn-outline" disabled={leaving} onClick={copyLink}
              aria-label="Copy invite link">Copy link</button>
            <button className="btn btn-small btn-danger" disabled={leaving}
              onClick={() => leaveRoom(true)}
              aria-label="Leave meeting">
              {leaving ? "Leaving..." : "Leave"}
            </button>
          </div>

          {isHost && (
            <div className="card host-controls">
              <h3>Host controls</h3>
              <div className="button-row">
                <button className="btn btn-small btn-outline"
                  onClick={() => socketRef.current && socketRef.current.emit("host-lock", !isLocked)}>
                  {isLocked ? "Unlock room" : "Lock room"}
                </button>
                <button className="btn btn-small btn-outline"
                  onClick={() => socketRef.current && socketRef.current.emit("host-mute-all")}>
                  Mute everyone
                </button>
                <button type="button" className="btn btn-small btn-danger"
                  disabled={ending}
                  aria-haspopup="dialog"
                  aria-expanded={showEndConfirm}
                  onClick={() => setShowEndConfirm(true)}>
                  End meeting for all
                </button>
              </div>
              {showEndConfirm && (
                <div className="end-confirm" role="alertdialog"
                  aria-labelledby="end-confirm-title"
                  aria-describedby="end-confirm-text">
                  <h4 id="end-confirm-title">End this meeting for everyone?</h4>
                  <p id="end-confirm-text">
                    Everyone will leave the room. This cannot be undone.
                  </p>
                  <div className="button-row end-confirm-actions">
                    <button type="button" className="btn btn-small btn-outline"
                      autoFocus disabled={ending}
                      onClick={() => setShowEndConfirm(false)}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-small btn-danger"
                      disabled={ending} onClick={endMeetingForAll}>
                      {ending ? "Ending..." : "End for all"}
                    </button>
                  </div>
                </div>
              )}
              {participants.map((p) => (
                <p key={p.socketId}>
                  {p.name}{" "}
                  <button className="btn btn-small btn-outline"
                    onClick={() => socketRef.current && socketRef.current.emit("host-remove", p.socketId)}>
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
                    onClick={() => setChatText((old) => (old + emoji).slice(0, 1000))}>{emoji}</button>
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
                onChange={(e) => changeLanguage(e.target.value)}>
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
