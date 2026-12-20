export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    configured: Boolean(process.env.GEMINI_API_KEY)
  });
}
