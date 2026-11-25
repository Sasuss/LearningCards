# Learning Cards

Flashcards whose answer side can be a **video** – built for learning sign language, but it works for any
cards with video, sound, pictures or plain text.

- **Import a zip, a folder, loose files or a shared Google Drive folder.** Every media file becomes a card
  named after the file: `gold.mp4` → **gold**. Subfolders (e.g. one per chapter) become separate decks,
  grouped under the zip or folder name.
- **Study any combination of decks** – one chapter, the next one, or both.
- **Two modes:** *Review* (spaced repetition with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs),
  the algorithm modern Anki uses) and *Practice* (free drill, shuffled, doesn't touch the schedule).
- **Real cards:** the word is on a card that flips over (click, tap or Space) to show the sign; deck pages
  are a grid of flip cards too.
- **Both directions:** word → sign (recall the sign, check the video) and sign → word (watch, then name it).
- **Skip** moves to the next card without marking it right or wrong (nothing is recorded).
- **Often-missed cards** – cards you got wrong in at least half of your recent answers – are flagged on the
  deck page, listed in Stats, and can be practised on their own.
- **Streak, daily goal and stats:** activity calendar, cards per day, recall rate, progress per deck.
- **Video tools for signing:** loop, 0.5× / 0.75× speed, replay.
- **Private and offline:** everything is stored in the browser (IndexedDB). No account, no server.
  Installable as an app (PWA). Backups move your data to another device.
- **English and Czech** interface.

## Getting started

Requires Node.js 20+.

```powershell
npm install
npm run dev
```

Open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | End-to-end tests (Playwright; run `npx playwright install chromium` once) |
| `node scripts/make-fixtures.mjs` | Generate sample sign videos and zips in `tests/e2e/.generated/` |

## How importing works

| File in the zip / folder | Card |
|---|---|
| `Znaky/Lekce 1/gold.mp4` | **gold** in deck *Lekce 1*, group *Znaky* |
| `good_morning.webm` | **good morning** (underscores become spaces) |
| `01_gold.mp4` | **gold** when "Remove numbering" is on (the original order is kept) |
| `notes.txt`, `.DS_Store`, `__MACOSX/` | skipped |

Supported media: mp4, m4v, webm, mov, ogv, mkv · mp3, m4a, aac, wav, ogg, flac · gif, jpg, png, webp, avif.
Whether a format plays depends on the browser; MP4 (H.264) and WebM play everywhere.

Before anything is saved you get a preview where you can rename cards and decks, leave files out, and choose
to add the files to an existing deck instead (cards with the same name are matched, so your progress on them
is kept). Zips made on Czech Windows store names in the CP852 code page; those are decoded correctly.

**Sharing decks:** *Export deck* (on a deck's page) makes a zip of its videos named after the cards. Anyone
can import it, and card names and notes come along.

## Google Drive import (optional)

Importing from a Drive link needs a Google API key (free):

1. Open [console.cloud.google.com](https://console.cloud.google.com/) and create a project.
2. *APIs & Services → Library*: enable the **Google Drive API**.
3. *APIs & Services → Credentials → Create credentials → API key*. Restrict it to the Google Drive API and,
   under *Website restrictions*, to your site's address (e.g. `https://your-site.example/*` and
   `http://localhost:5173/*`).
4. Either paste the key in the app's **Settings → Google Drive**, or build it in for everyone by creating
   `.env.local` with `VITE_GOOGLE_API_KEY=your-key` before `npm run build`.

The Drive folder must be shared as **"Anyone with the link"**. Subfolders become decks. Without a key you can
still use Drive's own *Download* on the folder and import the resulting zip.

## Data and storage

Everything lives in the browser's IndexedDB on that device. The app asks the browser to keep the data
persistent (*Settings → Storage*); on iPhone/iPad, add the app to the home screen so Safari doesn't clear it.
Use *Settings → Backup* to download everything (decks, videos, progress) as one zip and restore it elsewhere.

## Deploying

`npm run build` produces a static site in `dist/` that works from any static host or sub-path (hash routing,
relative asset paths), for example Cloudflare Pages, Netlify or GitHub Pages: point the host at `npm run build`
with output directory `dist`.

## Project layout

```
src/db/        Dexie schema, data operations, settings
src/import/    file-name → title rules, CP852 decoding, import plan, sources (zip, folder, files, Drive), commit
src/study/     FSRS wrapper, session queues, session loading
src/stats/     study-day boundaries, streak
src/backup/    full backup / restore, deck export
src/pages/     Library, Deck, Import, Study setup, Study, Stats, Settings
src/i18n/      en.json, cs.json
tests/unit/    Vitest tests      tests/e2e/   Playwright tests
```
