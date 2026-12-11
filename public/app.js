(async function () {
  const $ = (id) => document.getElementById(id);

  // First run: if Supabase isn't connected yet, send them to the setup checker.
  let cfg = null;
  try { cfg = await getConfig(); } catch { /* handled below */ }
  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) { location.replace("setup.html"); return; }

  let convId = null;
  let busy = false;
  let pendingImage = null;   // base64 data URL for next send
  let webSearchOn = false;
  let freshChatCarry = false; // true only for a brand-new chat started with carry-over on

  /* ---------- Apply chat background & theme button ---------- */
  function syncBg() {
    const bg = getChatBg();
    const el = $("chatBg");
    if (bg && bg.dataUrl) {
      el.style.backgroundImage = `url("${bg.dataUrl}")`;
      el.style.setProperty("--bg-overlay", String(typeof bg.opacity === "number" ? bg.opacity : 0.78));
      el.hidden = false;
    } else {
      el.hidden = true;
      el.style.backgroundImage = "";
    }
  }
  function syncThemeBtn() {
    $("themeBtn").textContent = isDarkActive() ? "☀️ Light" : "🌙 Dark";
  }
  $("themeBtn").onclick = () => {
    setTheme(isDarkActive() ? "light" : "dark");
    syncThemeBtn();
  };
  syncThemeBtn();
  syncBg();

  /* ---------- Carry-over toggle ---------- */
  $("carryToggle").checked = getCarryOver();
  $("carryToggle").onchange = () => setCarryOver($("carryToggle").checked);

  /* ---------- Sign in / create account / forgot & reset password ---------- */
  let authMode = "signin"; // "signin" | "signup" | "forgot" | "reset"
  let recoveryAccessToken = null;
  let recoveryRefreshToken = null;
  let recoveryExpiresIn = 3600;

  function renderAuth() {
    $("authError").hidden = true;
    $("authInfo").hidden = true;
    const isSignup = authMode === "signup";
    const isForgot = authMode === "forgot";
    const isReset = authMode === "reset";

    $("emailWrap").hidden = isReset;
    $("email").required = !isReset;
    $("passWrap").hidden = isForgot;
    $("password").required = !isForgot;

    if (isReset) {
      $("authTitle").textContent = "Choose a new password";
      $("authHint").textContent = "Enter a new password of at least 8 characters.";
      $("passLabel").textContent = "New password";
      $("password").autocomplete = "new-password";
      $("authSubmit").textContent = "Save new password";
      $("authToggle").textContent = "Back to sign in";
      $("forgotToggle").hidden = true;
    } else if (isForgot) {
      $("authTitle").textContent = "Reset your password";
      $("authHint").textContent = "Enter the email you used for this portal and we'll send you a reset link.";
      $("authSubmit").textContent = "Send reset link";
      $("authToggle").textContent = "Back to sign in";
      $("forgotToggle").hidden = true;
    } else if (isSignup) {
      $("authTitle").textContent = "Create your account";
      $("authHint").textContent = "Choose a password with at least 8 characters. You will use it every time you open this portal.";
      $("passLabel").textContent = "Password";
      $("password").autocomplete = "new-password";
      $("authSubmit").textContent = "Create account";
      $("authToggle").textContent = "Already have an account? Sign in";
      $("forgotToggle").hidden = true;
    } else {
      $("authTitle").textContent = "Sign in";
      $("authHint").textContent = "Use your email and password. This portal is private to you.";
      $("passLabel").textContent = "Password";
      $("password").autocomplete = "current-password";
      $("authSubmit").textContent = "Sign in";
      $("authToggle").textContent = "First time here? Create your account";
      $("forgotToggle").hidden = false;
    }
  }

  $("authToggle").onclick = () => {
    authMode = authMode === "signin" ? "signup" : "signin";
    renderAuth();
  };
  $("forgotToggle").onclick = () => {
    authMode = "forgot";
    renderAuth();
  };

  $("authForm").onsubmit = async (e) => {
    e.preventDefault();
    $("authSubmit").disabled = true;
    $("authError").hidden = true;
    $("authInfo").hidden = true;
    try {
      const email = $("email").value.trim();
      const password = $("password").value;
      if (authMode === "forgot") {
        await requestPasswordReset(email);
        $("authInfo").textContent = "If that email has an account, a reset link is on its way. Check your inbox and spam folder.";
        $("authInfo").hidden = false;
      } else if (authMode === "reset") {
        await updateUserPassword(recoveryAccessToken, password);
        if (recoveryAccessToken) {
          saveSession({ access_token: recoveryAccessToken, refresh_token: recoveryRefreshToken, expires_in: recoveryExpiresIn });
        }
        recoveryAccessToken = null;
        authMode = "signin";
        $("password").value = "";
        await start();
      } else if (authMode === "signup") {
        await signUp(email, password);
        await start();
      } else {
        await signIn(email, password);
        await start();
      }
    } catch (err) {
      $("authError").textContent = err.message;
      $("authError").hidden = false;
    } finally {
      $("authSubmit").disabled = false;
    }
  };

  /* ---------- Chat helpers ---------- */
  const log = $("log");
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };
  const showError = (m) => { $("banner").textContent = m; $("banner").hidden = false; };
  const clearError = () => { $("banner").hidden = true; };

  function addMsg(role, text, imageUrl) {
    const wrap = document.createElement("div");
    wrap.className = "msg " + role;
    const body = document.createElement("div");
    body.className = "body";
    if (role === "assistant") {
      body.dataset.raw = text || "";
      body.innerHTML = renderMarkdown(text || "");
    } else {
      if (imageUrl) {
        const img = document.createElement("img");
        img.className = "msg-photo";
        img.src = imageUrl;
        img.alt = "Attached photo";
        body.append(img);
      }
      if (text) body.append(document.createTextNode(text));
    }
    wrap.append(body);
    if (role === "assistant") {
      const copy = document.createElement("button");
      copy.type = "button"; copy.className = "copy"; copy.textContent = "Copy";
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(body.dataset.raw || body.textContent); copy.textContent = "Copied"; }
        catch { copy.textContent = "Press and hold the text to copy"; }
        setTimeout(() => (copy.textContent = "Copy"), 2000);
      };
      wrap.append(copy);
    }
    log.append(wrap);
    scrollDown();
    return body;
  }

  function showEmpty() {
    log.innerHTML = "";
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "Say hello. If you haven't yet, open Settings to add your companion's files first.";
    log.append(p);
  }

  function setTitle(t) {
    $("title").textContent = t || "New chat";
    $("tools").hidden = !convId;
  }

  /* ---------- Photo attach & paste ---------- */
  function clearPendingImage() {
    pendingImage = null;
    $("imgPreviewThumb").src = "";
    $("imgPreviewBar").hidden = true;
    $("photoInput").value = "";
  }
  async function attachImageFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    clearError();
    try {
      pendingImage = await resizeImageFile(file, 1200, 0.82);
      $("imgPreviewThumb").src = pendingImage;
      $("imgPreviewBar").hidden = false;
    } catch (err) {
      showError(err.message || "Could not attach that photo.");
    }
  }
  $("photoBtn").onclick = () => $("photoInput").click();
  $("photoInput").onchange = () => { if ($("photoInput").files[0]) attachImageFile($("photoInput").files[0]); };
  $("imgRemove").onclick = clearPendingImage;

  /* ---------- Web search toggle ---------- */
  $("webBtn").onclick = () => {
    webSearchOn = !webSearchOn;
    $("webBtn").setAttribute("aria-pressed", webSearchOn ? "true" : "false");
    $("webBtn").textContent = webSearchOn ? "🌐 Web: ON" : "🌐 Web";
  };

  /* ---------- Conversations ---------- */
  async function loadList() {
    const rows = await db("conversations?select=id,title&order=created_at.desc&limit=100");
    const list = $("list");
    list.innerHTML = "";
    rows.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = c.title;
      if (c.id === convId) b.setAttribute("aria-current", "true");
      b.onclick = () => openChat(c.id, c.title);
      list.append(b);
    });
    return rows;
  }

  async function openChat(id, title) {
    convId = id; freshChatCarry = false; setTitle(title); clearError();
    document.body.classList.remove("open");
    log.innerHTML = "";
    const msgs = await db(`messages?select=role,content&conversation_id=eq.${id}&order=created_at.asc`);
    msgs.forEach((m) => addMsg(m.role, m.content));
    loadList();
  }

  function newChat() {
    convId = null; freshChatCarry = getCarryOver(); setTitle("New chat"); clearError();
    document.body.classList.remove("open");
    showEmpty(); loadList(); $("input").focus();
  }

  $("newChat").onclick = newChat;
  $("menu").onclick = () => document.body.classList.add("open");
  $("scrim").onclick = () => document.body.classList.remove("open");
  $("signOut").onclick = signOut;
  $("rename").onclick = async () => {
    const t = prompt("New name for this chat", $("title").textContent);
    if (!t || !t.trim()) return;
    await db(`conversations?id=eq.${convId}`, { method: "PATCH", body: JSON.stringify({ title: t.trim() }) });
    setTitle(t.trim()); loadList();
  };
  $("remove").onclick = async () => {
    if (!confirm("Delete this chat and all its messages? This can't be undone.")) return;
    await db(`conversations?id=eq.${convId}`, { method: "DELETE" });
    newChat();
  };

  /* ---------- Sending ---------- */
  async function send(text) {
    const clean = text.trim();
    const imgToSend = pendingImage;
    if (busy || (!clean && !imgToSend)) return;
    busy = true; $("send").disabled = true; clearError();
    clearPendingImage();
    if (log.querySelector(".empty")) log.innerHTML = "";
    addMsg("user", clean, imgToSend);
    const out = addMsg("assistant", "");
    out.parentElement.classList.add("waiting");
    try {
      const t = await token();
      if (!t) { location.reload(); return; }
      const useCarry = !convId ? getCarryOver() : freshChatCarry;
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
        body: JSON.stringify({
          conversation_id: convId,
          message: clean,
          image: imgToSend || undefined,
          web_search: webSearchOn,
          carry_over: useCarry,
        }),
      });
      if (!res.ok) {
        let m = "Something went wrong. Please try again.";
        try { m = (await res.json()).error || m; } catch { /* keep default */ }
        if (res.status === 401) store.clear();
        throw new Error(m);
      }
      const id = res.headers.get("X-Conversation-Id");
      const isNew = !convId;
      if (id) convId = id;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        out.dataset.raw = acc;
        out.innerHTML = renderMarkdown(acc);
        scrollDown();
      }
      out.parentElement.classList.remove("waiting");
      if (isNew) { const rows = await loadList(); setTitle(rows.find((r) => r.id === convId)?.title); }
    } catch (err) {
      // Put their words & photo back so nothing typed or dictated is lost.
      out.parentElement.previousSibling?.remove();
      out.parentElement.remove();
      $("input").value = text;
      if (imgToSend) {
        pendingImage = imgToSend;
        $("imgPreviewThumb").src = imgToSend;
        $("imgPreviewBar").hidden = false;
      }
      showError(err.message);
    } finally {
      busy = false; $("send").disabled = false;
    }
  }

  const input = $("input");
  const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, window.innerHeight * 0.4) + "px"; };
  input.addEventListener("input", grow);
  // Support pasting images straight from clipboard (Ctrl+V or mobile paste)
  input.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          attachImageFile(file);
          return;
        }
      }
    }
  });
  // On a computer Enter sends (Shift+Enter for a new line). On a phone Enter makes a new line.
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault(); $("composer").requestSubmit();
    }
  });
  $("composer").onsubmit = (e) => {
    e.preventDefault();
    const text = input.value;
    input.value = ""; grow();
    send(text);
  };

  /* ---------- Check for Supabase password recovery link in URL hash ---------- */
  function checkRecoveryHash() {
    if (!location.hash || location.hash.length < 2) return false;
    const params = new URLSearchParams(location.hash.slice(1));
    const errDesc = params.get("error_description");
    if (errDesc) {
      history.replaceState(null, "", location.pathname);
      authMode = "forgot";
      $("auth").hidden = false;
      $("app").hidden = true;
      renderAuth();
      $("authError").textContent = "That link has expired or is invalid. Request a fresh password reset link below.";
      $("authError").hidden = false;
      return true;
    }
    if (params.get("type") === "recovery" && params.get("access_token")) {
      recoveryAccessToken = params.get("access_token");
      recoveryRefreshToken = params.get("refresh_token") || "";
      recoveryExpiresIn = Number(params.get("expires_in")) || 3600;
      history.replaceState(null, "", location.pathname);
      authMode = "reset";
      $("auth").hidden = false;
      $("app").hidden = true;
      renderAuth();
      return true;
    }
    return false;
  }

  /* ---------- Start ---------- */
  async function start() {
    if (checkRecoveryHash()) return;
    const t = await token();
    $("auth").hidden = !!t;
    $("app").hidden = !t;
    if (!t) { renderAuth(); return; }
    syncBg();
    try { await loadList(); } catch (err) { showError(err.message); }
    newChat();
  }
  start();
})();
