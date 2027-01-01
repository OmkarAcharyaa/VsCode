# OmiCode – AI Code Editor

OmiCode is a fast, VS Code-style dark code editor in the browser built with Monaco Editor, powered by a server-side Gemini AI streaming backend and OnlineCompiler.io multi-language execution.

## Features

- **VS Code-Style Interface**: Top menu bar dropdowns, Command Palette (`Ctrl+Shift+P`), Activity Bar (`Explorer`, `Search`, `Run & Debug`, `AI Assistant`), multi-file Explorer (create, rename, delete, context menu), Monaco Editor with minimap, interactive Terminal, and live Problems diagnostics.
- **Multi-Language Compiler & Runner (`▶ Run` / `F5`)**: Compile and run **C, C++, Python, Java, JavaScript, TypeScript, C#, PHP, Ruby, Kotlin, Bash, SQL, Go, Rust, and R** via OnlineCompiler.io (with `stdin` support and live compiler error squiggles), plus live **HTML** preview.
- **Inline AI Code Streaming (`Shift + Enter`)**: Type any programming question or comment inside the editor and press `Shift + Enter` to stream the solution directly below it via Server-Sent Events (SSE).

## Setup & Running

1. Copy `.env.example` to `.env` and add your API keys:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.5-flash-lite
   ONLINECOMPILER_API_KEY=your_onlinecompiler_api_key_here
   PORT=4173
   ```

2. Start the server (Node.js 18+ required):
   ```bash
   node server.mjs
   ```

3. Open **http://localhost:4173** in your browser.

## Vercel Deployment

Add `GEMINI_API_KEY` and `ONLINECOMPILER_API_KEY` in **Project Settings → Environment Variables** and deploy.
