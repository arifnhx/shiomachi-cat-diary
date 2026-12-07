---
name: coastal-cat-drama
description: >-
  End-to-end production workflow for horizontal (16:9) YouTube comedic slice-of-life
  live-action Japanese drama episodes starring two chubby talking cats in vests, their
  Grandpa, a white cat friend, and coastal village townsfolk using Google Flow
  (Nano Banana 2.1 + Omni 1.2 Flash 15s) and optional ffmpeg assembly/subtitles.
  Supports 1-minute pilot cuts (4 x 15s), 8-minute episodes (8 x 1-minute segments),
  10-minute episodes (10 x 1-minute segments), and multi-day story arcs with flexible cast and locations.
  Use when scripting, storyboarding, generating in Google Flow, downloading, or assembling
  coastal cat drama episodes.
---

# Coastal Cat Drama (*Shio-machi Days*) — Production Skill

Produces warm, 35mm live-action Japanese slice-of-life comedic drama episodes (`16:9` horizontal YouTube format, **100% spoken Japanese dialogue** + coastal town ambience) starring **two chubby talking cats in distinct vests** living with **Grandpa** in a small Japanese coastal port town.

## Core World, Cast & Voice Rules (Non-Negotiable)
1. **100% Realistic Live-Action 35mm Cinema:** Warm Japanese coastal film look (natural ocean sunlight, soft film grain, lived-in wooden houses, *shotengai* shopping street, harbor). Never cartoon, never 3D CGI, never anthropomorphic furry characters.
2. **Chubby Cat Duo in Distinct Vests:**
   - **Kuma (くま):** Chubby **grey-and-white** domestic shorthair wearing a **muted navy-blue quilted cotton cat vest**.
   - **Mikan (みかん):** Chubby **orange-and-white tabby** wearing a **warm forest-green knit plaid cat vest**.
   - Both cats are noticeably **plump / slightly fat** (never skinny) and wear their signature vests consistently.
   - **Grandpa Kenzo (健三おじいちゃん, 72):** Sun-weathered Japanese **coastal fisherman grandfather** with thin round wire-frame glasses, a twisted white towel headband (*hachimaki*), short silver hair, light stubble, and a dark indigo-blue cotton wrap jacket (*samue / noragi*) over a white undershirt.
3. **Human Meals on Tall Wooden Stools (NEVER On The Table):** At mealtimes, both cats sit upright on their own **tall round wooden stools** pulled up to the regular-height dining table with **Grandpa Kenzo** and eat the **exact same home-cooked Japanese human menu** (his fresh-caught grilled fish, rice, miso soup, curry, ramen, melon, etc. — never dry pet kibble). **STRICTLY PROHIBITED:** Cats **NEVER** climb, stand, or walk on top of the dining table — they sit strictly on their stools and hop directly from their stools down onto the floor.
4. **The Real-Paw Utensil Rule, Prop Continuity & Exact Count Guardrails:** Both cats hold small wooden spoons or chopsticks strictly with their **anatomically real round furry cat paws** (clutched between paw pads — **NEVER** human fingers, thumbs, or anthropomorphic hands). Always state exact counts (e.g., *"exactly TWO cats total — one Kuma, one Mikan — never duplicate any cat"*; *"exactly TWO tiny wooden spoons total — no extra spoons"*). Across consecutive clips in the same location, explicitly re-state persistent props (e.g., *"breakfast plates, rice bowls, and miso soup remain on the table"*) so props never vanish between 15s cuts. Off the stool, they walk, hop, loaf, and groom **100% like real cats**.
5. **100% Japanese Dialogue + Kawaii Anime Cat Voices + ZERO Music:**
   - **ALL spoken dialogue is in natural Japanese** (optional English `.srt` subtitles can be burned in later).
   - **STRICTLY NO MUSIC:** Never prompt background music, guitar, or soundtrack stings in Omni video prompts — **dialogue and natural ambient foley ONLY** (music is always added separately in post-production).
   - **Cats speak in kawaii child-like young female Japanese anime voices** (cute, expressive, slightly sassy/bubbly anime mascot timbre contrasting comedically with their realistic chubby cat bodies).
   - **MANDATORY:** Every single Omni 1.2 Flash video prompt **MUST explicitly include the full verbatim Voice Lock** from [series-bible.md](./references/series-bible.md) for every speaking character in that clip. Never omit or shorten voice descriptions.
