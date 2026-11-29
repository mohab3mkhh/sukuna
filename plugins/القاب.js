// plugins/القاب.js
// 👑 نظام الألقاب المتكامل — SUKUNA BOT / MOHAB
//
//  .تلقيب <اللقب>   (بمنشن أو رد) ← أدمن بس: يسجّل اللقب + يبحث عن صورة له (بينترست) + أزرار [تأكيد ✅] [حذف 🗑️]
//  .لقبه            (بمنشن أو رد) ← يعرض صورة ولقب الشخص + أزرار [تغيير اللقب ✏️] [حذف اللقب 🗑️] (للأدمن)
//  .القاب           ← قائمة بكل ألقاب الجروب مع منشن لكل شخص
//  .مسح_لقب         (بمنشن أو رد) ← حذف لقب بالأمر (للأدمن)
//
//  • اللقب خاص بالجروب ده بس (متخزّن في بيانات الجروب).
//  • الصورة: بيستخدم أمر بينترست بتاعك لو لقاه محمّل (أي بلجن أمره بينترست/pinterest/pin)، وإلا بيبحث مباشرة في بينترست.
//  • الأزرار بتشتغل للأدمن بس.

import fs from 'fs'
import path from 'path'
import * as baileys from '@whiskeysockets/baileys'

// نفس طريقة lib/buttons.js بس بنضيف منشن حقيقي جوه البطاقة (sendButtons الأصلية مبتدعمش المنشن)
const pick = k => baileys[k] ?? baileys.default?.[k]
const proto = pick('proto')
const generateWAMessageFromContent = pick('generateWAMessageFromContent')
const prepareWAMessageMedia = pick('prepareWAMessageMedia')

async function sendButtons(conn, jid, { text = '', footer = '', image, buttons = [], quoted, mentions = [] } = {}) {
  let imageMessage = null
  if (image) {
    const src = Buffer.isBuffer(image) ? { image } : { image: image.url ? { url: image.url } : image }
    imageMessage = (await prepareWAMessageMedia(src, { upload: conn.waUploadToServer })).imageMessage
  }
  const IM = proto.Message.InteractiveMessage
  const interactiveMessage = IM.create({
    body: IM.Body.create({ text }),
    footer: IM.Footer.create({ text: footer }),
    header: IM.Header.create({ title: '', hasMediaAttachment: !!imageMessage, ...(imageMessage ? { imageMessage } : {}) }),
    nativeFlowMessage: IM.NativeFlowMessage.create({
      buttons: buttons.map(b => ({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: b.text, id: String(b.id ?? b.text) }) })),
      messageParamsJson: '',
    }),
    contextInfo: { mentionedJid: mentions },
  })
  const msg = generateWAMessageFromContent(jid, {
    viewOnceMessage: { message: { messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 }, interactiveMessage } },
  }, { userJid: conn.user?.id, quoted })
  const biz = { tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }
  const bot = { tag: 'bot', attrs: { biz_bot: '1' } }
  await conn.relayMessage(jid, msg.message, { messageId: msg.key.id, additionalNodes: String(jid).endsWith('@g.us') ? [biz] : [biz, bot] })
  return msg
}

const FOOTER = '⛩️ SUKUNA BOT ⛩️'
const MAX_TITLE = 30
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

/* ───────────── البحث عن صورة (أمر بينترست بتاعك ← وإلا بينترست مباشرة) ───────────── */
const matchesCmd = (plug, words) => {
  const c = plug?.command
  const list = Array.isArray(c) ? c : c ? [c] : []
  return list.some(x => words.some(w => x instanceof RegExp ? x.test(w) : String(x).toLowerCase() === w))
}

