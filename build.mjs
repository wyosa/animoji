#!/usr/bin/env node
// Builds data/ for index.html. Every subfolder of emojis/ with sticker files is one pack.
//
//   node build.mjs                 # data/packs.js + data/<pack>.js bundles for opening via file://
//   node build.mjs --no-bundles    # only data/packs.js (what the web page needs)
//   TELEGRAM_BOT_TOKEN=… node build.mjs --telegram AnimatedEmojis=AnimatedEmojies
//
// emojis/<pack>/emojis.json  {"money-with-wings": "💸", …} — emoji per file and the order of files.
//                            Files missing from it go last; their emoji come from the animation name.
// emojis/<pack>/pack.json    {"title": "…", "cover": "<file name>", "keywords": "words to search the pack by"}
//
// Emoji names in English and Russian (emojibase) are baked into data/packs.js, so searching
// for “money” or «деньги» works without extra requests. They are cached in .cache/.
//
// Over http(s) the page fetches each .tgs on demand. Over file:// browsers do not allow fetch,
// so the page falls back to data/<pack>.js, which carries the whole pack as base64.

import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs'
import { join, extname, basename } from 'node:path'
import { gunzipSync } from 'node:zlib'

const root = import.meta.dirname
const packsDir = join(root, 'emojis')
const dataDir = join(root, 'data')
const cacheDir = join(root, '.cache')
const EMOJIBASE = 'https://cdn.jsdelivr.net/npm/emojibase-data@16.0.3/'
const LOTTIE = new Set(['.tgs', '.json'])
const MEDIA = new Set(['.webm', '.webp', '.png', '.gif', '.apng'])
const SKIP_FILES = new Set(['emojis.json', 'pack.json'])

const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true })
const emojiRe = /(?:\p{RI}\p{RI}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|\p{EMod})?(?:‍\p{Extended_Pictographic}(?:️|\p{EMod})?)*)/gu
// Same normalisation as in index.html: no variation selectors, no skin tones.
const normEmoji = (s) => s.replace(/[︎️]/g, '').replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '')

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback
  return JSON.parse(readFileSync(path, 'utf8'))
}

function isMediaFile(f) {
  const ext = extname(f).toLowerCase()
  return !SKIP_FILES.has(f) && !f.startsWith('.') && (LOTTIE.has(ext) || MEDIA.has(ext))
}

async function fillFromTelegram(spec) {
  const [dir, setName = dir] = spec.split('=')
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required')
  const res = await fetch(`https://api.telegram.org/bot${token}/getStickerSet?name=${encodeURIComponent(setName)}`)
  const body = await res.json()
  if (!body.ok) throw new Error(`Telegram: ${body.description}`)
  const stickers = body.result.stickers
  const files = readdirSync(join(packsDir, dir)).filter(isMediaFile).sort(natural)
  // Match by file size first (Telegram keeps it), otherwise by position in the set.
  const bySize = new Map()
  for (const s of stickers) bySize.set(s.file_size, bySize.has(s.file_size) ? null : s)
  const path = join(packsDir, dir, 'emojis.json')
  const map = readJson(path, {})
  let bySizeHits = 0
  files.forEach((f, i) => {
    const size = statSync(join(packsDir, dir, f)).size
    const hit = bySize.get(size)
    if (hit) bySizeHits++
    const sticker = hit ?? stickers[i]
    if (sticker?.emoji) map[basename(f, extname(f))] = sticker.emoji
  })
  writeFileSync(path, JSON.stringify(map, null, 2) + '\n')
  console.log(`${dir}: ${stickers.length} stickers in “${setName}”, ${bySizeHits} of ${files.length} matched by size, the rest by position`)
}

async function emojibase(lang) {
  const file = join(cacheDir, `emojibase-${lang}.json`)
  if (existsSync(file)) return readJson(file)
  try {
    const res = await fetch(EMOJIBASE + lang + '/compact.json')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const list = await res.json()
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(file, JSON.stringify(list))
    return list
  } catch (err) {
    console.warn(`Emoji names (${lang}) did not load: ${err.message}. Word search will only use file names.`)
    return []
  }
}

const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--telegram') await fillFromTelegram(argv[++i])
}
const bundles = !argv.includes('--no-bundles')

const packDirs = readdirSync(packsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
  .map((d) => d.name)
  .sort(natural)

rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir)

const packs = []
const used = new Set()
for (const dir of packDirs) {
  const map = readJson(join(packsDir, dir, 'emojis.json'), {})
  const meta = readJson(join(packsDir, dir, 'pack.json'), {})
  const order = new Map(Object.keys(map).map((k, i) => [k, i]))
  const rank = (f) => order.get(basename(f, extname(f))) ?? Infinity
  const files = readdirSync(join(packsDir, dir))
    .filter(isMediaFile)
    .sort((a, b) => rank(a) - rank(b) || natural(a, b))
  if (!files.length) continue

  const payload = {}
  const items = []
  for (const file of files) {
    const ext = extname(file).toLowerCase()
    const id = basename(file, extname(file))
    const raw = readFileSync(join(packsDir, dir, file))
    const item = { id, file, kind: LOTTIE.has(ext) ? 'lottie' : ext === '.webm' ? 'video' : 'image', size: raw.length }
    let name = ''

    if (item.kind === 'lottie') {
      const json = ext === '.tgs' ? gunzipSync(raw) : raw
      const lottie = JSON.parse(json.toString('utf8'))
      name = (lottie.nm ?? '').trim()
      Object.assign(item, { fr: lottie.fr, frames: lottie.op - lottie.ip, w: lottie.w, h: lottie.h })
      if (ext === '.json') item.plain = true
      // .tgs goes to the browser as is (gzip); DecompressionStream unpacks it.
      if (bundles) payload[id] = raw.toString('base64')
    }

    const source = map[id] ?? name
    item.emojis = [...new Set([...source.matchAll(emojiRe)].map((m) => m[0]))]
    for (const e of item.emojis) used.add(normEmoji(e))
    items.push(item)
  }

  if (bundles && Object.keys(payload).length) {
    writeFileSync(join(dataDir, `${dir}.js`), `(window.__EMOJI_DATA__ ||= {})[${JSON.stringify(dir)}] = ${JSON.stringify(payload)}\n`)
  }
  // cover — the pack's tile animation: a file name from pack.json, otherwise the first file.
  const cover = items.some((it) => it.id === meta.cover) ? meta.cover : items[0].id
  packs.push({ id: dir, title: meta.title ?? dir, keywords: meta.keywords ?? '', cover, items })
  const missing = items.filter((i) => !i.emojis.length).length
  console.log(`${dir}: ${items.length} files${missing ? `, ${missing} without emoji` : ''}`)
}

// Names only for the emoji that are actually used: label + keywords, English and Russian.
const names = {}
for (const lang of ['en', 'ru']) {
  for (const e of await emojibase(lang)) {
    const key = normEmoji(e.unicode)
    if (!used.has(key)) continue
    const rec = (names[key] ||= { en: '', ru: '', words: '' })
    rec[lang] ||= e.label
    rec.words = (rec.words + ' ' + e.label + ' ' + (e.tags || []).join(' ')).trim()
  }
}

writeFileSync(join(dataDir, 'packs.js'),
  `window.__EMOJI_PACKS__ = ${JSON.stringify(packs)}\nwindow.__EMOJI_NAMES__ = ${JSON.stringify(names)}\n`)
const total = packs.reduce((n, p) => n + p.items.length, 0)
console.log(`data/packs.js: ${packs.length} packs, ${total} files, names for ${Object.keys(names).length} of ${used.size} emoji${bundles ? '' : ' (no bundles)'}`)
