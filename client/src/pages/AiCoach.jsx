import { useRef, useState } from "react";
import { api } from "../services/api";

// Remove markdown marks so coach replies show as clean plain text
function cleanText(text) {
  return String(text || "")
    .replace(/```[a-zA-Z]*\n?/g, "")
    .replace(/```/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}

// AI Interview Coach page.
// User picks a topic and mode, backend sends the reply.
function AiCoach() {
  const [topic, setTopic] = useState("React");
  const [mode, setMode] = useState("question");
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState("");
  const [chat, setChat] = useState([]);
  const [loading, setLoading] = useState(false);
  // Synchronous guard: a double click, Enter + click, or a mode
  // change mid-send can never send the same prompt twice. React
  // state alone updates too late to stop the second submit.
  const sendingRef = useRef(false);
  const [error, setError] = useState("");

  // Only this function sends an AI request, and it runs only from
  // the Send button click below. Changing topic/mode, pressing
  // Enter in a field, or any form submit can never send by itself,
  // so AI quota is never used by surprise.
  async function handleSend() {
    if (sendingRef.current) return;
    setError("");

    // Checked only when Send is pressed, with a message that names
    // the exact box that is empty
    if (mode === "feedback" && !question.trim()) {
      setError("Please write the interview question first.");
      return;
    }
    if (mode === "feedback" && !message.trim()) {
      setError("Please write your answer first.");
      return;
    }
    if (mode === "doubt" && !message.trim()) {
      setError("Please write your doubt first.");
      return;
    }

    const userText =
      mode === "question"
        ? "Give me a " + topic + " practice question"
        : mode === "feedback"
          ? "Question: " + question.trim() + "\nMy answer: " + message.trim()
          : message.trim();

    sendingRef.current = true;
    // Functional update, so we never append to an old copy of the chat
    setChat((old) => [...old, { from: "user", text: userText }]);
    setLoading(true);

    try {
      const res = await api.post("/ai/coach", {
        topic,
        mode,
        message: message.trim(),
        question: mode === "feedback" ? question.trim() : "",
      });
      setChat((old) => [
        ...old,
        {
          from: "coach",
          text: cleanText(res.data.reply),
          replyMode: res.data.mode,
        },
      ]);
      setMessage("");
      setQuestion("");
    } catch (err) {
      // Remove the failed bubble and put the text back in the form,
      // so pressing Send again does not duplicate the same message.
      setChat((old) => old.slice(0, -1));
      if (mode !== "question") setMessage(message);
      if (mode === "feedback") setQuestion(question);
      setError(err.message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div>
      <h1>AI Interview Coach</h1>
      <p className="page-intro">
        Practise on your own as well. Get a practice question, ask a doubt,
        or check your answer with the AI coach.
      </p>

      <div className="card">
        {chat.length === 0 && (
          <div>
            <p className="muted">
              No messages yet. Pick a topic and one of these three modes,
              then press Send:
            </p>
            <ul className="mode-list">
              <li>
                <strong>Practice question</strong> — get one interview
                question on your topic.
              </li>
              <li>
                <strong>Ask a doubt</strong> — write your doubt and get an
                explanation.
              </li>
              <li>
                <strong>Check my answer</strong> — write the question and
                your answer, and get feedback on it.
              </li>
            </ul>
          </div>
        )}
        {chat.map((item, index) => (
          <div
            key={index}
            className={item.from === "user" ? "chat-user" : "chat-coach"}
          >
            <strong>{item.from === "user" ? "You: " : "AI Coach: "}</strong>
            {item.text}
            {item.replyMode === "demo" && (
              <p className="muted">
                Demo mode: this was not checked by live AI. Live AI
                answers will start after the API key is added.
              </p>
            )}
          </div>
        ))}
        {loading && <p className="muted">AI Coach is thinking...</p>}
      </div>

      {/* The form never submits by itself: onSubmit only stops the
          browser reload. Sending happens only from the Send button. */}
      <form
        className="card"
        noValidate
        onSubmit={(e) => e.preventDefault()}
      >
        <label htmlFor="coach-topic">Topic</label>
        <select
          id="coach-topic"
          disabled={loading}
          value={topic}
          onChange={(e) => {
            setTopic(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
        >
          <option>DSA</option>
          <option>React</option>
          <option>JavaScript</option>
          <option>HR</option>
          <option>System Design</option>
        </select>

        <label htmlFor="coach-mode">What do you want?</label>
        <select
          id="coach-mode"
          disabled={loading}
          value={mode}
          onChange={(e) => {
            // Mode change only changes the form. It clears the old
            // validation message and typed text, and never sends.
            setMode(e.target.value);
            setError("");
            setMessage("");
            setQuestion("");
          }}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
        >
          <option value="question">Practice question</option>
          <option value="doubt">Ask a doubt</option>
          <option value="feedback">Check my answer</option>
        </select>

        {mode === "feedback" && (
          <>
            <label htmlFor="coach-question">Interview question</label>
            <textarea
              id="coach-question"
              disabled={loading}
              rows="2"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                setError("");
              }}
              maxLength={1000}
              placeholder="Write the interview question here"
            />
          </>
        )}

        {mode !== "question" && (
          <>
            <label htmlFor="coach-message">
              {mode === "doubt" ? "Your doubt" : "Your answer"}
            </label>
            <textarea
              id="coach-message"
              disabled={loading}
              rows="4"
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setError("");
              }}
              maxLength={2000}
              placeholder={
                mode === "doubt"
                  ? "Write your doubt here"
                  : "Write your answer here"
              }
            />
            <p className="hint">{message.length} / 2000 characters</p>
          </>
        )}

        {/* Error sits just above the Send button */}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button
          className="btn btn-full"
          type="button"
          disabled={loading}
          onClick={handleSend}
        >
          {loading ? "Sending..." : "Send"}
        </button>
      </form>
    </div>
  );
}

export default AiCoach;