6. **Deadpan Normalcy:** Grandpa and all townsfolk (neighbors, grocery store owner, barber, fisherman) talk with the cats completely casually as equals.

## Flexible Episode Structure & Creative Freedom
- **No Repetitive Formula:** Do **NOT** force every episode into the same single-day tour of the same townsfolk (e.g., always Home → Shiro → Grocery → Barbershop → Pier → Dinner). Vary the story engine, pacing, locations, and cast so each episode feels fresh and surprising.
- **Multi-Day Story Arcs:** Episodes may span **multiple days** (e.g., Day 1 preparation / building + Day 2 festival or payoff, weekend projects, seasonal shifts) whenever the story benefits from time passing. Use clear, cozy visual time transitions (morning light, dusk lanterns, dinner-to-next-morning cuts).
- **Expanding Cast & World:** Freely introduce **new cats, new townsfolk, and new Shio-machi locations** (workshops, shrines, bakeries, train stations, beaches, seasonal festivals, neighboring hills) rather than recycling the same encounters. Keep Kuma, Mikan, and Grandpa Kenzo as the heart of the show, while letting guest characters drive fresh dynamics.
- **Episode Lengths:**
  - **Pilot / Test Cut (`1 minute` = `4 × 15s`):** Cold open or standalone 1-minute scene.
  - **Standard Episode (`8 minutes` = `8 × 1-minute segments` = `32 × 15s`):** Single-day or compact two-day slice-of-life arc.
  - **Extended Episode (`10 minutes` = `10 × 1-minute segments` = `40 × 15s`):** Ideal for **2-day arcs**, building/craft projects, seasonal festivals, or ensemble stories with new characters.
- **Organic 4-Part Narrative Rhythm (Adapt Freely):**
  1. **Opening Hook:** Start anywhere that fits the story (workshop, snowy garden, bus stop, shrine steps, dining table, harbor).
  2. **Development & Discovery (Day 1 / Act 1–2):** Introduce the goal, new faces or cats, hands-on activity, and playful complications.
  3. **Turning Point / Event (Day 2 / Act 3):** Time-skip or shift in setting/stakes (e.g., festival opening, rainstorm, big reveal, mini-crisis) with comedic teamwork.
  4. **Warm Landing:** Quiet emotional/atmospheric beat + heartwarming comedic payoff (doesn't always have to end at Grandpa's dining table).

## Modular Casting System (Attach Only Relevant Refs Per Segment)
In Google Flow, attach only the **3–4 Master Reference Sheets** needed for the current scene from [series-bible.md](./references/series-bible.md):
- **Home scenes:** `Master Ref A (Kuma & Mikan)` + `Master Ref B (Grandpa Kenzo)` + `Master Ref C (Grandpa's House & Harbor)`
- **Town / *Shotengai* scenes:** `Master Ref A (Kuma & Mikan)` + `Guest Ref D (Shiro White Cat)` + `Guest Ref E/F (Townsfolk & Storefront)`

## Step-by-Step Execution in Google Flow (`flow.google.com`)

