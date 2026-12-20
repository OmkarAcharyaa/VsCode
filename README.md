# CodeScribe – Independent AI Code Editor

CodeScribe is an independent, VS Code-style dark code editor in the browser built with Monaco Editor and powered by a server-side Gemini streaming backend. It is an independent project and is **not** an official Microsoft product.

## Features

- **VS Code-Style Interface**: Top menu bar, activity bar, Explorer sidebar (`today.c`, `Dockerfile`, `.dockerignore`, `OUTLINE`, `TIMELINE`), Monaco Editor with minimap and indentation guides, decorative PowerShell terminal panel, and live status bar (`Ln/Col`, language, AI status).
- **Inline AI Code Streaming (`Shift + Enter`)**: Type any programming question (English, Hindi, Hinglish, comments, or selected text) inside the editor and press `Shift + Enter` to stream the complete solution directly below your question via Server-Sent Events (SSE).
- **Multi-Language Detection**: Automatically detects and highlights C, C++, Python, Java, JavaScript, TypeScript, SQL, HTML, CSS, and R.
- **Secure Backend**: Keeps `GEMINI_API_KEY` strictly on the server in `.env`, with request validation, per-IP rate limiting, and `Escape` cancellation support.
- **Local Persistence**: Automatically saves editor content in `localStorage`.

## Keyboard Shortcuts

- `Shift + Enter`: Generate AI solution below cursor/selection
- `Escape`: Cancel active AI generation
- `Ctrl/Cmd + S`: Save editor content locally
- `Ctrl/Cmd + B`: Toggle Explorer sidebar
- `Ctrl/Cmd + \``: Toggle bottom Terminal panel
- `Ctrl + Z` / `Ctrl + Y`: Undo / Redo
- `Ctrl + F` / `Ctrl + H`: Find / Find and Replace

## Setup & Running

1. Copy `.env.example` to `.env` and set your Gemini API key:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.5-flash-lite
   PORT=4173
   ```

2. Start the server (Node.js 18+ required, no extra dependencies needed):
   ```bash
   node server.mjs
   ```

3. Open in your browser:
   ```
   http://127.0.0.1:4173
   ```

## Deployment

- Set `GEMINI_API_KEY`, `GEMINI_MODEL`, and `PORT` (plus `HOST=0.0.0.0` if binding externally) in your hosting provider's environment variables.
- Run `node server.mjs` as the start command.
