// plugins/تفاعل-ستيكر.js
// ⛩️ SUKUNA STICKER REACT
// كل شخص يضيف لحد 3 ستيكرات (ونفس الستيكر ينفع يتكرر)، وصاحب البوت بس لحد 10.
// كل ما يبعت رسالة البوت يتفاعل عليها بكل ستيكراته (الستيكر بيظهر ملتصق تحت رسالته — messageAssociation).
//   .تفاعل_ستيكر اضف        (ريبلاي على ستيكر)
//   .تفاعل_ستيكر قائمة
//   .تفاعل_ستيكر حذف 2
//   .تفاعل_ستيكر مسح
//   .تفاعل_ستيكر ايقاف / تشغيل

import fs from 'fs'
import path from 'path'

const MAX_STICKERS = 3        // الحد العادي لأي حد
const OWNER_MAX_STICKERS = 10 // الحد لصاحب البوت بس
const OWNER_NUMBER = '201036547166'
const COOLDOWN_MS = 5000
const DB_DIR = './data'
const DB_FILE = path.join(DB_DIR, 'sticker-reactions.json')

const num = (j) => String(j || '').split('@')[0].split(':')[0]
const idsOf = (m) => [...new Set([m.sender, m.key?.participant, m.key?.participantAlt, m.key?.participantPn]
    .filter(Boolean).map(num))]

// الحد الأقصى المسموح له حسب الهوية (صاحب البوت بياخد حد أعلى)
const maxFor = (ids) => ids.includes(OWNER_NUMBER) ? OWNER_MAX_STICKERS : MAX_STICKERS

/* ---------- التخزين (قاعدة بيانات البوت لو موجودة، وإلا ملف JSON) ---------- */
function store() {
    if (global.db?.data) {
        global.db.data.stickerReact ||= { users: {}, alias: {} }
        return global.db.data.stickerReact
    }
    if (!global.__stickerReact) {
        try {
            global.__stickerReact = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { users: {}, alias: {} }
        } catch { global.__stickerReact = { users: {}, alias: {} } }
        global.__stickerReact.users ||= {}
        global.__stickerReact.alias ||= {}
    }
    return global.__stickerReact
}
function save() {
    if (global.db?.data) return // بتتحفظ مع قاعدة بيانات البوت
    try {
        fs.mkdirSync(DB_DIR, { recursive: true })
        fs.writeFileSync(DB_FILE, JSON.stringify(global.__stickerReact, null, 2))
    } catch (e) { console.error('[تفاعل_ستيكر] حفظ:', e.message) }
}

function findUser(ids) {
    const s = store()
    for (const id of ids) {
        const key = s.alias[id] || id
        if (s.users[key]) return { key, user: s.users[key] }
    }
    return null
}

/* ---------- استخراج بيانات الستيكر من الرسالة المقتبسة ---------- */
function findSticker(obj, depth = 0, seen = new Set()) {
    if (!obj || typeof obj !== 'object' || depth > 7) return null
    if (Buffer.isBuffer(obj) || ArrayBuffer.isView(obj)) return null
    if (seen.has(obj)) return null
    seen.add(obj)

    if (obj.stickerMessage) return obj.stickerMessage
    if (obj.mtype === 'stickerMessage' && obj.msg) return obj.msg
    if (obj.mimetype === 'image/webp' && obj.fileSha256 && obj.mediaKey) return obj

    for (const key of Object.keys(obj)) {
        if (['key', 'chat', 'sender', 'sock', 'conn'].includes(key)) continue
        const r = findSticker(obj[key], depth + 1, seen)
        if (r) return r
    }
    return null
}

function stickerFromQuoted(m) {
    const q = m.quoted
    if (!q) return null
    const cands = [m.msg?.contextInfo?.quotedMessage, q.fakeObj?.message, q.message, q.msg, q].filter(Boolean)
    for (const c of cands) {
        const s = findSticker(c)
        if (s) return s
    }
    return null
}

const b64 = (v) => {
    if (!v) return v
    if (typeof v === 'string') return v
    if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v).toString('base64')
    return v
}
const toNum = (v) => (v === undefined || v === null) ? undefined : Number(v.toString?.() ?? v)

function prepare(st) {
    return {
        url: st.url,
        directPath: st.directPath,
        fileSha256: b64(st.fileSha256),
        fileEncSha256: b64(st.fileEncSha256),
        mediaKey: b64(st.mediaKey),
        mimetype: st.mimetype || 'image/webp',
        height: st.height || 512,
        width: st.width || 512,
        fileLength: toNum(st.fileLength),
        mediaKeyTimestamp: toNum(st.mediaKeyTimestamp),
        firstFrameLength: st.firstFrameLength,
        firstFrameSidecar: b64(st.firstFrameSidecar),
        isAnimated: !!st.isAnimated
    }
}

// نرجّع الحقول الثنائية Buffer قبل الإرسال
function toMessage(saved) {
    const o = { ...saved, contextInfo: {}, stickerSentTs: Date.now(), isAvatar: false, isAiSticker: false, isLottie: false }
    for (const k of ['fileSha256', 'fileEncSha256', 'mediaKey', 'firstFrameSidecar']) {
        if (typeof o[k] === 'string') o[k] = Buffer.from(o[k], 'base64')
    }
    return o
}

