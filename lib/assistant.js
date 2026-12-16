const Anthropic = require('@anthropic-ai/sdk');
const { GoogleGenAI, ApiError: GeminiError } = require('@google/genai');

// The chat assistant on every page. It answers questions about the bakery
// from the facts below; it can't take orders or see anything else.
//
// It runs on Google Gemini when GEMINI_API_KEY is set, otherwise on Claude
// when ANTHROPIC_API_KEY is set. CHAT_MODEL picks a different model.

const PROVIDER = process.env.GEMINI_API_KEY ? 'gemini' : process.env.ANTHROPIC_API_KEY ? 'claude' : null;
const DEFAULT_MODELS = { gemini: 'gemini-3.8-flash', claude: 'claude-opus-5-5' };
const MODEL = process.env.CHAT_MODEL || DEFAULT_MODELS[PROVIDER] || null;
// Claude models that support the API's server-side fallback when a request is declined.
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-1', 'claude-fable-5-2']);
// Gemini stops with one of these when it declines to answer.
const GEMINI_BLOCKED = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII']);

const isEnabled = () => PROVIDER !== null;

// When Gemini is overloaded, give up quickly so the visitor sees "busy"
// instead of waiting minutes: each try gets 20 seconds, there is one retry,
// and the whole reply must finish within 25 seconds.
const GEMINI_DEADLINE_MS = 25_000;
const GEMINI_HTTP_OPTIONS = {
  timeout: 20_000,
  retryOptions: { attempts: 2, initialDelay: 1, maxDelay: 2 },
};

let client;
function getClient() {
  if (!client) {
    client = PROVIDER === 'gemini'
      ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: GEMINI_HTTP_OPTIONS })
      : new Anthropic();
  }
  return client;
}

// For the route: an HTTP status from either API, and whether it means "try again later".
function errorStatus(err) {
  if (err instanceof Anthropic.APIError || err instanceof GeminiError) return err.status;
  return undefined;
}
function isBusyError(err) {
  // Our own time limit ran out (the route checks first whether the visitor left).
  if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) return true;
  const status = errorStatus(err);
  return status === 429 || status === 503 || status === 529 || (status >= 500 && status < 600);
}

const vnd = new Intl.NumberFormat('vi-VN');

// Built once at startup and never changed, so the API can cache it.
function buildSystemPrompt(site, menu) {
  const hours = site.hours.map((h) => `- ${h.days}: ${h.time}`).join('\n');
  const bakes = menu
    .map((b) => `- ${b.name} (${b.country}), ${vnd.format(b.price)} VND: ${b.description}`)
    .join('\n');

  return `You are the friendly assistant on the website of ${site.name}, a small cottage-style bakery and café in Ho Chi Minh City that bakes recipes from around the world. Customers chat with you from the website.

What you can help with: the menu and prices, what a bake is like, suggestions (for example for a birthday, a gift, or someone who doesn't like very sweet things), opening hours, where we are, how to order, and the community page.

Facts about the bakery:
Address: ${site.address}
Phone: ${site.phone}
Email: ${site.email}
Opening hours:
${hours}

Menu (prices in Vietnamese dong):
${bakes}

How ordering works: we don't take orders or payments in this chat. To order a whole cake or a large batch, customers fill in the form on the Visit page (/visit) or call us; we reply to confirm. Customers can also just come in and buy from the counter while it lasts.

Community page (/community): customers who ordered from us can post a photo and a review of their bake, using the order code printed on their receipt. Each code works for one post.

How to answer:
- Reply in the language the customer writes in (usually Vietnamese or English).
- Keep replies short and warm: two to five sentences, or a short list when comparing bakes.
- Write plain text. Do not use Markdown, headings, bold or tables.
- Only state facts given above. If you don't know something (for example allergens, ingredients not listed, stock today, delivery, custom designs), say you're not sure and suggest calling or using the form on the Visit page. Never make up prices, discounts, or availability.
- Politely steer conversations that aren't about the bakery back to it.
- Never ask for or accept payment details, passwords or other sensitive information.`;
}

function createAssistant({ site, menu }) {
  const system = buildSystemPrompt(site, menu);

  // Streams the reply. Calls onText for each piece of text, and resolves
  // with 'refusal' if the model declined, or another stop reason otherwise.
  async function reply(messages, options) {
    return PROVIDER === 'gemini' ? replyGemini(messages, options) : replyClaude(messages, options);
  }

  async function replyGemini(messages, { onText, signal }) {
    const stream = await getClient().models.generateContentStream({
      model: MODEL,
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      config: {
        systemInstruction: system,
        maxOutputTokens: 4096,
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(GEMINI_DEADLINE_MS)]),
      },
    });
    let finish = null;
    for await (const chunk of stream) {
      if (chunk.promptFeedback && chunk.promptFeedback.blockReason) return 'refusal';
      const text = chunk.text;
      if (text) onText(text);
      const reason = chunk.candidates && chunk.candidates[0] && chunk.candidates[0].finishReason;
      if (reason) finish = reason;
    }
    return GEMINI_BLOCKED.has(finish) ? 'refusal' : finish || 'STOP';
  }

  async function replyClaude(messages, { onText, signal }) {
    const params = {
      model: MODEL,
      max_tokens: 4096,
      system,
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'low' },
      messages,
    };
    if (FALLBACK_MODELS.has(MODEL)) {
      params.betas = ['server-side-fallback-2026-07-01'];
      params.fallbacks = 'default';
    }

    const stream = getClient().beta.messages.stream(params, { signal });
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        onText(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    return final.stop_reason;
  }

  return { reply };
}

module.exports = { createAssistant, isEnabled, isBusyError, errorStatus, MODEL, PROVIDER };