// بنشغّل بلجن بينترست بتاعك بـ "conn مزيّف" يلتقط الصورة بدل ما يبعتها في الجروب
async function viaUserPlugin(conn, m, query) {
  const words = ['بينترست', 'بنترست', 'pinterest', 'pin']
  const entry = Object.entries(global.plugins || {}).find(([file, p]) => !/القاب/.test(file) && matchesCmd(p, words))
  if (!entry) return null
  const [file, plug] = entry
  let resolveCap
  const captured = new Promise(r => (resolveCap = r))
  const take = v => {
    if (!v) return
    if (Buffer.isBuffer(v)) return resolveCap({ buffer: v })
    if (typeof v === 'string' && /^https?:/.test(v)) return resolveCap({ url: v })
    if (v.url && /^https?:/.test(v.url)) return resolveCap({ url: v.url })
  }
  const ghost = new Proxy(conn, {
    get(t, prop) {
      if (prop === 'sendMessage') return async (jid, content) => {
        if (content?.image) take(content.image)
        else if (Array.isArray(content?.album)) take(content.album.find(a => a.image)?.image)
        return { key: { id: 'GHOST' } }
      }
      if (prop === 'sendFile') return async (jid, file2) => { take(file2); return { key: { id: 'GHOST' } } }
      if (prop === 'relayMessage' || prop === 'sendPresenceUpdate' || prop === 'reply') return async () => ({ key: { id: 'GHOST' } })
      const v = t[prop]
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const fakeM = Object.create(m)
  Object.assign(fakeM, { text: query, quoted: undefined, reply: async () => ({ key: { id: 'GHOST' } }), react: async () => {} })
  const args = query.split(/\s+/).filter(Boolean)
  const run = (async () => {
    try {
      await plug.call(ghost, fakeM, {
        conn: ghost, args, _args: args, text: query, usedPrefix: '.', command: 'بينترست',
        isROwner: true, isOwner: true, isAdmin: true, isBotAdmin: true, isPrems: true,
        participants: [], user: {}, chat: {}, settings: {},
      })
    } catch (e) { console.log('[ألقاب] بلجن بينترست فشل:', file, e?.message) }
    return null
  })()
  return Promise.race([captured, run, sleep(35_000).then(() => null)])
}

// بحث مباشر في بينترست (احتياطي)
async function pinterestDirect(q) {
  const src = `/search/pins/?q=${encodeURIComponent(q)}&rs=typed`
  const data = { options: { isPrefetch: false, query: q, scope: 'pins', no_fetch_context_on_resource: false }, context: {} }
  const url = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(src)}&data=${encodeURIComponent(JSON.stringify(data))}&_=${Date.now()}`
  const r = await fetch(url, {
    headers: { 'user-agent': UA, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json', 'x-pinterest-appstate': 'active' },
    signal: AbortSignal.timeout(20_000),
  })
  const j = await r.json()
  const urls = (j?.resource_response?.data?.results || [])
    .map(x => x?.images?.orig?.url || x?.images?.['736x']?.url).filter(Boolean).slice(0, 10)
  if (!urls.length) return null
  return { url: urls[Math.floor(Math.random() * urls.length)] }
}

async function findImage(conn, m, query) {
  try { const r = await viaUserPlugin(conn, m, query); if (r) return r } catch (e) { console.log('[ألقاب] بينترست بتاعك:', e?.message) }
  try { return await pinterestDirect(query) } catch (e) { console.log('[ألقاب] بينترست المباشر:', e?.message) }
  return null
}

// نحوّل نتيجة البحث لحاجة نقدر نخزّنها: رابط، أو ملف على القرص (لو الصورة جت Buffer)
function stash(chatId, key, img) {
  if (!img) return {}
  if (img.url) return { imgUrl: img.url }
  try {
    fs.mkdirSync(IMG_DIR, { recursive: true })
    const file = path.join(IMG_DIR, `${digits(chatId)}_${key}.jpg`)
    fs.writeFileSync(file, img.buffer)
    return { imgFile: file }
  } catch { return {} }
}
function loadImg(rec) {
  if (rec?.imgUrl) return { url: rec.imgUrl }
  if (rec?.imgFile) { try { return fs.readFileSync(rec.imgFile) } catch {} }
  return null
}

/* ───────────── إرسال البطاقة (صورة + أزرار) ───────────── */
async function sendCard(conn, m, { text, mentions, image, buttons }) {
  try {
    if (!image) throw new Error('no-image')
    // أزرار + صورة في الهيدر
    const card = await sendButtons(conn, m.chat, { text, footer: FOOTER, image, buttons, quoted: m, mentions })
    return card
  } catch (e) {
    // لو الأزرار/الصورة فشلت: صورة بكابشن، وبعدها الأوامر مكتوبة
    const hint = '\n\n' + buttons.map(b => `• ${b.text}: ${b.id}`).join('\n')
    if (image) {
      try {
        const src = Buffer.isBuffer(image) ? image : { url: image.url }
        return await conn.sendMessage(m.chat, { image: src, caption: text + hint, mentions }, { quoted: m })
      } catch {}
    }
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
    text: `*「 تسجيل لقب 」*\n\n👤 تم تسجيل لقب @${num}\n👑 اللقب: *${title}*\n\n${img ? '' : '⚠️ ملقتش صورة للقب ده.\n\n'}اضغط *تأكيد* لتثبيت اللقب، أو *حذف* لإلغائه.`,
    mentions: [who.jid],
    image: img?.buffer || img || null,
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

    let image = loadImg(rec)
    if (!image) {   // الصورة اتمسحت (ريستارت/ديبلوي) ← نجيب غيرها ونحفظها
      const img = await findImage(conn, m, rec.title)
      if (img) { Object.assign(rec, stash(m.chat, who.key, img)); persist(); image = img.buffer || img }
    }
    return sendCard(conn, m, {
      text: `*「 اللقب 」*\n\n👤 @${num}\n👑 اللقب: *${rec.title}* ${rec.confirmed ? '✅' : '⏳'}`,
      mentions: [who.jid],
      image,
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