/* ---------- الأمر ---------- */
const handler = async (m, { conn, text, usedPrefix, command }) => {
    const [sub, arg] = (text || '').trim().split(/\s+/)
    const s = store()
    const ids = idsOf(m)
    const primary = ids[0]
    const found = findUser(ids)
    const limit = maxFor(ids)

    if (!sub) {
        return m.reply(
            `🎭 *تفاعل ستيكر*\n\n` +
            `${usedPrefix + command} اضف _(ريبلاي على ستيكر)_\n` +
            `${usedPrefix + command} قائمة\n` +
            `${usedPrefix + command} حذف <رقم>\n` +
            `${usedPrefix + command} مسح\n` +
            `${usedPrefix + command} ايقاف | تشغيل\n\n` +
            `بعد ما تضيف ستيكر، كل رسالة تبعتها البوت هيتفاعل عليها بكل ستيكراتك (أقصى ${limit}).`
        )
    }

    /* ===== اضف ===== */
    if (['اضف', 'أضف', 'اضافة', 'add'].includes(sub)) {
        if (!m.quoted) return m.reply('❌ اعمل رد على الستيكر واكتب الأمر.')

        const sticker = stickerFromQuoted(m)
        if (!sticker) return m.reply('❌ الرسالة المحددة ليست ستيكر.')

        const prepared = prepare(sticker)
        if (!prepared.url || !prepared.mediaKey) return m.reply('❌ تعذر استخراج بيانات الستيكر.')

        const rec = found?.user || (s.users[primary] = { enabled: true, stickers: [], createdAt: Date.now() })
        const key = found?.key || primary
        for (const id of ids) if (id !== key) s.alias[id] = key

        // ملحوظة: مبقيناش بنمنع تكرار نفس الستيكر، ينفع تضيفه أكتر من مرة
        if (rec.stickers.length >= limit) {
            return m.reply(`❌ وصلت للحد الأقصى (${limit}/${limit})\nاحذف واحد الأول: ${usedPrefix + command} حذف <رقم>`)
        }

        rec.stickers.push(prepared)
        save()

        const idType = String(m.sender).endsWith('@lid') ? 'LID' : 'رقم'
        return m.reply(
            `🎭 *SUKUNA STICKER REACT*\n\n` +
            `⚙️ *إضافة ستيكر*\n\n` +
            `➜ *الهوية:* ${m.sender}\n` +
            `➜ *نوع الهوية:* ${idType}\n` +
            `➜ *رقم الستيكر:* ${rec.stickers.length}/${limit}\n` +
            `➜ *الحالة:* ✅ تم الحفظ`
        )
    }

    if (!found) return m.reply(`ℹ️ معندكش ستيكرات مضافة.\nاستخدم: ${usedPrefix + command} اضف (ريبلاي على ستيكر)`)
    const rec = found.user

    /* ===== قائمة ===== */
    if (['قائمة', 'القائمة', 'list'].includes(sub)) {
        await m.reply(`🎭 *ستيكراتك (${rec.stickers.length}/${limit})* — ${rec.enabled ? '✅ مفعّل' : '⏸️ موقوف'}\nبالترتيب 1 → ${rec.stickers.length}:`)
        for (const st of rec.stickers) {
            await conn.relayMessage(m.chat, { stickerMessage: toMessage(st) }, {})
        }
        return
    }

    /* ===== حذف ===== */
    if (['حذف', 'احذف', 'del'].includes(sub)) {
        const n = parseInt(arg, 10)
        if (!n || n < 1 || n > rec.stickers.length) return m.reply(`❌ اكتب رقم من 1 إلى ${rec.stickers.length}`)
        rec.stickers.splice(n - 1, 1)
        save()
        return m.reply(`✅ تم حذف الستيكر رقم ${n}\n📦 المتبقي: ${rec.stickers.length}/${limit}`)
    }

    /* ===== مسح ===== */
    if (['مسح', 'مسح_الكل', 'clear'].includes(sub)) {
        rec.stickers = []
        save()
        return m.reply('✅ تم مسح كل ستيكراتك وإيقاف التفاعل')
    }

    if (['ايقاف', 'إيقاف', 'off'].includes(sub)) { rec.enabled = false; save(); return m.reply('⏸️ تم إيقاف التفاعل معاك') }
    if (['تشغيل', 'تفعيل', 'on'].includes(sub)) { rec.enabled = true; save(); return m.reply('✅ تم تشغيل التفاعل معاك') }

    return m.reply(`❌ أمر غير معروف. اكتب ${usedPrefix + command} للمساعدة`)
}

/* ---------- التفاعل التلقائي (ستيكر ملتصق برسالتك) ---------- */
const lastReact = new Map()

handler.before = async function (m, { conn }) {
    try {
        if (!m || !m.sender || m.fromMe || m.isBaileys || m.key?.fromMe) return false

        const body = String(m.text || m.body || m.message?.conversation || m.message?.extendedTextMessage?.text || '').trim()
        if (!body) return false
        if (/^[.!#\/]/.test(body)) return false // مش بنتفاعل مع الأوامر

        const found = findUser(idsOf(m))
        if (!found || !found.user.enabled || !found.user.stickers.length) return false

        const now = Date.now()
        if (now - (lastReact.get(found.key) || 0) < COOLDOWN_MS) return false
        lastReact.set(found.key, now)

        // بيتفاعل بكل ستيكراتك (حتى الحد المسموح ليك) واحد ورا التاني
        for (const st of found.user.stickers) {
            await conn.relayMessage(m.chat, {
                messageContextInfo: {
                    messageAssociation: { associationType: 11, parentMessageKey: m.key }
                },
                stickerMessage: toMessage(st)
            }, {})
            await new Promise(r => setTimeout(r, 400))
        }
    } catch (e) {
        console.error('[تفاعل_ستيكر:before]', e?.message)
    }
    return false // نكمل باقي البلجنز عادي
}

handler.help = ['تفاعل_ستيكر اضف']
handler.tags = ['sticker']
handler.command = /^(تفاعل_ستيكر|تفاعل-ستيكر|stickerreact)$/i

export default handler