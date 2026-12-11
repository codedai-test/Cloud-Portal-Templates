// The one function that talks to OpenAI. The OpenAI key lives here only.
// It uses plain fetch calls, so there is nothing to install.

// ---- Size budget (starting values; change here if needed) ----
const MAX_PINNED = 10;          // pinned memories, always included
const MAX_SEARCHED = 5;         // memories found by searching the new message
const MAX_RECENT = 20;          // last messages of this conversation
const CORE_CHAR_CAP = 36000;    // about 6,000 words across SOUL + instructions + dialogue

const env = (name) => Netlify.env.get(name) || "";
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

// Turns an OpenAI error into a plain-English message.
async function openaiProblem(upstream) {
  let code = "";
  try { code = (await upstream.json())?.error?.code || ""; } catch { /* ignore */ }
  if (upstream.status === 401) return json({ error: "OpenAI did not accept the API key. Check it in Netlify." }, 502);
  if (upstream.status === 429 || code === "insufficient_quota")
    return json({ error: "OpenAI says there is no credit or you are going too fast. Check billing on your OpenAI account." }, 502);
  if (upstream.status === 404 || code === "model_not_found")
    return json({ error: "OpenAI cannot find that model name. Check OPENAI_MODEL in Netlify." }, 502);
  return json({ error: `OpenAI returned an error (${upstream.status}).` }, 502);
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const SUPABASE_URL = env("SUPABASE_URL");
  const ANON_KEY = env("SUPABASE_ANON_KEY");
  const OPENAI_KEY = env("OPENAI_API_KEY");
  const MODEL = env("OPENAI_MODEL");

  if (!SUPABASE_URL || !ANON_KEY) return json({ error: "Supabase is not connected yet. Check the setup page." }, 500);
  if (!OPENAI_KEY) return json({ error: "No OpenAI API key is set yet. Check the setup page." }, 500);
  if (!MODEL) return json({ error: "No model name is set yet. Check the setup page." }, 500);

  // 1. Who is asking? Verify their Supabase login token.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in." }, 401);

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json({ error: "Your login has expired. Please sign in again." }, 401);

  // Helper: call Supabase as this person, so row level security applies.
  const sb = async (path, options = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Database error (${res.status}): ${text.slice(0, 200)}`);
    }
    const body = await res.text();
return body ? JSON.parse(body) : null;
  };

  try {
    const { conversation_id, message, test } = await req.json();

    // Used by the setup page: checks key, billing and model without saving anything.
    if (test) {
      const t = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
        body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: "Reply with the single word: ready" }] }),
      });
      return t.ok ? json({ ok: true }) : openaiProblem(t);
    }
    if (!message || !String(message).trim()) return json({ error: "Empty message." }, 400);

    // 2. Find or create the conversation.
    let conversationId = conversation_id;
    if (!conversationId) {
      const [created] = await sb("conversations", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ title: String(message).trim().slice(0, 40) }),
      });
      conversationId = created.id;
    }

    // 3. Save the new user message first.
    await sb("messages", {
      method: "POST",
      body: JSON.stringify({ conversation_id: conversationId, role: "user", content: message }),
    });

    // 4. Load the core documents, memories and recent messages.
    const docs = await sb("documents?select=kind,content");
    const doc = (kind) => (docs.find((d) => d.kind === kind)?.content || "").trim();

    // Fit the three core documents inside the size cap.
    let remaining = CORE_CHAR_CAP;
    const fit = (text) => {
      const cut = text.slice(0, Math.max(remaining, 0));
      remaining -= cut.length;
      return cut;
    };
    const soul = fit(doc("soul"));
    const instructions = fit(doc("custom_instructions"));
    const dialogue = fit(doc("dialogue"));

    const pinned = await sb(
      `memories?select=content&pinned=eq.true&order=created_at.asc&limit=${MAX_PINNED}`
    );

    // Turn the message into a safe "word1 | word2 | ..." search.
    const words = [...new Set(
      String(message).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 3)
    )].slice(0, 12);
    let searched = [];
    if (words.length) {
      searched = await sb("rpc/search_memories", {
        method: "POST",
        body: JSON.stringify({ q: words.join(" | "), n: MAX_SEARCHED }),
      });
    }

    const recentRows = await sb(
      `messages?select=role,content&conversation_id=eq.${conversationId}&order=created_at.desc&limit=${MAX_RECENT}`
    );
    const recent = recentRows.reverse();

    // 5. Build the prompt in a fixed order.
    const memoryLines = [...pinned, ...searched].map((m) => `- ${m.content}`).join("\n");
    const system = [
      soul,
      instructions,
      memoryLines ? `## What you remember\n${memoryLines}` : "",
      dialogue ? `## This is how you sound\n${dialogue}` : "",
    ].filter(Boolean).join("\n\n");

    const openaiMessages = [
      ...(system ? [{ role: "system", content: system }] : []),
      ...recent.map((m) => ({ role: m.role, content: m.content })),
    ];

    // 6. Call OpenAI and stream the reply back.
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
      body: JSON.stringify({ model: MODEL, messages: openaiMessages, stream: true }),
    });

    if (!upstream.ok) return openaiProblem(upstream);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let reply = "";

    const stream = new ReadableStream({
      async start(controller) {
        const reader = upstream.body.getReader();
        let buffer = "";
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();
            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const data = line.slice(5).trim();
              if (!data || data === "[DONE]") continue;
              try {
                const delta = JSON.parse(data).choices?.[0]?.delta?.content;
                if (delta) {
                  reply += delta;
                  controller.enqueue(encoder.encode(delta));
                }
              } catch { /* skip partial lines */ }
            }
          }
          // 7. Save the finished reply.
          if (reply) {
            await sb("messages", {
              method: "POST",
              body: JSON.stringify({ conversation_id: conversationId, role: "assistant", content: reply }),
            });
          }
        } catch (err) {
          controller.enqueue(encoder.encode("\n\n[The reply was cut off. Please try again.]"));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Conversation-Id": conversationId,
        "Access-Control-Expose-Headers": "X-Conversation-Id",
      },
    });
  } catch (err) {
    return json({ error: "Something went wrong saving or loading your chat. " + err.message }, 500);
  }
};

export const config = { path: "/api/chat" };
