# animoji

A fast, searchable gallery of animated Telegram emoji and sticker packs: 785 animations in 7 packs.

**Live:** https://wyosa.github.io/animoji/

- Search by emoji (`💸`, `❤️` also finds `❤️‍🔥`) or by word in English or Russian (`money`, `деньги`, `кот`, `unicorn`).
- Click a pack tile to show only that pack; click it again to show everything shuffled.
- Open any animation to scrub frames, copy its emoji or a link to the file, or download the `.tgs`.
- Light and dark themes, adjustable tile size, and a “Play all” switch for slower machines.

## Layout

```
emojis/<Pack>/<name>.tgs   animations (Lottie, gzipped), named after what they show
emojis/<Pack>/emojis.json  {"money-with-wings": "💸", …}: emoji per file, in sticker order
emojis/<Pack>/pack.json    {"title": "…", "keywords": "…", "cover": "<file name>"}: optional
build.mjs                  generates data/ (not committed)
index.html                 the whole page, no build step for the UI
```

`pack.json` keywords make a pack searchable by its own name, e.g. `duck утка` for Utya Duck.
Besides `.tgs`, packs may contain `.json` Lottie files, `.webm` videos and `.webp`/`.png`/`.gif` images.

## Run locally

```sh
node build.mjs                    # Node 20.11+
python3 -m http.server            # then open http://localhost:8000
```

`node build.mjs` also writes `data/<Pack>.js` bundles, so `index.html` works when opened
straight from disk (`file://`), where browsers block `fetch`. Emoji names in English and Russian come
from [emojibase](https://emojibase.dev) and are cached in `.cache/`.

## Add a pack

1. Put the files in `emojis/<PackName>/`.
2. Add `emojis.json` with an emoji for every file (or let the build read emoji from the animation names).
   With a bot token, the emoji can be pulled from Telegram:
   `TELEGRAM_BOT_TOKEN=… node build.mjs --telegram PackName=telegram_set_name`
3. Optionally add `pack.json` with a title and search keywords.
4. Run `node build.mjs` and check the page.

## Deploy

Every push to `main` runs `.github/workflows/pages.yml`, which builds `data/packs.js` and publishes
`index.html`, `emojis/` and `data/packs.js` to GitHub Pages (Settings → Pages → Source: GitHub Actions).

The sticker packs belong to their authors; this is a non-commercial viewer.
