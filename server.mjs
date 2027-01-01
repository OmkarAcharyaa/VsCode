import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "0.0.0.0";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const ONLINECOMPILER_API_KEY = process.env.ONLINECOMPILER_API_KEY || "";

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

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4"
};

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;
const rateLimitMap = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (rateLimitMap.get(ip) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) {
    rateLimitMap.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  rateLimitMap.set(ip, timestamps);
  return false;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendSse(res, payload) {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Request body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function handleGenerate(req, res) {
  const clientIp = req.socket.remoteAddress || "unknown";
  if (isRateLimited(clientIp)) {
    sendJson(res, 429, { error: "Rate limit exceeded. Please try again shortly." });
    return;
  }

  if (!GEMINI_API_KEY) {
    sendJson(res, 500, { error: "Server missing GEMINI_API_KEY configuration." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, err.status || 400, { error: err.message || "Bad request" });
    return;
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  const language = typeof body.language === "string" ? body.language.trim() : "C";

  if (!question) {
    sendJson(res, 400, { error: "Question is required." });
    return;
  }
  if (question.length > 16000) {
    sendJson(res, 400, { error: "Question is too long (max 16,000 characters)." });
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
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:streamGenerateContent?alt=sse`;

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }]
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }]
          }
        ],
        generationConfig: {
          temperature: 0.2
        }
      }),
      signal: abortController.signal
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      let message = `Gemini API error (${upstream.status})`;
      try {
        const parsed = JSON.parse(errText);
        if (parsed?.error?.message) {
          message = parsed.error.message;
        }
      } catch {
        // Keep status message
      }
      sendSse(res, { error: message });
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
              sendSse(res, { text: part.text });
            }
          }
        } catch {
          // Ignore partial or non-JSON SSE comments
        }
      }
    }

    sendSse(res, { done: true });
    res.end();
  } catch (err) {
    if (!abortController.signal.aborted) {
      sendSse(res, { error: err?.message || "Upstream streaming failed" });
      res.end();
    }
  }
}

const ONLINECOMPILER_MAP = {
  c: "gcc-15",
  cpp: "g++-15",
  python: "python-3.14",
  java: "openjdk-25",
  javascript: "nodejs-24",
  typescript: "typescript-deno",
  sql: "sqlite-3",
  go: "go-1.27",
  rust: "rust-1.100",
  r: "r-4.6",
  csharp: "dotnet-csharp-10",
  php: "php-8.6",
  ruby: "ruby-4.0",
  kotlin: "kotlin-2.4",
  shell: "bash-5.2"
};

const WANDBOX_COMPILERS = {
  c: "gcc-13.2.0-c",
  cpp: "gcc-13.2.0",
  python: "cpython-3.14.10",
  java: "openjdk-jdk-22+36",
  javascript: "nodejs-20.17.0",
  typescript: "typescript-5.6.2",
  sql: "sqlite-3.46.1",
  go: "go-1.27.4",
  rust: "rust-1.100.0",
  r: "r-4.4.1"
};

async function runWithOnlineCompiler(language, code, stdin) {
  const compiler = ONLINECOMPILER_MAP[language];
  if (!ONLINECOMPILER_API_KEY || !compiler) return null;

  const upstream = await fetch("https://api.onlinecompiler.io/api/run-code-sync/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: ONLINECOMPILER_API_KEY
    },
    body: JSON.stringify({
      compiler,
      code,
      input: stdin || ""
    }),
    signal: AbortSignal.timeout(25_000)
  });

  if (!upstream.ok) {
    const text = await upstream.text();
    let msg = `OnlineCompiler error (${upstream.status})`;
    try {
      const j = JSON.parse(text);
      if (j?.error) msg = j.error;
    } catch {}
    throw new Error(msg);
  }

  const result = await upstream.json();
  return {
    ok: result.status === "success" && Number(result.exit_code ?? 0) === 0,
    status: String(result.exit_code ?? (result.status === "success" ? 0 : 1)),
    compiler,
    time: result.time || "",
    stdout: result.output || "",
    stderr: result.error || "",
    compilerOutput: "",
    compilerError: ""
  };
}

function runLocalProcess(cmd, args, stdin, timeoutMs = 10_000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({ ok: false, status: "1", stdout, stderr: stderr + "\nExecution timed out (10s)." });
      }
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      if (stdout.length < 64_000) stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 64_000) stderr += d.toString();
    });
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ ok: code === 0, status: String(code ?? 1), stdout, stderr });
      }
    });

    if (stdin) child.stdin.write(stdin);
    child.stdin.end();
  });
}

async function tryLocalRun(language, code, stdin) {
  if (language !== "javascript" && language !== "python") return null;
  const ext = language === "javascript" ? ".mjs" : ".py";
  const tmpFile = path.join(os.tmpdir(), `codescribe_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  try {
    fs.writeFileSync(tmpFile, code, "utf8");
    const cmd = language === "javascript" ? process.execPath : "python";
    const res = await runLocalProcess(cmd, [tmpFile], stdin);
    if (!res) return null;
    return {
      ok: res.ok,
      status: res.status,
      compiler: language === "javascript" ? `local-node-${process.version}` : "local-python",
      stdout: res.stdout,
      stderr: res.stderr,
      compilerOutput: "",
      compilerError: ""
    };
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {}
  }
}

async function handleRun(req, res) {
  const clientIp = req.socket.remoteAddress || "unknown";
  if (isRateLimited(clientIp)) {
    sendJson(res, 429, { error: "Rate limit exceeded. Please try again shortly." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req, 128 * 1024);
  } catch (err) {
    sendJson(res, err.status || 400, { error: err.message || "Bad request" });
    return;
  }

  const code = typeof body.code === "string" ? body.code : "";
  const language = typeof body.language === "string" ? body.language.trim().toLowerCase() : "c";
  const stdin = typeof body.stdin === "string" ? body.stdin : "";

  if (!code.trim()) {
    sendJson(res, 400, { error: "Code is empty." });
    return;
  }

  const ocSupported = Boolean(ONLINECOMPILER_API_KEY && ONLINECOMPILER_MAP[language]);
  const compiler = WANDBOX_COMPILERS[language];
  if (!ocSupported && !compiler) {
    sendJson(res, 400, {
      error: `Execution not supported for '${language}'. Supported: ${Object.keys(ONLINECOMPILER_MAP).join(", ")}`
    });
    return;
  }

  if (ocSupported) {
    try {
      const ocResult = await runWithOnlineCompiler(language, code, stdin);
      if (ocResult) {
        sendJson(res, 200, ocResult);
        return;
      }
    } catch (err) {
      sendJson(res, 502, { error: err?.message || "OnlineCompiler request failed" });
      return;
    }
  }

  const localResult = await tryLocalRun(language, code, stdin);
  if (localResult) {
    sendJson(res, 200, localResult);
    return;
  }

  try {
    const upstream = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        compiler,
        code,
        stdin
      }),
      signal: AbortSignal.timeout(25_000)
    });

    if (!upstream.ok) {
      sendJson(res, 502, { error: `Compiler service returned HTTP ${upstream.status}` });
      return;
    }

    const result = await upstream.json();
    sendJson(res, 200, {
      ok: result.status === "0",
      status: result.status ?? "1",
      compiler,
      stdout: result.program_output || "",
      stderr: result.program_error || "",
      compilerOutput: result.compiler_output || "",
      compilerError: result.compiler_error || ""
    });
  } catch (err) {
    sendJson(res, 502, { error: err?.message || "Compiler request failed" });
  }
}

function handleStatic(req, res) {
  const urlPath = (req.url || "/").split("?")[0];
  const relativePath = urlPath === "/" ? "codescribe.html" : urlPath.replace(/^\/+/, "");
  const safePath = path.normalize(relativePath).replace(/^(\.\.[\/\\])+/, "");
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (req.method === "GET" && urlPath === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      model: GEMINI_MODEL,
      configured: Boolean(GEMINI_API_KEY)
    });
    return;
  }

  if (req.method === "POST" && urlPath === "/api/generate") {
    handleGenerate(req, res);
    return;
  }

  if (req.method === "POST" && urlPath === "/api/run") {
    handleRun(req, res);
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    handleStatic(req, res);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
});

server.listen(PORT, HOST, () => {
  const displayHost = HOST === "0.0.0.0" ? "localhost" : HOST;
  console.log(`OmiCode server running at http://${displayHost}:${PORT}`);
});
