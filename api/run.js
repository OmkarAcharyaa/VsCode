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

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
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

  const code = typeof body?.code === "string" ? body.code : "";
  const language = typeof body?.language === "string" ? body.language.trim().toLowerCase() : "c";
  const stdin = typeof body?.stdin === "string" ? body.stdin : "";

  if (!code.trim()) {
    res.status(400).json({ error: "Code is empty." });
    return;
  }

  const compiler = WANDBOX_COMPILERS[language];
  if (!compiler) {
    res.status(400).json({
      error: `Execution not supported for '${language}'. Supported: ${Object.keys(WANDBOX_COMPILERS).join(", ")}`
    });
    return;
  }

  try {
    const upstream = await fetch("https://wandbox.org/api/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ compiler, code, stdin }),
      signal: AbortSignal.timeout(25_000)
    });

    if (!upstream.ok) {
      res.status(502).json({ error: `Compiler service returned HTTP ${upstream.status}` });
      return;
    }

    const result = await upstream.json();
    res.status(200).json({
      ok: result.status === "0",
      status: result.status ?? "1",
      compiler,
      stdout: result.program_output || "",
      stderr: result.program_error || "",
      compilerOutput: result.compiler_output || "",
      compilerError: result.compiler_error || ""
    });
  } catch (err) {
    res.status(502).json({ error: err?.message || "Compiler request failed" });
  }
}
