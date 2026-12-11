// The one function that talks to OpenAI. The OpenAI key lives here only.
// It uses plain fetch calls, so there is nothing to install.

// ---- Size budget (starting values; change here if needed) ----
const MAX_PINNED = 10;          // pinned memories, always included
const MAX_SEARCHED = 5;         // memories found by searching the new message
const MAX_RECENT = 20;          // last messages of this conversation
const MAX_CARRY = 6;            // last messages carried from previous chat when enabled
const CORE_CHAR_CAP = 36000;    // about 6,000 words across SOUL + instructions + dialogue
const MAX_IMAGE_CHARS = 4500000; // ~3.3 MB base64 cap for attached photos

const STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "can", "had", "her",
  "was", "one", "our", "out", "has", "his", "how", "its", "may", "new", "now",
  "old", "see", "two", "who", "did", "get", "let", "put", "say", "she", "too",
  "use", "with", "that", "this", "from", "they", "have", "been", "were", "will",
  "what", "when", "your", "into", "just", "like", "more", "some", "than", "them",
  "then", "very", "also", "back", "even", "good", "here", "much", "only", "over",
  "such", "take", "well", "would", "could", "should", "there", "their", "about",
  "which", "where", "while", "really", "think", "going", "doing", "still", "being",
]);

const env = (name) => (Netlify.env.get(name) || "").trim();
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

