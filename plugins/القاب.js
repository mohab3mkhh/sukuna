// plugins/القاب.js
// 👑 نظام الألقاب المتكامل — SUKUNA BOT / MOHAB
//
//  .تلقيب <اللقب>   (بمنشن أو رد) ← أدمن بس: يسجّل اللقب + يبحث عن صورة له (بينترست) + أزرار [تأكيد ✅] [حذف 🗑️]
//  .لقبه            (بمنشن أو رد) ← يعرض صورة ولقب الشخص + أزرار [تغيير اللقب ✏️] [حذف اللقب 🗑️] (للأدمن)
//  .القاب           ← قائمة بكل ألقاب الجروب مع منشن لكل شخص
//  .مسح_لقب         (بمنشن أو رد) ← حذف لقب بالأمر (للأدمن)
//
//  • اللقب خاص بالجروب ده بس (متخزّن في بيانات الجروب).
//  • الأزرار: نفس شكل أزرار القائمة (buttonsMessage) مبنية جوه الملف، مفيش حاجة تانية مطلوبة.
//  • الصورة: نفس مصادر أمر بينتر (بينترست مباشرة + scraper + APIs) وبيترجم اللقب العربي للإنجليزي.
//  • الأزرار بتشتغل للأدمن بس.

import fs from 'fs'
import path from 'path'
import axios from 'axios'
import * as baileys from '@whiskeysockets/baileys'
import * as BL from '../lib/buttons.js'   // lib/buttons.js بتاعك (sendButtons + btn لو موجود)

const FOOTER = '⛩️ SUKUNA BOT ⛩️'
const MAX_TITLE = 30
const NICK_DEBUG = true   // يبعت سبب فشل ButtonV2 في الشات (خليه false بعد ما تتأكد إن الأزرار اشتغلت)
const AWAIT_MS = 2 * 60_000
const IMG_DIR = path.join(process.cwd(), 'nick_images')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

const norm = j => String(j || '').split('@')[0].split(':')[0]
const digits = j => norm(j).replace(/\D/g, '')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const box = (title, ...lines) => `*╮═≼『⛩️┃${title}┃⛩️』≽═╭*\n${lines.map(l => `*┇⌗╎${l}*`).join('\n')}\n*╯✯≼══━━﹂⛩️﹁━━══≽✯*`

if (!global.nickAwait) global.nickAwait = new Map()   // chat|sender → { key, exp }

/* ───────────── قاعدة البيانات (جوه بيانات الجروب) ───────────── */
function nicks(chatId) {
  const chats = global.db.data.chats || (global.db.data.chats = {})
  const chat = chats[chatId] || (chats[chatId] = {})
  return chat.nicks || (chat.nicks = {})
}
const persist = () => { try { global.db?.write?.()?.catch?.(() => {}) } catch {} }

/* ───────────── الأدمن + هوية الشخص (LID أو رقم) ───────────── */
const idsOf = p => [p?.id, p?.lid, p?.jid, p?.phoneNumber].filter(Boolean)
async function groupInfo(conn, m) {
  const meta = await conn.groupMetadata(m.chat)
  const parts = meta.participants || []
  const find = jid => { const n = norm(jid); return n ? parts.find(p => idsOf(p).some(x => norm(x) === n)) : undefined }
  return { meta, parts, find }
}
// مفتاح ثابت للشخص (الرقم الحقيقي لو متاح) + الـ jid الصالح للمنشن
function identity(info, jid) {
  const p = info.find(jid)
  if (!p) return { key: digits(jid), jid }
  const real = idsOf(p).find(x => String(x).endsWith('@s.whatsapp.net'))
  return { key: digits(real || p.id), jid: p.id || jid, isAdmin: !!p.admin }
}
async function checkAdmin(conn, m, extra) {
  if (extra.isAdmin || extra.isROwner) return true
  try {
    const info = await groupInfo(conn, m)
    return !!identity(info, m.sender).isAdmin || (m.key?.participantAlt && !!identity(info, m.key.participantAlt).isAdmin)
  } catch { return false }
}

