// Shared helpers for every page. No libraries: plain fetch calls to Supabase.

const store = {
  get() { try { return JSON.parse(localStorage.getItem("cp_session") || "null"); } catch { return null; } },
  set(s) { try { localStorage.setItem("cp_session", JSON.stringify(s)); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem("cp_session"); } catch { /* ignore */ } },
};

/* ---------- Theme (Light / Dark / Match device) ---------- */
function getTheme() {
  try { return localStorage.getItem("cp_theme") || "auto"; } catch { return "auto"; }
}
function applyTheme(mode) {
  const m = mode || getTheme();
  if (m === "light" || m === "dark") document.documentElement.dataset.theme = m;
  else delete document.documentElement.dataset.theme;
}
function setTheme(mode) {
  try { localStorage.setItem("cp_theme", mode); } catch { /* ignore */ }
  applyTheme(mode);
}
function isDarkActive() {
  const m = getTheme();
  if (m === "dark") return true;
  if (m === "light") return false;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
}
applyTheme();

/* ---------- Chat background (stored per device in browser) ---------- */
function getChatBg() {
  try { return JSON.parse(localStorage.getItem("cp_bg") || "null"); } catch { return null; }
}
function setChatBg(obj) {
  try {
    if (!obj || !obj.dataUrl) localStorage.removeItem("cp_bg");
    else localStorage.setItem("cp_bg", JSON.stringify({ dataUrl: obj.dataUrl, opacity: typeof obj.opacity === "number" ? obj.opacity : 0.78 }));
    return true;
  } catch {
    return false;
  }
}

/* ---------- Carry last chat preference ---------- */
function getCarryOver() {
  try {
    const v = localStorage.getItem("cp_carry");
    return v === null ? true : v === "1";
  } catch { return true; }
}
function setCarryOver(on) {
  try { localStorage.setItem("cp_carry", on ? "1" : "0"); } catch { /* ignore */ }
}

/* ---------- Image resizer (for chat photos & backgrounds) ---------- */
function resizeImageFile(file, maxDim = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
        else { width = Math.round((width * maxDim) / height); height = maxDim; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      try { resolve(canvas.toDataURL("image/jpeg", quality)); }
      catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image.")); };
    img.src = url;
  });
}

/* ---------- Safe Markdown formatter for chat replies ---------- */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInline(raw) {
  let s = escapeHtml(raw);
  const codeSpans = [];
  s = s.replace(/`([^`\n]+)`/g, (_, code) => {
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${codeSpans.length - 1}\u0000`;
  });
  // Markdown links: [text](https://...)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
    `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
  );
  // Bold + italic, bold, italic
  s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(/(^|\s)_([^_\n]+)_(?=\s|[.,!?;:)]|$)/g, "$1<em>$2</em>");
  // Restore inline code
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSpans[Number(i)]);
  return s;
}

function renderMarkdown(text) {
  if (!text) return "";
  const blocks = [];
  const src = String(text).replace(/\r\n?/g, "\n");
  // Split out fenced code blocks first
  const parts = src.split(/```(?:[a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g);
  for (let p = 0; p < parts.length; p++) {
    if (p % 2 === 1) {
      blocks.push(`<pre><code>${escapeHtml(parts[p].replace(/\n$/, ""))}</code></pre>`);
      continue;
    }
    const lines = parts[p].split("\n");
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      // Horizontal rule
      if (/^\s*(?:---|___|\*\*\*)\s*$/.test(line)) {
        blocks.push("<hr>");
        i++; continue;
      }
      // Headings
      const h = line.match(/^(#{1,4})\s+(.+)$/);
      if (h) {
        const lvl = Math.min(h[1].length + 2, 6);
        blocks.push(`<h${lvl}>${formatInline(h[2].trim())}</h${lvl}>`);
        i++; continue;
      }
      // Blockquote
      if (/^>\s?/.test(line)) {
        const q = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          q.push(formatInline(lines[i].replace(/^>\s?/, "")));
          i++;
        }
        blocks.push(`<blockquote>${q.join("<br>")}</blockquote>`);
        continue;
      }
      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].replace(/^\s*[-*•]\s+/, ""))}</li>`);
          i++;
        }
        blocks.push(`<ul>${items.join("")}</ul>`);
        continue;
      }
      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
          i++;
        }
        blocks.push(`<ol>${items.join("")}</ol>`);
        continue;
      }
      // Paragraph (collect contiguous ordinary lines)
      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*(?:---|___|\*\*\*)\s*$/.test(lines[i]) &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^>\s?/.test(lines[i]) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i])
      ) {
        para.push(formatInline(lines[i]));
        i++;
      }
      if (para.length) blocks.push(`<p>${para.join("<br>")}</p>`);
    }
  }
  return blocks.join("");
}

/* ---------- CodedAI classy SVG mark ---------- */
const CODEDAI_MARK_SVG = `<svg class="brand-svg" viewBox="0 0 180 42" width="124" height="29" aria-hidden="true" focusable="false">
  <path class="brand-loop" d="M22 25 C15 17 6 19 6 26 C6 33 15 35 22 27 C29 19 38 17 38 26 C38 35 29 33 22 25 Z" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>
  <path class="brand-star" d="M22 4 L23.9 10.1 L30 12 L23.9 13.9 L22 20 L20.1 13.9 L14 12 L20.1 10.1 Z" fill="var(--brand-gold)"/>
  <circle class="brand-spark" cx="31.5" cy="7.5" r="1.15" fill="var(--brand-gold)" opacity="0.85"/>
  <text x="48" y="31" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="22" font-weight="600" letter-spacing="-0.3">
    <tspan fill="currentColor">Coded</tspan><tspan fill="var(--brand-ai)">AI</tspan>
  </text>
