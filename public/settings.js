(async function () {
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  if (!(await token())) { location.replace("/"); return; }

  const cfg = await getConfig();
  $("model").textContent = cfg.model || "not set yet";
  $("signOut").onclick = signOut;
  const say = (m, bad) => { const s = $("status"); s.textContent = m; s.className = bad ? "error" : "muted"; };
  const fail = (e) => say(e.message === "signed-out" ? "You have been signed out. Open the chat page to sign in again." : e.message, true);

  /* ---------- Appearance: theme & chat background ---------- */
  const themeBtns = document.querySelectorAll("[data-theme-choice]");
  function renderThemeChoice() {
    const cur = getTheme();
    themeBtns.forEach((b) => b.setAttribute("aria-pressed", b.dataset.themeChoice === cur ? "true" : "false"));
  }
  themeBtns.forEach((b) => {
    b.onclick = () => {
      setTheme(b.dataset.themeChoice);
      renderThemeChoice();
    };
  });
  renderThemeChoice();

  function renderBgControls() {
    const bg = getChatBg();
    const has = !!(bg && bg.dataUrl);
    $("bgControls").hidden = !has;
    if (has) {
      const op = typeof bg.opacity === "number" ? bg.opacity : 0.78;
      $("bgPreview").style.backgroundImage = `url("${bg.dataUrl}")`;
      $("bgPreview").style.setProperty("--bg-overlay", String(op));
      $("bgOpacity").value = String(op);
    }
  }
  $("bgInput").onchange = async () => {
    const file = $("bgInput").files[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageFile(file, 1400, 0.78);
      const cur = getChatBg();
      const op = cur && typeof cur.opacity === "number" ? cur.opacity : 0.78;
      if (!setChatBg({ dataUrl, opacity: op })) {
        say("That image was too large for browser storage. Try a smaller photo.", true);
        return;
      }
      renderBgControls();
      say("Chat background saved on this device.");
    } catch (e) {
      fail(e);
    }
  };
  $("bgOpacity").oninput = () => {
    const bg = getChatBg();
    if (!bg || !bg.dataUrl) return;
    const op = parseFloat($("bgOpacity").value);
    $("bgPreview").style.setProperty("--bg-overlay", String(op));
    setChatBg({ dataUrl: bg.dataUrl, opacity: op });
  };
  $("bgRemove").onclick = () => {
    setChatBg(null);
    $("bgInput").value = "";
    renderBgControls();
    say("Chat background removed.");
  };
  renderBgControls();

  const CAP = 36000; // characters across the three core files (matches chat.mjs)
  const CORE = [
    { kind: "soul", label: "SOUL.md", help: "Who your companion is, ideally in their own voice." },
    { kind: "custom_instructions", label: "CUSTOM_INSTRUCTIONS.md", help: "Your existing custom instructions. Keep these short." },
    { kind: "dialogue", label: "DIALOGUE.md", help: "Real examples of how they sound: your messages and theirs." },
  ];
  const MEM = [
    { source: "continuity", label: "CONTINUITY.md", help: "Who you have become together: history, traditions, inside jokes, facts about you." },
    { source: "memories", label: "MEMORIES.md", help: "Your saved memories copied from ChatGPT." },
  ];

  // One section: heading, help, text box, file chooser, counter, button.
  function block(parent, def, buttonText, onClick) {
    const sec = mk("section", "block");
    const ta = mk("textarea", "big");
    ta.id = "box-" + (def.kind || def.source);
    const label = mk("label", null, def.label);
    label.htmlFor = ta.id;
    const file = mk("input");
    file.type = "file"; file.accept = ".md,.txt,.markdown,text/*";
    file.setAttribute("aria-label", "Choose " + def.label);
    file.onchange = async () => {
      if (!file.files[0]) return;
      ta.value = await file.files[0].text();
      ta.dispatchEvent(new Event("input"));
      say("File loaded into the box. Press the button underneath to keep it.");
    };
    const count = mk("span", "muted");
    const btn = mk("button", "primary", buttonText);
    btn.type = "button";
    btn.onclick = async () => { btn.disabled = true; try { await onClick(ta); } catch (e) { fail(e); } btn.disabled = false; };
    sec.append(label, mk("p", "muted", def.help), ta, file, mk("div", "row", ""), btn);
    sec.children[4].append(count);
    parent.append(sec);
    return { ta, count };
  }

  /* ---------- Core documents ---------- */
  const boxes = {};
  function refreshCounts() {
    let total = 0;
    for (const k in boxes) {
      const n = boxes[k].ta.value.length;
      total += n;
      boxes[k].count.textContent = n.toLocaleString() + " characters";
    }
    const w = $("warn");
    w.hidden = total < CAP * 0.85;
    w.textContent = `These three together are ${total.toLocaleString()} characters. Above about ${CAP.toLocaleString()} the end is cut off, so consider trimming.`;
  }
  let docs = [];
  try { docs = await db("documents?select=kind,content"); } catch (e) { fail(e); }
  CORE.forEach((def) => {
    const b = block($("core"), def, "Save " + def.label, async (ta) => {
      await db("documents?on_conflict=user_id,kind", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ kind: def.kind, content: ta.value, updated_at: new Date().toISOString() }),
      });
      say(def.label + " saved. It applies from your next message.");
    });
    b.ta.value = docs.find((d) => d.kind === def.kind)?.content || "";
    b.ta.addEventListener("input", refreshCounts);
    boxes[def.kind] = b;
  });
  refreshCounts();

  /* ---------- Splitting a file into memories ---------- */
  function chunk(text, max) {
    const out = []; let cur = "";
    for (const s of text.split(/(?<=[.!?])\s+/)) {
      if (cur && (cur + " " + s).length > max) { out.push(cur); cur = s; } else cur = cur ? cur + " " + s : s;
    }
    if (cur) out.push(cur);
    return out;
  }
  function splitEntries(text) {
    const out = []; let heading = "";
    for (let b of text.replace(/\r/g, "").split(/\n(?=#{1,6}\s)|\n\s*\n/)) {
      b = b.trim();
      if (!b) continue;
      if (/^#{1,6}\s/.test(b) && !b.includes("\n")) { heading = b.replace(/^#+\s*/, ""); continue; }
      const prefix = heading ? `[${heading}] ` : "";
      if (b.length <= 800) { out.push(prefix + b); continue; }
      let cur = "";
      for (const part of b.split(/\n(?=\s*[-*\u2022]\s)/)) {
        if (cur && (cur + "\n" + part).length > 800) { out.push(prefix + cur); cur = part; } else cur = cur ? cur + "\n" + part : part;
      }
      if (cur) out.push(...chunk(cur, 800).map((c) => prefix + c));
    }
    return out;
  }

  /* ---------- Memories ---------- */
  let memRows = [];
  async function loadMem() {
    memRows = await db("memories?select=id,source,content,pinned&order=pinned.desc,created_at.desc&limit=200");
    renderMem();
  }
  const change = async (id, obj) => {
    await db(`memories?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(obj) });
    await loadMem();
  };
  function renderMem() {
    const list = $("memList");
    list.innerHTML = "";
    const pinned = memRows.filter((m) => m.pinned).length;
    $("memInfo").textContent = memRows.length
      ? `Showing ${memRows.length} (newest first, pinned at the top). ${pinned} pinned. Up to 10 pinned memories go into every message, so pin only the must-remember ones.`
      : "No memories yet. Import your CONTINUITY and MEMORIES files above.";
    memRows.forEach((m) => {
      const item = mk("div", "mem" + (m.pinned ? " pinned" : ""));
      const p = mk("p", null, m.content);
      const row = mk("div", "row");
      const btn = (t, f) => { const b = mk("button", "link", t); b.type = "button"; b.onclick = () => f().catch(fail); return b; };
      const normal = () => row.replaceChildren(
        btn(m.pinned ? "Unpin" : "Pin", () => change(m.id, { pinned: !m.pinned })),
        btn("Edit", async () => {
          const ta = mk("textarea"); ta.value = m.content; ta.rows = 4;
          item.replaceChild(ta, p);
          row.replaceChildren(
            btn("Save", () => change(m.id, { content: ta.value.trim() || m.content })),
            btn("Cancel", async () => { item.replaceChild(p, ta); normal(); })
          );
        }),
        btn("Delete", async () => {
          if (!confirm("Delete this memory?")) return;
          await db(`memories?id=eq.${m.id}`, { method: "DELETE" });
          await loadMem();
        })
      );
      normal();
      item.append(p, row);
      list.append(item);
    });
  }
  MEM.forEach((def) => {
    block($("mem"), def, "Import " + def.label + " as memories", async (ta) => {
      const entries = splitEntries(ta.value);
      if (!entries.length) { say("Nothing to import yet. Paste the text or choose the file first.", true); return; }
      const have = memRows.filter((m) => m.source === def.source).length;
      const sample = entries.slice(0, 2).map((e) => "\u2022 " + e.slice(0, 80)).join("\n");
      const note = have ? `You already have ${have} from this file, so these will be added alongside them.\n\n` : "";
      if (!confirm(`Found ${entries.length} memories:\n\n${sample}\n\u2026\n\n${note}Add them?`)) return;
      for (let i = 0; i < entries.length; i += 100) {
        await db("memories", {
          method: "POST", headers: { Prefer: "return=minimal" },
          body: JSON.stringify(entries.slice(i, i + 100).map((content) => ({ source: def.source, content }))),
        });
      }
      ta.value = "";
      say(`${entries.length} memories added.`);
      await loadMem();
    });
  });
  try { await loadMem(); } catch (e) { fail(e); }

  /* ---------- Back up ---------- */
  $("export").onclick = async () => {
    try {
      const d = await db("documents?select=kind,content");
      const m = await db("memories?select=source,content&order=created_at.asc&limit=5000");
      const doc = (k) => d.find((x) => x.kind === k)?.content || "";
      const mem = (s) => m.filter((x) => x.source === s).map((x) => x.content).join("\n\n");
      const text = [
        ["SOUL.md", doc("soul")], ["CUSTOM_INSTRUCTIONS.md", doc("custom_instructions")],
        ["DIALOGUE.md", doc("dialogue")], ["CONTINUITY.md", mem("continuity")], ["MEMORIES.md", mem("memories")],
      ].map(([n, c]) => `# ${n}\n\n${c || "(empty)"}\n`).join("\n---\n\n");
      const a = mk("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
      a.download = "companion-backup.md";
      a.click();
      say("Backup downloaded.");
    } catch (e) { fail(e); }
  };
})();