/* ───────────── البحث عن صورة (نفس مصادر أمر بينتر بتاعك) ───────────── */
const cleanUrl = u => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '')
const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

async function collect(fns, ms, tag) {
  const settled = await Promise.all(fns.map(([name, fn]) =>
    Promise.race([Promise.resolve().then(fn), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])
      .catch(e => { console.log(`[ألقاب:${tag}:${name}] ${e?.message || e}`); return [] })))
  return settled.flat()
}

async function pinterestDirect(query) {
  const data = { options: { query, scope: 'pins', page_size: 50, no_fetch_context_on_resource: false }, context: {} }
  const res = await axios.get('https://www.pinterest.com/resource/BaseSearchResource/get/', {
    params: { source_url: `/search/pins/?q=${query}`, data: JSON.stringify(data), _: Date.now() },
    headers: {
      'User-Agent': UA, Accept: 'application/json, text/javascript, */*, q=0.01', 'Accept-Language': 'en-US,en;q=0.9',
      'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active', 'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
    },
    timeout: 20000,
  })
  return res?.data?.resource_response?.data?.results || []
}

const TR_CACHE = new Map()
async function translateToEn(text) {
  if (!/[؀-ۿ]/.test(text)) return null
  if (TR_CACHE.has(text)) return TR_CACHE.get(text)
  let out = null
  try {
    const mod = await import('@vitalets/google-translate-api')
    const tr = mod.translate || mod.default
    const r = await Promise.race([tr(text, { to: 'en' }), sleep(8000).then(() => { throw new Error('timeout') })])
    out = String(r?.text || '').trim() || null
  } catch (e) { console.log('[ألقاب:ترجمة]', e?.message || e) }
  TR_CACHE.set(text, out)
  return out
}

async function searchImageUrls(query) {
  const en = await translateToEn(query)
  const queries = [...new Set([query, en].filter(Boolean))]
  const sources = []
  for (const q of queries) {
    sources.push(
      [`direct(${q.slice(0, 10)})`, async () => (await pinterestDirect(q)).map(p => cleanUrl(p?.images?.orig?.url || p?.images?.['736x']?.url)).filter(Boolean)],
      [`scraper(${q.slice(0, 10)})`, async () => {
        const scraper = await import('../lib/scraper.js')
        const r = await scraper.pinterest.search(q, 30)
        return (r?.result?.pins || []).map(pin => cleanUrl(pin?.media?.images?.orig?.url)).filter(Boolean)
      }],
      [`siputzx(${q.slice(0, 10)})`, async () => {
        const res = await axios.get(`https://api.siputzx.my.id/api/s/pinterest?query=${encodeURIComponent(q)}`, { timeout: 15000 })
        return (Array.isArray(res?.data?.data) ? res.data.data : []).map(r => cleanUrl(r?.images_url)).filter(Boolean)
      }],
      [`dorratz(${q.slice(0, 10)})`, async () => {
        const res = await axios.get(`https://api.dorratz.com/v2/pinterest?q=${encodeURIComponent(q)}`, { timeout: 15000 })
        return (Array.isArray(res?.data) ? res.data : []).map(r => cleanUrl(r?.image)).filter(Boolean)
      }],
      [`vercel(${q.slice(0, 10)})`, async () => {
        const res = await axios.get(`https://pinterest-api-one.vercel.app/?q=${encodeURIComponent(q)}`, { timeout: 15000 })
        return (Array.isArray(res?.data?.images) ? res.data.images : []).map(cleanUrl).filter(Boolean)
      }],
    )
  }
  return [...new Set(await collect(sources, 18000, 'صور'))]
}

async function downloadImage(url) {
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 25000, maxContentLength: 15 * 1024 * 1024, headers: { 'User-Agent': UA, Referer: 'https://www.pinterest.com/' } })
  const buf = Buffer.from(r.data)
  if (buf.length < 2000) throw new Error('صورة صغيرة جداً')
  return buf
}

