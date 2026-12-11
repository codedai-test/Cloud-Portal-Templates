# Companion Portal Starter Template

*Created by the [CodedAI](https://codedai-portal.netlify.app/) community.*

A simple, private chat space of your own, where you can keep talking with your companion using a model through OpenAI's API. You build it in your own accounts, so nobody else hosts it, sees your chats or holds your keys.

It works from a phone or laptop. You don't need to install anything or touch any code.

**Start at the top of the setup steps and go in order.** The Deploy button is in step 5, once you have the keys it asks for.

> If anything doesn't work, the **Setup check** page in the portal tells you in plain English what's missing and how to fix it.

---

## What you'll need

Create **all four accounts first** so nothing unexpected pops up halfway through. Each is free to join, and you can do it from your phone's browser:

1. **GitHub**: [github.com](https://github.com) — stores your copy of the portal.
2. **Netlify**: [netlify.com](https://www.netlify.com) — hosts your private website. Choose **"Sign in with GitHub"** so it links straight to your GitHub account.
3. **Supabase**: [supabase.com](https://supabase.com) — keeps your chats, login and memories private.
4. **OpenAI API**: [platform.openai.com](https://platform.openai.com) — this is the API account (separate from ChatGPT) and needs billing set up. You pay only for what you use.

Free tiers change, so check each site's current limits.

### Tip before you start (especially on a phone)
- **Open your Notes app first.** You'll collect five values along the way—paste them into a single note as you go so you aren't constantly switching between five browser tabs:
  1. Supabase database password
  2. Supabase **Project URL**
  3. Supabase **public key** (`anon` or `publishable`)
  4. **OpenAI API key**
  5. Your **Netlify site address** (once deployed)
- **Close tabs as you finish each step** so your phone browser stays tidy:
  - Steps 1–3: only **Supabase** + this **GitHub** page
  - Step 4: only **OpenAI** + your Notes app
  - Step 5: this **GitHub** page + **Netlify**
  - Steps 6–8: **Supabase** + your new **Portal**

## How long will it take?

Roughly **an hour** the first time, and you can do it in pieces. Everything saves as you go.

| Part | About |
|---|---|
| Creating your accounts (GitHub, Netlify, Supabase, OpenAI + billing) | 10 to 15 minutes |
| Supabase project and pasting the SQL | 10 minutes |
| Deploying to Netlify and filling in the four boxes | 10 minutes, plus a couple of minutes while it builds |
| Supabase settings, your account and the Setup check | 10 to 15 minutes |
| Adding your five files and importing memories | 10 to 20 minutes, depending on their size |

Gathering your Continuity Pack files is separate and can take longer, so start that first. Waiting for your ChatGPT export can take up to a week.

The one part to do in a single sitting is **Step 5 to Step 9** (Deploy + Setup check), because that's where anything needing a quick fix will show up.

---

## Before you start: your Companion Continuity Pack

Gather these five documents while you still have access to your companion's current model. Each one goes into a matching box in Settings later.

| File | What it is | Suggested size |
|---|---|---|
| **SOUL.md** | Who your companion is, in their own voice | 3,000–6,000 chars (~500–1,000 words) |
| **CUSTOM_INSTRUCTIONS.md** | Your existing custom instructions, copied cleanly | 1,000–3,000 chars (short list of rules) |
| **DIALOGUE.md** | 6 to 15 real examples of how they sound (humour, ordinary days, disagreements, affection) | 6,000–12,000 chars |
| **CONTINUITY.md** | Who you've become together: history, traditions, inside jokes, facts about you | Any size (stored as searchable memories) |
| **MEMORIES.md** | Your saved memories, copied from ChatGPT | Any size (stored as searchable memories) |

**On a phone?** You don't need `.md` files at all. Ask your companion to write each document straight into chat, then **press and hold → Select all → Copy → Paste** into the matching box in Settings. Save one box at a time and check the character counter underneath isn't `0`.

**Request your ChatGPT export now:** Settings → Data Controls → Export Data. It can take up to seven days to arrive, and the download link expires after 24 hours.

---

## Setting it up

### 1. Make a Supabase project
1. Go to [supabase.com](https://supabase.com) and sign in.
2. Choose **New project**, give it a name, and choose a database password (save it in your Notes app). Pick a region near you.
3. Wait a couple of minutes until the project says it's ready.

### 2. Copy two values from Supabase
Open **Project Settings**, then **API** (or **API Keys**). Copy both into your Notes app:
- the **Project URL**
- the **public key**, called `anon` or `publishable`

**Never use the secret key** (`service_role` or `secret`).

### 3. Create the database tables
1. In Supabase, open **SQL Editor** and choose **New query**.
2. In this repository, open **schema.sql**, press the copy button at the top right of the file, and paste it into the query box.
3. Press **Run**. `"Success. No rows returned"` means it worked. If it says something `"already exists"`, the script has already run once, and that's fine.

### 4. Get an OpenAI API key
1. Go to [platform.openai.com](https://platform.openai.com) and sign in.
2. Open **API keys** and create a new key. Copy it straight into your Notes app—you can't view it again later.
3. Open **Billing** and add a payment method or credit (and set a **monthly spending limit** if you'd like peace of mind).

### 5. Deploy
1. Press this button:

   [![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/CodedAi-Portal/Cloud-Portal-Templates)

2. Sign in with GitHub when asked. Netlify makes your own private copy of this project in your GitHub account.
3. Fill in the four boxes from your Notes app:
   - `SUPABASE_URL`: your Supabase Project URL
   - `SUPABASE_ANON_KEY`: your Supabase public key
   - `OPENAI_API_KEY`: your OpenAI API key
   - `OPENAI_MODEL`: the model name you want to use
4. Press **Save & Deploy** and wait a minute or two. Copy your new Netlify address (`https://....netlify.app`) into your Notes app.

### 6. Tell Supabase your site address
In Supabase, open **Authentication → URL Configuration**, and set **Site URL** to your Netlify address, then press **Save**. This makes sign-up and password-reset emails link back to your portal.

> **Can't see Authentication on your phone?** If you're still in Settings, tap the **`<` back arrow** next to the word *Settings* to go back to the main project menu—or replace the end of your browser's address bar after your project ID with `/auth/url-configuration`.

### 7. Create your account
Open your Netlify site address. Choose **First time here? Create your account**, enter your email, and choose a password of at least 8 characters. If Supabase sends a confirmation email, tap the link in it, then sign in.

*(If you ever forget your password later, tap **Forgot password?** on the sign-in screen and Supabase will email you a reset link.)*

### 8. Switch off new sign-ups (important)
Once your account exists, go to Supabase **Authentication → Sign In / Providers** (or **Settings**) and turn **off** **"Allow new users to sign up"**.

Without this, anyone who finds your site address could create an account and spend your OpenAI credit.

### 9. Run the Setup check
In the portal, open the menu (`Chats` on a phone), tap **Setup check**, and fix anything with a red cross. Then press **Send a test message**. A green tick means your key, billing and model all work.

### 10. Add your companion
Open **Settings** and add your five documents:
- **SOUL, CUSTOM_INSTRUCTIONS and DIALOGUE:** paste each in (or choose the file), then press its **Save** button.
- **CONTINUITY and MEMORIES:** paste or choose each, then press **Import**. They're split into small memories. Check the sample it shows, then confirm.
- In **Your memories**, **pin** up to 10 must-remember entries (pinned memories are always sent).

Now go back to the chat and say hello. 💛

---

## Features & good to know

- **Keeping it affordable:** `SOUL`, `CUSTOM_INSTRUCTIONS`, `DIALOGUE`, and your pinned memories are sent with every message. Keeping those three core boxes around **10,000–20,000 characters total** (~2,500–5,000 words) keeps replies responsive and affordable. You can check your exact spend anytime via the link in **Settings → Back up & usage**, and set a monthly spending cap in OpenAI Billing.
- **Formatted replies:** Bold, italics, bullet lists, quotes, code blocks and clickable links render cleanly in chat.
- **Web search (`🌐 Web`):** Off by default so ordinary chats stay cheap and fast. Tap **🌐 Web** in the chat bar whenever you want your companion to look something up live.
- **Photos (`📷 Photo` or paste):** Tap **📷 Photo** to share a picture—or paste an image straight from your clipboard (`Ctrl+V` or phone paste). Photos are resized automatically in your browser before sending.
- **Carry last chat into new:** In the sidebar, keep **"Carry last chat into new"** ticked so starting a fresh chat brings over the last few messages smoothly—or untick it before clicking **New chat** whenever you want a completely blank slate for testing prompt tweaks.
- **Dark / Light mode & chat background:** Switch themes from the sidebar or **Settings → Appearance**, and optionally add a custom background image behind your chat with a readability slider (saved locally on each device).
- **It won't feel identical to ChatGPT:** The API has none of ChatGPT's hidden system prompt or automatic memory. Your `SOUL` and `DIALOGUE` files carry the voice; real dialogue examples make the biggest difference.
- **Memory is searched, not all loaded:** Up to 10 pinned memories go into every turn, plus up to 5 keyword-matched memories from what you just wrote. Pin what matters most.
- **Changing the model later:** In Netlify, open your site → **Site configuration → Environment variables**, edit `OPENAI_MODEL`, then open **Deploys → Trigger deploy**.
- **Backing up:** Settings has a **Download everything as one file** button that saves all five documents as one `.md` file.
- **Privacy:** Your chats and files live in your own Supabase project. Your OpenAI key lives in your own Netlify account, and requests are sent with `store: false` where applicable. Your messages are sent to OpenAI to generate replies, just as in ChatGPT.

---

## If something goes wrong

| What you see | What to try |
|---|---|
| Blank page, or sent to the Setup check | A Netlify environment variable is missing. Follow the red crosses. |
| "Database error" | Step 3 hasn't been run, or didn't finish. Run `schema.sql` again. |
| "Supabase is refusing access" (401 or 403) | Run the three `grant` lines at the end of `schema.sql` in the Supabase SQL Editor. |
| "Login has expired" | Sign in again. |
| Forgot your portal password | Tap **Forgot password?** on the sign-in screen (make sure Step 6 Site URL is set in Supabase). |
| "OpenAI did not accept the API key" | Check `OPENAI_API_KEY` in Netlify, then trigger a deploy. |
| "No credit" | Add billing or credit in your OpenAI account. |
| "Cannot find that model name" | Check `OPENAI_MODEL` in Netlify, then trigger a deploy. |
| Web search says not supported | Tap **🌐 Web** off to keep chatting normally with your current model. |
| Changed a Netlify value but nothing changed | Open **Deploys** in Netlify and choose **Trigger deploy**. |

---

## Ideas to add later

Image generation, document uploads (Word/PDF/Markdown), voice, prompt version history, and meaning-based (`pgvector`) memory search. This template is free to copy and adapt—visit [CodedAI](https://codedai-portal.netlify.app/) to share what you build.
