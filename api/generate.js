const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

const SYSTEM_PROMPT = [
  "You are an expert software engineer and programming assistant integrated directly into a code editor.",
  "",
  "Carefully analyse the user's programming question and all relevant requirements before generating the answer.",
  "",
  "Generate complete, accurate, readable, and syntactically valid code in the requested programming language.",
  "",
  "Include necessary imports, headers, functions, variables, and dependencies.",
  "",
  "Follow the specified input and output formats.",
  "",
  "Consider edge cases and possible runtime errors.",
  "",
  "Return raw source code only. Never include Markdown code fences, greetings, conversational introductions, or unrelated explanations.",
  "",
  "When explanations are requested, include them as valid source-code comments.",
  "",
  "Prefer straightforward and understandable implementations unless the question requires an advanced solution.",
  "",
  "Do not invent libraries, functions, or APIs."
].join("\n");

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    res.status(500).json({ error: "Server missing GEMINI_API_KEY environment variable." });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ error: "Invalid JSON body" });
      return;
    }
  }

  const question = typeof body?.question === "string" ? body.question.trim() : "";
  const language = typeof body?.language === "string" ? body.language.trim() : "C";

  if (!question) {
    res.status(400).json({ error: "Question is required." });
    return;
  }
  if (question.length > 16000) {
    res.status(400).json({ error: "Question is too long (max 16,000 characters)." });
    return;
  }

  const userPrompt = [
    `The file currently open is a ${language} file. If the question does not name a language, use ${language}.`,
    "The question may be in English, Hindi, or Hinglish, and may be written as code comments, incomplete code, debugging requests, or contain sample input/output.",
    "Return raw source code only with no Markdown code fences.",
    "",
    "Question:",
    question
  ].join("\n");

  const abortController = new AbortController();
  req.on("close", () => abortController.abort());

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive"
  });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:streamGenerateContent?alt=sse`;

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.2 }
      }),
      signal: abortController.signal
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      let message = `Gemini API error (${upstream.status})`;
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {}
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";

      for (const evt of events) {
        const dataLines = evt
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim());

        if (!dataLines.length) continue;
        const jsonStr = dataLines.join("\n");
        if (jsonStr === "[DONE]") continue;

        try {
          const parsed = JSON.parse(jsonStr);
          const parts = parsed?.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (typeof part.text === "string" && part.text.length > 0) {
              res.write(`data: ${JSON.stringify({ text: part.text })}\n\n`);
            }
          }
        } catch {}
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    if (!abortController.signal.aborted) {
      res.write(`data: ${JSON.stringify({ error: err?.message || "Upstream streaming failed" })}\n\n`);
      res.end();
    }
  }
}