// بيرجّع { url, buffer } (بنحمّل الصورة فعلياً عشان نضمن إنها شغالة وتتبعت زي ما هي)
async function findImage(conn, m, query) {
  let urls = []
  try { urls = await searchImageUrls(query) } catch (e) { console.log('[ألقاب] البحث فشل:', e?.message) }
  console.log(`[ألقاب] "${query}" ← ${urls.length} نتيجة`)
  for (const url of shuffle(urls).slice(0, 6)) {
    try { return { url, buffer: await downloadImage(url) } } catch (e) { console.log('[ألقاب] تحميل الصورة فشل:', e?.message) }
  }
  return null
}

// نخزّن الصورة كملف (عشان تفضل) + الرابط
function stash(chatId, key, img) {
  if (!img) return {}
  const out = {}
  if (img.url) out.imgUrl = img.url
  try {
    fs.mkdirSync(IMG_DIR, { recursive: true })
    const file = path.join(IMG_DIR, `${digits(chatId)}_${key}.jpg`)
    fs.writeFileSync(file, img.buffer)
    out.imgFile = file
  } catch {}
  return out
}
async function loadImg(rec) {
  if (rec?.imgFile) { try { return fs.readFileSync(rec.imgFile) } catch {} }
  if (rec?.imgUrl) { try { return await downloadImage(rec.imgUrl) } catch {} }
  return null
}

/* ───────────── إرسال البطاقة (lib/buttons.js) ───────────── */
// نفس طريقة أمر بينتر: لو lib فيه btn بنستخدمه، وإلا زرار quick_reply خام
function quick(text, id) {
  const btn = BL.btn
  const name = ['quickReply', 'quick_reply', 'reply', 'quick', 'button', 'cta_reply'].find(k => typeof btn?.[k] === 'function')
    || Object.keys(btn || {}).find(k => /quick|reply/i.test(k) && typeof btn[k] === 'function')
  if (name) return btn[name](text, id)
  return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: text, id: String(id) }) }
}