### 1. Script & Storyboard Plan
Write `<series>-epXX-<slug>.md` containing:
- **Named Master Reference Sheets:** Character & location sheets include **clean, legible name labels** (e.g., `KUMA`, `MIKAN`, `GRANDPA KENZO`, `SHIRO`, `AUNTIE SACHIKO`, `MR. SATO`, `MASTER TAKESHI`) so models lock identity, vests, and props accurately.
- **Numbered `2×2` or `2×3` Storyboard Sheet (1 sheet per 15s/10s clip):** Use **one** horizontal `16:9` storyboard sheet per clip (`2×2` for 4 beats or `2×3` for 5–6 beats) with **clean panel numbers (`1`, `2`, `3`, `4`...)** in the corner of each panel. **Detailed Continuity Throughout Every Shot:** Never write lazy or abbreviated panel descriptions—explicitly re-state each character's full locked appearance (hairstyle, exact clothing/vests, props like baskets/sling bags), exact character counts, exact spatial placement (e.g., waiting at the stop, standing outside on the curb before boarding), and setting details in *every* panel and video prompt so nothing drifts across cuts.
- **Dynamic Shot Variety:** Never rely only on medium shots. Deliberately vary framing across panels: wide coastal establishing shots, cat-eye low-angle tracking shots, over-the-shoulder (OTS) shots, tight close-ups (CU), and expressive extreme close-ups (ECU of paws, whiskers, eyes, or food).
- **Calm, Heartwarming Pacing (NO Rushing):** *Shio-machi Days* is a **calming, heartwarming, funny slice-of-life drama**. Never cram too much dialogue or frantic action into 15 seconds. Allow quiet breathing room, gentle pauses, deadpan reaction beats, and natural coastal rhythm (1–2 unhurried dialogue exchanges + atmospheric beat per 15s clip).
- **Omni 1.2 Flash 15s** video prompts with:
  - Anti-grid-bleed opener (hiding grid lines and panel numbers in the final video).
  - **Mandatory Verbatim Voice Locks** for every speaking character in that clip.
  - `[0:00–0:04]` timestamped beats matching the numbered panels, with exact **Japanese dialogue lines** (plus English subtitle lines documented underneath for reference).
  - Coastal town ambient sound cues (strictly NO music).

### 2. Generate Visual Assets in Google Flow
- **Phase 1 — Master Reference Sheets (Image · Nano Banana 2.1 · 16:9 · x1 · 0 credits):** Generate once and reuse across episodes.
- **Phase 2 — Storyboard Sheets (Image · Nano Banana 2.1 · 16:9 · x1 · 0 credits):** Attach that scene's named Master Refs and generate **one** numbered `2×2` or `2×3` widescreen `16:9` storyboard sheet per 15s clip. Inspect every panel for consistent characters, vests/accessories, space, and dynamic shot variety before generating video.
- **Phase 3 — 15s Omni Videos (Video · Omni 1.2 Flash · Ingredients · 16:9 · 720p · 15s):**
  - **CRITICAL:** Always set output count to **`x1`** (60 credits per gen). **NEVER use `x2`**.
  - Attach the scene's **Master Refs + that Clip's single numbered Storyboard Sheet**.
  - Start every video prompt with:
    > *"Animate the numbered widescreen scenes from the Storyboard sheet sequentially as a full-screen 16:9 horizontal live-action 35mm Japanese comedic drama with unhurried, calming cinematic pacing. Never show grid lines, panel numbers, borders, or split-screen panels."*
  - Keep Japanese spoken lines unhurried (1–2 calm exchanges per 15s clip, leaving room for natural pauses and reactions) so kawaii voice clarity, lip-sync, and heartwarming comedic timing stay natural.
  - **Rename After Generation:** Once each Storyboard Sheet or Omni video finishes generating in Google Flow, immediately rename the Flow generation with its **Episode number and Shot/Clip number** (e.g., `Ep01-Shot01-SB`, `Ep01-Shot01`, `Ep01-Shot02`, etc.) so assets stay organized in the project grid and download cleanly.

### 3. Download & Optional Assembly
- Download generated clips at **720p Original size** (0 credits).
- Only run `assemble_episode.ps1` when the user wants clips stitched or English `.srt` subtitles burned in:
  ```powershell
  powershell -File .agents/skills/coastal-cat-drama/scripts/assemble_episode.ps1 `
    -ClipsDir <episode-dir>/clips `
    -OutPath <episode-dir>/<Episode>-Final.mp4 `
    -SubtitlesPath <episode-dir>/<Episode>-en.srt
  ```
