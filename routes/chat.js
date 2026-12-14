const express = require('express');
const { rateLimit } = require('express-rate-limit');
const Anthropic = require('@anthropic-ai/sdk');
const { createAssistant, isEnabled } = require('../lib/assistant');

const MAX_TURNS = 12; // messages sent to the model; older ones are dropped
const MAX_USER_CHARS = 1000;
const MAX_ASSISTANT_CHARS = 4000;

module.exports = function chatRoutes({ site, menu }) {
  const router = express.Router();
  const assistant = createAssistant({ site, menu });

  const limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({ error: "You've sent a lot of messages. Please wait a few minutes, or call us." }),
  });

  router.post('/', express.json({ limit: '32kb' }), limiter, async (req, res) => {
    if (!isEnabled()) return res.status(503).json({ error: 'The chat is turned off right now.' });

    const messages = readMessages(req.body && req.body.messages);
    if (!messages) return res.status(400).json({ error: 'That message could not be sent. Try reloading the page.' });

    // The reply is sent as lines of JSON as it's written:
    // {"text": "..."} pieces, then {"done": true} or {"error": "..."}.
    res.status(200).set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);

    const abort = new AbortController();
    res.on('close', () => abort.abort());

    try {
      const stopReason = await assistant.reply(messages, {
        signal: abort.signal,
        onText: (text) => send({ text }),
      });
      if (stopReason === 'refusal') {
        send({ error: "Sorry, I can't help with that. Ask me about our bakes, or call us." });
      } else {
        send({ done: true });
      }
    } catch (err) {
      if (abort.signal.aborted) return; // the visitor closed the page
      console.error('Chat reply failed:', err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err.message);
      const busy = err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError;
      send({
        error: busy
          ? 'The assistant is busy right now. Please try again in a minute.'
          : 'Sorry, something went wrong. Please try again, or call us.',
      });
    }
    res.end();
  });

  return router;
};

// Checks the conversation sent by the browser. Returns it trimmed to the
// most recent turns, or null if it isn't a valid conversation.
function readMessages(input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 60) return null;

  const messages = [];
  for (const [i, m] of input.entries()) {
    if (!m || typeof m.content !== 'string') return null;
    const role = i % 2 === 0 ? 'user' : 'assistant';
    if (m.role !== role) return null;
    const content = m.content.trim();
    const max = role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS;
    if (!content || content.length > max) return null;
    messages.push({ role, content });
  }
  if (messages[messages.length - 1].role !== 'user') return null;

  // Keep the latest turns, starting with a customer message.
  let recent = messages.slice(-MAX_TURNS);
  if (recent[0].role !== 'user') recent = recent.slice(1);
  return recent;
}