// lib/buttons.js مبتدعمش المنشن، فبنلفّ الـ conn بحيث أي رسالة أزرار بتعدّي منه يتضاف لها mentionedJid قبل الإرسال
// (الـ lib بيتستخدم زي ما هو من غير أي تعديل)
function findInteractive(o, d = 0) {
  if (!o || typeof o !== 'object' || d > 6) return null
  if (o.interactiveMessage) return o.interactiveMessage
  for (const k of Object.keys(o)) { const r = findInteractive(o[k], d + 1); if (r) return r }
  return null
}
function withMentions(conn, jids) {
  if (!jids?.length) return conn
  return new Proxy(conn, {
    get(t, prop) {
      if (prop === 'relayMessage') return (jid, message, opts) => {
        try {
          const im = findInteractive(message)
          if (im) im.contextInfo = { ...(im.contextInfo || {}), mentionedJid: jids }
        } catch {}
        return t.relayMessage(jid, message, opts)
      }
      const v = t[prop]
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
}

// ① الشكل الجديد (زي أزرار القائمة): رسالة buttonsMessage — الأزرار تحت الرسالة + الصورة thumbnail في الهيدر + منشن حقيقي
//    (مبنية هنا جوه الملف نفسه، من غير NIXCODE ومن غير أي تعديل في lib/buttons.js)
// ② lib/buttons.js (احتياطي لو الأولى فشلت)
// الرسالة كلها (صورة + نص + أزرار) رسالة واحدة
const bk = k => baileys[k] ?? baileys.default?.[k]

async function sendButtonsCard(conn, jid, { text, footer, thumb, buttons, mentions = [], quoted }) {
  const generateWAMessageFromContent = bk('generateWAMessageFromContent')
  let jpegThumbnail = null
  if (thumb) {
    let buf = Buffer.isBuffer(thumb) ? thumb : await downloadImage(thumb)
    try { const sharp = (await import('sharp')).default; buf = await sharp(buf).resize(300, 300, { fit: 'cover', position: 'center' }).jpeg({ quality: 80 }).toBuffer() } catch (e) { console.log('[ألقاب] sharp:', e?.message) }
    jpegThumbnail = buf
  }
  const build = opts => generateWAMessageFromContent(jid, {
    buttonsMessage: {
      contentText: text,
      footerText: footer,
      headerType: 6,
      locationMessage: { degreesLatitude: 0, degreesLongitude: 0, name: '', address: '', jpegThumbnail },
      viewOnce: true,
      contextInfo: mentions.length ? { mentionedJid: mentions } : {},
      buttons: buttons.map(b => ({ buttonId: String(b.id), buttonText: { displayText: b.text }, type: 1 })),
    },
  }, { userJid: conn.user?.id || conn.user?.jid, ...opts })
  const biz = { tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }
  const relay = async msg => {
    await conn.relayMessage(msg.key.remoteJid || jid, msg.message, { messageId: msg.key.id, additionalNodes: [biz] })
    return msg
  }
  try { return await relay(build({ quoted })) }                       // برد على رسالة الأمر
  catch (e1) {
    console.error('[ألقاب] إرسال مع quoted فشل:', e1?.message || e1)
    return await relay(build({}))                                      // من غير رد
  }
}

async function sendCard(conn, m, { text, image, imageUrl, buttons, mentions = [] }) {
  try {
    return await sendButtonsCard(conn, m.chat, { text, footer: FOOTER, thumb: image || imageUrl || null, buttons, mentions, quoted: m })
  } catch (e) {
    console.error('[ألقاب] الشكل الجديد فشل، هجرّب lib/buttons:', e?.stack || e)
    if (NICK_DEBUG) await conn.sendMessage(m.chat, { text: `⚠️ [ألقاب-debug] الأزرار الجديدة فشلت:\n${String(e?.stack || e?.message || e).slice(0, 600)}` }).catch(() => {})
  }
  const send = BL.sendButtons || BL.default
  try {
    return await send(withMentions(conn, mentions), m.chat, {
      title: '', subtitle: '', text, footer: FOOTER, image: image || undefined,
      buttons: buttons.map(b => quick(b.text, b.id)), quoted: m, mentions,
    }, m)
  } catch (e) {
    console.error('[ألقاب] الأزرار فشلت:', e?.message || e)
    const hint = '\n\n' + buttons.map(b => `• ${b.text}: ${b.id}`).join('\n')
    if (image) { try { return await conn.sendMessage(m.chat, { image, caption: text + hint, mentions }, { quoted: m }) } catch {} }
    return conn.sendMessage(m.chat, { text: text + hint, mentions }, { quoted: m })
  }
}

/* ───────────── تسجيل لقب ───────────── */
function cleanTitle(t) {
  return String(t || '').replace(/@\d{5,}/g, '').replace(/\s+/g, ' ').trim()
}

async function applyNick(conn, m, info, targetJid, rawTitle, usedPrefix) {
  const title = cleanTitle(rawTitle)
  if (!title) return conn.sendMessage(m.chat, { text: box('تنبيه', 'اكتب اللقب بعد الأمر') }, { quoted: m })
  if (title.length > MAX_TITLE) return conn.sendMessage(m.chat, { text: box('تنبيه', `اللقب طويل (الحد ${MAX_TITLE} حرف)`) }, { quoted: m })

  const who = identity(info, targetJid)
  if (!who.key) return conn.sendMessage(m.chat, { text: box('تنبيه', 'مقدرتش أحدد الشخص') }, { quoted: m })
  if (digits(conn.user?.id) === who.key) return conn.sendMessage(m.chat, { text: box('تنبيه', 'مينفعش ألقّب نفسي 😅') }, { quoted: m })

  await conn.sendMessage(m.chat, { react: { text: '🔎', key: m.key } }).catch(() => {})
  const img = await findImage(conn, m, title)

  const db = nicks(m.chat)
  db[who.key] = {
    title, jid: who.jid, by: m.sender, at: Date.now(), confirmed: false,
    ...stash(m.chat, who.key, img),
  }
  persist()

  const num = norm(who.jid)
  await sendCard(conn, m, {
    text: `*「 تسجيل لقب 」*\n\n👤 تم تسجيل لقب @${num}\n👑 اللقب: *${title}*\n${img ? '' : '\n⚠️ ملقتش صورة للقب ده.\n'}\nاضغط *تأكيد* لتثبيت اللقب، أو *حذف* لإلغائه.`,
    mentions: [who.jid],
    image: img?.buffer || null,
    imageUrl: img?.url || null,
    buttons: [
      { id: `${usedPrefix}لقب_تاكيد ${who.key}`, text: 'تأكيد ✅' },
      { id: `${usedPrefix}لقب_حذف ${who.key}`, text: 'حذف 🗑️' },
    ],
  })
  await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {})
}

/* ───────────── الأمر ───────────── */
const handler = async (m, extra = {}) => {
  const { conn, text = '', args = [], usedPrefix = '.', command } = extra
  const cmd = String(command || '').replace(/^[.!#/]/, '')
  const say = (t, mentions) => conn.sendMessage(m.chat, { text: t, mentions }, { quoted: m })

  if (!m.isGroup) return say(box('تنبيه', 'الأمر ده للجروبات بس'))

  let info
  try { info = await groupInfo(conn, m) } catch (e) { return say(box('خطأ', 'مقدرتش أقرا بيانات الجروب')) }
  const target = (m.mentionedJid && m.mentionedJid[0]) || m.quoted?.sender
  const adminOnly = async () => {
    if (await checkAdmin(conn, m, extra)) return true
    await say(box('تنبيه', 'الأمر ده للأدمن بس ⛔'))
    return false
  }

  /* ── .تلقيب <لقب> ── */
  if (cmd === 'تلقيب') {
    if (!(await adminOnly())) return
    if (!target) return say(box('تلقيب', 'منشن الشخص أو رد على رسالته', `مثال: ${usedPrefix}تلقيب سوكونا`))
    const title = text.replace(/@\d{5,}/g, '').trim()
    return applyNick(conn, m, info, target, title, usedPrefix)
  }

  /* ── .لقبه ── */
  if (cmd === 'لقبه') {
    if (!target) return say(box('لقبه', 'منشن الشخص أو رد على رسالته'))
    const who = identity(info, target)
    const rec = nicks(m.chat)[who.key]
    const num = norm(who.jid)
    if (!rec) return say(`*「 اللقب 」*\n\n👤 @${num}\n\nمفيش لقب مسجّل للشخص ده في الجروب.${'\n\n'}> ${FOOTER}`, [who.jid])

    let image = await loadImg(rec)
    if (!image) {   // الصورة اتمسحت (ريستارت/ديبلوي) ← نجيب غيرها ونحفظها
      const img = await findImage(conn, m, rec.title)
      if (img) { Object.assign(rec, stash(m.chat, who.key, img)); persist(); image = img.buffer }
    }
    return sendCard(conn, m, {
      text: `*「 اللقب 」*\n\n👤 @${num}\n👑 اللقب: *${rec.title}* ${rec.confirmed ? '✅' : '⏳'}`,
      mentions: [who.jid],
      image,
      imageUrl: rec.imgUrl || null,
      buttons: [
        { id: `${usedPrefix}لقب_تغيير ${who.key}`, text: 'تغيير اللقب ✏️' },
        { id: `${usedPrefix}لقب_حذف ${who.key}`, text: 'حذف اللقب 🗑️' },
      ],
    })
  }

  /* ── .القاب ── */
  if (/^(القاب|ألقاب|الالقاب)$/.test(cmd)) {
    const db = nicks(m.chat)
    const entries = Object.values(db)
    if (!entries.length) return say(box('الألقاب', 'مفيش ألقاب مسجّلة في الجروب ده'))
    const lines = entries.map((r, i) => `${i + 1}. @${norm(r.jid)} ⟡ *${r.title}*${r.confirmed ? '' : ' ⏳'}`)
    for (let i = 0; i < lines.length; i += 40) {
      const part = entries.slice(i, i + 40)
      const body = lines.slice(i, i + 40).join('\n')
      await say(`*「 ألقاب الجروب 」*\n\n${body}${i + 40 >= lines.length ? `\n\n👥 العدد: ${lines.length}\n> ${FOOTER}` : ''}`, part.map(r => r.jid))
    }
    return
  }

  /* ── أزرار + مسح (للأدمن بس) ── */
  if (['لقب_تاكيد', 'لقب_حذف', 'لقب_تغيير', 'مسح_لقب'].includes(cmd)) {
    if (!(await adminOnly())) return
    // المفتاح جاي من الزرار (رقم) أو من المنشن/الرد
    let key = digits(text.split(/\s+/)[0])
    let who
    if (cmd === 'مسح_لقب' || !key) {
      if (!target) return say(box('تنبيه', 'منشن الشخص أو رد على رسالته'))
      who = identity(info, target); key = who.key
    }
    const db = nicks(m.chat)
    const rec = db[key]
    if (!rec) return say(box('تنبيه', 'اللقب ده اتحذف أو مش موجود'))
    const num = norm(rec.jid)

    if (cmd === 'لقب_تاكيد') {
      if (rec.confirmed) return say(box('تأكيد', 'اللقب متأكد بالفعل ✅'))
      rec.confirmed = true; persist()
      return say(`*「 تأكيد اللقب 」*\n\n✅ تم تأكيد لقب @${num}\n👑 *${rec.title}*\n\n> ${FOOTER}`, [rec.jid])
    }
    if (cmd === 'لقب_حذف' || cmd === 'مسح_لقب') {
      if (rec.imgFile) { try { fs.unlinkSync(rec.imgFile) } catch {} }
      delete db[key]; persist()
      return say(`*「 حذف اللقب 」*\n\n🗑️ تم حذف لقب @${num} (*${rec.title}*)\n\n> ${FOOTER}`, [rec.jid])
    }
    // لقب_تغيير
    global.nickAwait.set(`${m.chat}|${m.sender}`, { key, exp: Date.now() + AWAIT_MS, prefix: usedPrefix })
    return say(`*「 تغيير اللقب 」*\n\n✏️ اكتب اللقب الجديد لـ @${num} في رسالة واحدة (خلال دقيقتين)\nأو اكتب *إلغاء*.\n\n> ${FOOTER}`, [rec.jid])
  }
}

/* ───────────── استقبال اللقب الجديد بعد زرار "تغيير اللقب" ───────────── */
handler.before = async function (m, extra = {}) {
  try {
    if (!m.isGroup || !m.text || m.fromMe) return
    const k = `${m.chat}|${m.sender}`
    const w = global.nickAwait.get(k)
    if (!w) return
    if (Date.now() > w.exp) { global.nickAwait.delete(k); return }
    const text = m.text.trim()
    if (/^[.!#/]/.test(text)) return                      // أمر تاني ← مش اللقب
    const conn = extra.conn || this
    global.nickAwait.delete(k)
    if (/^(الغاء|إلغاء|cancel)$/i.test(text)) return conn.sendMessage(m.chat, { text: box('تغيير اللقب', 'تم الإلغاء') }, { quoted: m })
    const info = await groupInfo(conn, m)
    const rec = nicks(m.chat)[w.key]
    if (!rec) return
    await applyNick(conn, m, info, rec.jid, text, w.prefix || '.')
  } catch (e) { console.error('[ألقاب] before:', e?.message || e) }
}

handler.help = ['تلقيب <لقب>', 'لقبه', 'القاب', 'مسح_لقب']
handler.tags = ['group']
handler.command = /^(تلقيب|لقبه|القاب|ألقاب|الالقاب|مسح_لقب|لقب_تاكيد|لقب_حذف|لقب_تغيير)$/i
handler.group = true

export default handler