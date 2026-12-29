const express = require("express");
const auth = require("../middleware/auth");

const router = express.Router();

const topics = ["DSA", "React", "JavaScript", "HR", "System Design"];
const modes = ["question", "doubt", "feedback"];

// Small built-in questions for demo mode (when no API key is added).
const demoQuestions = {
  DSA: [
    "What is the difference between an array and a linked list?",
    "How do you find the second largest number in an array?",
    "What is binary search? When can we use it?",
    "What is the time complexity of bubble sort?",
  ],
  React: [
    "What is the difference between state and props in React?",
    "What does the useEffect hook do?",
    "Why do we give a key when we show a list in React?",
    "What is a component in React?",
  ],
  JavaScript: [
    "What is the difference between let, const and var?",
    "What is a promise in JavaScript?",
    "What does the map function do on an array?",
    "What is the difference between == and === ?",
  ],
  HR: [
    "Tell me about yourself.",
    "Why do you want this job?",
    "What is your biggest strength?",
    "Where do you see yourself after two years?",
  ],
  "System Design": [
    "How will you design a simple URL shortener?",
    "What is the difference between SQL and NoSQL databases?",
    "What is caching? Why do we use it?",
    "How will you design a login system for a website?",
  ],
};

// One simple tip for each topic, used in demo mode.
const demoTips = {
  DSA: "Tip: first explain your idea in simple words, then talk about time complexity.",
  React: "Tip: give a small example from your own project when you answer.",
  JavaScript: "Tip: explain the concept, then write a 2-3 line example.",
  HR: "Tip: keep your answer short, honest and positive.",
  "System Design":
    "Tip: start with the main features, then draw boxes for frontend, backend and database.",
};

// Remove markdown marks so the reply shows as clean plain text
function cleanReply(text) {
  return String(text || "")
    .replace(/```[a-zA-Z]*\n?/g, "")
    .replace(/```/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}

// Ask Google Gemini for a reply. Key goes in a header, never in the URL.
async function askGemini(topic, mode, message, question) {
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent";

  let task = "";
  if (mode === "question") {
    task = "Give me one " + topic + " mock interview question. Only the question.";
  } else if (mode === "doubt") {
    task = "Answer this " + topic + " doubt in simple words: " + message;
  } else {
    task =
      "Check my " +
      topic +
      " interview answer. The question was: " +
      (question || "not given") +
      ". My answer is: " +
      message +
      ". Tell me what is good and one thing to improve.";
  }

  const prompt =
    "You are a friendly mock interview coach for students. " +
    task +
    " Keep the answer short and simple. Plain text only, no markdown.";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error("Gemini API error");
    }

    const data = await response.json();
    const parts =
      (data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts) ||
      [];
    const reply = parts
      .map((part) => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      throw new Error("Empty reply from Gemini");
    }
    return cleanReply(reply);
  } finally {
    clearTimeout(timer);
  }
}

// Small per-user limit so one account cannot use all AI quota
// by pressing Send again and again.
const aiRequests = new Map();
function aiRateLimited(userId) {
  const now = Date.now();
  const recent = (aiRequests.get(String(userId)) || []).filter(
    (time) => now - time < 60 * 1000
  );
  if (recent.length >= 10) return true;
  recent.push(now);
  aiRequests.set(String(userId), recent);
  return false;
}

// POST /api/ai/coach - AI Interview Coach (login required)
router.post("/coach", auth, async (req, res) => {
  const body = req.body || {};
  const topic = body.topic;
  const mode = body.mode;
  if (body.message !== undefined && typeof body.message !== "string") {
    return res
      .status(400)
      .json({ success: false, message: "Message should be text" });
  }
  const message = (body.message || "").trim();
  if (body.question !== undefined && typeof body.question !== "string") {
    return res
      .status(400)
      .json({ success: false, message: "Question should be text" });
  }
  const question = (body.question || "").trim();
  if (question.length > 1000) {
    return res
      .status(400)
      .json({ success: false, message: "Question is too long" });
  }

  if (!topics.includes(topic)) {
    return res
      .status(400)
      .json({ success: false, message: "Please select a valid topic" });
  }
  if (!modes.includes(mode)) {
    return res
      .status(400)
      .json({ success: false, message: "Please select a valid mode" });
  }
  if (mode === "feedback" && !question) {
    return res
      .status(400)
      .json({ success: false, message: "Please write the interview question first" });
  }
  if ((mode === "doubt" || mode === "feedback") && !message) {
    return res
      .status(400)
      .json({ success: false, message: "Please write your message first" });
  }
  if (message.length > 2000) {
    return res
      .status(400)
      .json({ success: false, message: "Message is too long" });
  }

  if (aiRateLimited(req.user._id)) {
    return res.status(429).json({
      success: false,
      message: "Too many AI requests. Please wait one minute and try again.",
    });
  }

  // No API key yet: honest demo mode with built-in questions.
  if (!process.env.GEMINI_API_KEY) {
    let reply = "";
    if (mode === "question") {
      const list = demoQuestions[topic];
      reply = list[Math.floor(Math.random() * list.length)];
    } else {
      reply =
        "This is demo mode, so your text was not checked by live AI. " +
        "Live AI answers will start after the API key is added. " +
        demoTips[topic];
    }
    return res.json({ success: true, data: { reply, mode: "demo" } });
  }

  // API key is added: ask Gemini.
  try {
    const reply = await askGemini(topic, mode, message, question);
    return res.json({ success: true, data: { reply, mode: "ai" } });
  } catch (error) {
    return res.status(502).json({
      success: false,
      message: "AI coach is not answering right now. Please try again.",
    });
  }
});

module.exports = router;