</svg>`;

function mountBrandBadges() {
  document.querySelectorAll("[data-codedai-brand]").forEach((el) => {
    const prefix = el.dataset.prefix || "";
    el.innerHTML = `<a class="brand-link" href="https://codedai-portal.netlify.app/" target="_blank" rel="noopener noreferrer" aria-label="CodedAI">${prefix ? `<span class="brand-prefix">${escapeHtml(prefix)}</span>` : ""}${CODEDAI_MARK_SVG}</a>`;
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountBrandBadges);
else mountBrandBadges();

/* ---------- Config & Supabase Auth ---------- */
let _cfg = null;
async function getConfig() {
  if (!_cfg) {
    const res = await fetch("/api/config", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not reach the portal's config.");
    _cfg = await res.json();
  }
  return _cfg;
}

function friendly(d) {
  const msg = d.msg || d.error_description || d.message || d.error || "Something went wrong.";
  if (/invalid login/i.test(msg)) return "That email and password don't match.";
  if (/signups? not allowed|signup.*disabled/i.test(msg)) return "New accounts are switched off for this portal. Sign in with your existing account.";
  if (/already registered/i.test(msg)) return "That email already has an account. Try signing in.";
  if (/password should be/i.test(msg)) return "Choose a longer password (at least 8 characters).";
  if (/rate limit|too many requests|for security purposes/i.test(msg)) return "Please wait a minute before requesting another email.";
  return msg;
}

async function authCall(path, body, extraHeaders = {}, method = "POST") {
  const c = await getConfig();
  const res = await fetch(`${c.supabaseUrl}/auth/v1/${path}`, {
    method,
    headers: { apikey: c.supabaseAnonKey, "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendly(d));
  return d;
}

function saveSession(d) {
  store.set({
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
  });
}

async function signIn(email, password) {
  saveSession(await authCall("token?grant_type=password", { email, password }));
}

async function signUp(email, password) {
  const d = await authCall("signup", { email, password });
  if (d.access_token) saveSession(d);
  else throw new Error("Check your email to confirm your account, then sign in.");
}

async function requestPasswordReset(email) {
  await authCall("recover", { email, redirect_to: location.origin + "/" });
}

async function updateUserPassword(accessToken, password) {
  return authCall("user", { password }, { Authorization: `Bearer ${accessToken}` }, "PUT");
}

// Returns a valid access token, refreshing it if needed, or null if signed out.
async function token() {
  const s = store.get();
  if (!s) return null;
  if (s.expires_at - 60 < Date.now() / 1000) {
    if (!s.refresh_token) { store.clear(); return null; }
    try { saveSession(await authCall("token?grant_type=refresh_token", { refresh_token: s.refresh_token })); }
    catch { store.clear(); return null; }
  }
  return store.get().access_token;
}

// Talk to the database as the signed-in person (row level security applies).
async function db(path, opts = {}) {
  const c = await getConfig();
  const t = await token();
  if (!t) throw new Error("signed-out");
  const res = await fetch(`${c.supabaseUrl}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: c.supabaseAnonKey, Authorization: `Bearer ${t}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403)
      throw new Error(`Supabase is refusing access to your tables (${res.status}). Run the permission lines at the end of schema.sql in the Supabase SQL Editor, or sign out and in again.`);
    throw new Error(`Database error (${res.status}). Has schema.sql been run in Supabase?`);
  }
  const body = await res.text();
  return body ? JSON.parse(body) : null;
}

function signOut() { store.clear(); location.href = "/"; }