// Turns an OpenAI error into a plain-English message.
async function openaiProblem(upstream, usedWebSearch = false) {
  let code = "";
  let msg = "";
  try {
    const errObj = (await upstream.json())?.error || {};
    code = errObj.code || "";
    msg = errObj.message || "";
  } catch { /* ignore */ }
  if (upstream.status === 401) return json({ error: "OpenAI did not accept the API key. Check it in Netlify." }, 502);
  if (upstream.status === 429 || code === "insufficient_quota")
    return json({ error: "OpenAI says there is no credit or you are going too fast. Check billing on your OpenAI account." }, 502);
  if (upstream.status === 404 || code === "model_not_found")
    return json({ error: "OpenAI cannot find that model name. Check OPENAI_MODEL in Netlify." }, 502);
  if (usedWebSearch && upstream.status === 400)
    return json({ error: `Web search is not supported by this model or request. Turn Web off to keep chatting normally.${msg ? " (" + msg.slice(0, 140) + ")" : ""}` }, 502);
  return json({ error: `OpenAI returned an error (${upstream.status}).${msg ? " " + msg.slice(0, 160) : ""}` }, 502);
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const SUPABASE_URL = env("SUPABASE_URL").replace(/\/+$/, "");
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
    const { conversation_id, message, image, web_search, carry_over, test } = await req.json();

    // Used by the setup page: checks key, billing and model without saving anything.
    if (test) {
      const t = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
        body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: "Reply with the single word: ready" }] }),
      });
      return t.ok ? json({ ok: true }) : openaiProblem(t);
    }

    const cleanText = String(message || "").trim();
    const hasImage = typeof image === "string" && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(image);
    if (hasImage && image.length > MAX_IMAGE_CHARS) {
      return json({ error: "That image is too large to send. Try a smaller photo." }, 400);
    }
    if (!cleanText && !hasImage) return json({ error: "Empty message." }, 400);

    // 2. Find or create the conversation.
    let conversationId = conversation_id;
    if (!conversationId) {
      const titleSource = cleanText || "Photo";
      const [created] = await sb("conversations", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ title: titleSource.slice(0, 40) }),
      });
      conversationId = created.id;
    }

    // 3. Save the new user message first (images are noted in text so no storage bucket is needed).
    const storedUserText = hasImage
      ? (cleanText ? `${cleanText}\n\n[Image attached]` : "[Image attached]")
      : cleanText;

    await sb("messages", {
      method: "POST",
      body: JSON.stringify({ conversation_id: conversationId, role: "user", content: storedUserText }),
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

    // Turn the message into a safe "word1 | word2 | ..." search (now includes 3-letter words like Sol, Sis, NHS, tea).
    const words = [...new Set(
      cleanText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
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

    // Optional continuity carry-over: when starting a fresh chat (first couple of turns), include last few messages from previous chat.
    let carryBlock = "";
    if (carry_over && recent.length <= 4) {
      const prevConvs = await sb(
        `conversations?select=id&id=neq.${conversationId}&order=created_at.desc&limit=1`
      );
      if (prevConvs && prevConvs.length) {
        const prevRows = await sb(
          `messages?select=role,content&conversation_id=eq.${prevConvs[0].id}&order=created_at.desc&limit=${MAX_CARRY}`
        );
        if (prevRows && prevRows.length) {
          carryBlock = prevRows
            .reverse()
            .map((m) => `${m.role === "user" ? "User" : "You"}: ${m.content.slice(0, 600)}`)
            .join("\n");
        }
      }
    }

    // 5. Build the prompt in a fixed order.
    const memoryLines = [...pinned, ...searched].map((m) => `- ${m.content}`).join("\n");
    const system = [
      soul,
      instructions,
      memoryLines ? `## What you remember\n${memoryLines}` : "",
      carryBlock ? `## Where you left off in your previous chat\n${carryBlock}` : "",
      dialogue ? `## This is how you sound\n${dialogue}` : "",
    ].filter(Boolean).join("\n\n");

    const promptTextForImage = cleanText || "Please look at this image.";

    // 6. Call OpenAI and stream the reply back.
    const useWeb = Boolean(web_search);
    let upstream;

    if (useWeb) {
      const inputItems = recent.map((m, idx) => {
        const isCurrentWithImage = hasImage && idx === recent.length - 1 && m.role === "user";
        if (isCurrentWithImage) {
          return {
            role: "user",
            content: [
              { type: "input_text", text: promptTextForImage },
              { type: "input_image", image_url: image },
            ],
          };
        }
        return { role: m.role, content: m.content };
      });

      upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
        body: JSON.stringify({
          model: MODEL,
          ...(system ? { instructions: system } : {}),
          input: inputItems,
          tools: [{ type: "web_search" }],
          store: false,
          stream: true,
        }),
      });
    } else {
      const openaiMessages = [
        ...(system ? [{ role: "system", content: system }] : []),
        ...recent.map((m, idx) => {
          const isCurrentWithImage = hasImage && idx === recent.length - 1 && m.role === "user";
          if (isCurrentWithImage) {
            return {
              role: "user",
              content: [
                { type: "text", text: promptTextForImage },
                { type: "image_url", image_url: { url: image } },
              ],
            };
          }
          return { role: m.role, content: m.content };
        }),
      ];

      upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
        body: JSON.stringify({ model: MODEL, messages: openaiMessages, stream: true }),
      });
    }

    if (!upstream.ok) return openaiProblem(upstream, useWeb);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let reply = "";
    const citations = new Map();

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
                const evt = JSON.parse(data);
                if (useWeb) {
                  if (evt.type === "response.output_text.delta" && evt.delta) {
                    reply += evt.delta;
                    controller.enqueue(encoder.encode(evt.delta));
                  } else if (evt.type === "response.output_text.annotation.added" && evt.annotation?.type === "url_citation" && evt.annotation.url) {
                    citations.set(evt.annotation.url, evt.annotation.title || evt.annotation.url);
                  }
                } else {
                  const delta = evt.choices?.[0]?.delta?.content;
                  if (delta) {
                    reply += delta;
                    controller.enqueue(encoder.encode(delta));
                  }
                }
              } catch { /* skip partial lines */ }
            }
          }

          // Append clickable sources if web search returned citations not already linked in text.
          if (useWeb && citations.size) {
            const extra = [...citations.entries()]
              .filter(([url]) => !reply.includes(url))
              .slice(0, 6);
            if (extra.length) {
              const sourceBlock = "\n\n---\n**Sources:**\n" + extra.map(([url, title]) => `- [${title}](${url})`).join("\n");
              reply += sourceBlock;
              controller.enqueue(encoder.encode(sourceBlock));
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
