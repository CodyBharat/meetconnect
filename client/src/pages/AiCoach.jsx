import { useState } from "react";
import { api } from "../services/api";

// AI Interview Coach page.
// User picks a topic and mode, backend sends the reply.
function AiCoach() {
  const [topic, setTopic] = useState("React");
  const [mode, setMode] = useState("question");
  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSend(e) {
    e.preventDefault();
    setError("");

    if ((mode === "doubt" || mode === "feedback") && !message.trim()) {
      setError("Please write your message first.");
      return;
    }

    const userText =
      mode === "question"
        ? "Give me a " + topic + " practice question"
        : message.trim();

    // Functional update, so we never append to an old copy of the chat
    setChat((old) => [...old, { from: "user", text: userText }]);
    setLoading(true);

    try {
      const res = await api.post("/ai/coach", {
        topic,
        mode,
        message: message.trim(),
      });
      setChat((old) => [
        ...old,
        { from: "coach", text: res.data.reply, replyMode: res.data.mode },
      ]);
      setMessage("");
    } catch (err) {
      // The user's message stays in the chat; only the reply failed.
      setError(err.message);
    } finally {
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
                <strong>Check my answer</strong> — write your answer and
                get feedback on it.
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
                Demo mode: live AI answers will start after the API key is
                added.
              </p>
            )}
          </div>
        ))}
        {loading && <p className="muted">AI Coach is thinking...</p>}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <form className="card" onSubmit={handleSend}>
        <label htmlFor="coach-topic">Topic</label>
        <select
          id="coach-topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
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
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        >
          <option value="question">Practice question</option>
          <option value="doubt">Ask a doubt</option>
          <option value="feedback">Check my answer</option>
        </select>

        {mode !== "question" && (
          <>
            <label htmlFor="coach-message">
              {mode === "doubt" ? "Your doubt" : "Your answer"}
            </label>
            <textarea
              id="coach-message"
              rows="4"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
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

        <button className="btn btn-full" type="submit" disabled={loading}>
          {loading ? "Sending..." : "Send"}
        </button>
      </form>
    </div>
  );
}

export default AiCoach;
