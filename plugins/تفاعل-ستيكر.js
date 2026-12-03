// plugins/تفاعل-ستيكر.js
// ⛩️ SUKUNA STICKER REACT
// كل شخص يضيف لحد 3 ستيكرات، وبعدها كل ما يبعت رسالة البوت يرد عليه بواحد منهم (عشوائي).
//   .تفاعل_ستيكر اضف        (ريبلاي على ستيكر)  → يضيف الستيكر لقائمتك
//   .تفاعل_ستيكر قائمة      → يعرض ستيكراتك
//   .تفاعل_ستيكر حذف 2      → يحذف الستيكر رقم 2
//   .تفاعل_ستيكر مسح        → يمسح كل ستيكراتك
//   .تفاعل_ستيكر ايقاف / تشغيل → يوقف/يشغل التفاعل معاك

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

const MAX_STICKERS = 3
const COOLDOWN_MS = 4000
const FILE = path.join(process.cwd(), 'stickerreact.json')

const num = (j) => String(j || '').split('@')[0].split(':')[0]
const idsOf = (m) => [...new Set([m.sender, m.key?.participant, m.key?.participantAlt, m.key?.participantPn]
    .filter(Boolean).map(num))]

/* ---------- التخزين (قاعدة بيانات البوت لو موجودة، وإلا ملف JSON) ---------- */
function loadFile() {
    try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return { users: {}, alias: {} } }
}
function store() {
    if (global.db?.data) {
        global.db.data.stickerReact ||= { users: {}, alias: {} }
        return global.db.data.stickerReact
    }
    if (!global.__stickerReact) global.__stickerReact = loadFile()
    return global.__stickerReact
}
function save() {
    if (global.db?.data) return // بتتحفظ مع قاعدة بيانات البوت
    try { fs.writeFileSync(FILE, JSON.stringify(global.__stickerReact)) } catch (e) { console.error('[تفاعل_ستيكر] حفظ:', e.message) }
}

function findUser(ids) {
    const s = store()
    for (const id of ids) {
        const key = s.alias[id] || id
        if (s.users[key]) return { key, user: s.users[key] }
    }
    return null
}

/* ---------- الأمر ---------- */
const handler = async (m, { conn, text, usedPrefix, command }) => {
    const [sub, arg] = (text || '').trim().split(/\s+/)
    const s = store()
    const ids = idsOf(m)
    const primary = ids[0]
    const found = findUser(ids)

    if (!sub) {
        return m.reply(
            `🎭 *تفاعل ستيكر*\n\n` +
            `${usedPrefix + command} اضف _(ريبلاي على ستيكر)_\n` +
            `${usedPrefix + command} قائمة\n` +
            `${usedPrefix + command} حذف <رقم>\n` +
            `${usedPrefix + command} مسح\n` +
            `${usedPrefix + command} ايقاف | تشغيل\n\n` +
            `بعد ما تضيف ستيكر، كل ما تبعت رسالة البوت هيرد عليك بواحد من ستيكراتك (أقصى ${MAX_STICKERS}).`
        )
    }

    /* ===== اضف ===== */
    if (['اضف', 'أضف', 'اضافة', 'add'].includes(sub)) {
        const q = m.quoted
        const mime = q?.mimetype || ''
        if (!q || !(mime === 'image/webp' || q.mediaType === 'sticker' || q.mtype === 'stickerMessage')) {
            return m.reply('⚠️ ريبلاي على ستيكر واكتب الأمر!')
        }

        const buf = await q.download()
        if (!buf || buf.length < 100) return m.reply('❌ تعذر تحميل الستيكر')
        const hash = crypto.createHash('sha1').update(buf).digest('hex')

        const rec = found?.user || (s.users[primary] = { enabled: true, stickers: [], createdAt: Date.now() })
        const key = found?.key || primary
        for (const id of ids) if (id !== key) s.alias[id] = key

        if (rec.stickers.some(x => x.h === hash)) return m.reply('ℹ️ الستيكر ده مضاف عندك قبل كده')
        if (rec.stickers.length >= MAX_STICKERS) {
            return m.reply(`❌ وصلت للحد الأقصى (${MAX_STICKERS}/${MAX_STICKERS})\nاحذف واحد الأول: ${usedPrefix + command} حذف <رقم>`)
        }

        rec.stickers.push({ h: hash, b64: buf.toString('base64') })
        save()

        const idType = String(m.sender).endsWith('@lid') ? 'LID' : 'رقم'
        return m.reply(
            `🎭 *SUKUNA STICKER REACT*\n\n` +
            `⚙️ *إضافة ستيكر*\n\n` +
            `➜ *الهوية:* ${m.sender}\n` +
            `➜ *نوع الهوية:* ${idType}\n` +
            `➜ *رقم الستيكر:* ${rec.stickers.length}/${MAX_STICKERS}\n` +
            `➜ *الحالة:* ✅ تم الحفظ`
        )
    }

    /* باقي الأوامر محتاجة المستخدم يكون عنده ستيكرات */
    if (!found) return m.reply(`ℹ️ معندكش ستيكرات مضافة.\nاستخدم: ${usedPrefix + command} اضف (ريبلاي على ستيكر)`)
    const rec = found.user

    /* ===== قائمة ===== */
    if (['قائمة', 'القائمة', 'list'].includes(sub)) {
        await m.reply(`🎭 *ستيكراتك (${rec.stickers.length}/${MAX_STICKERS})* — ${rec.enabled ? '✅ مفعّل' : '⏸️ موقوف'}\nبالترتيب 1 → ${rec.stickers.length}:`)
        for (const st of rec.stickers) {
            await conn.sendMessage(m.chat, { sticker: Buffer.from(st.b64, 'base64') }, { quoted: m })
        }
        return
    }

    /* ===== حذف ===== */
    if (['حذف', 'احذف', 'del'].includes(sub)) {
        const n = parseInt(arg, 10)
        if (!n || n < 1 || n > rec.stickers.length) return m.reply(`❌ اكتب رقم من 1 إلى ${rec.stickers.length}`)
        rec.stickers.splice(n - 1, 1)
        save()
        return m.reply(`✅ تم حذف الستيكر رقم ${n}\n📦 المتبقي: ${rec.stickers.length}/${MAX_STICKERS}`)
    }

    /* ===== مسح ===== */
    if (['مسح', 'مسح_الكل', 'clear'].includes(sub)) {
        rec.stickers = []
        save()
        return m.reply('✅ تم مسح كل ستيكراتك')
    }

    /* ===== ايقاف / تشغيل ===== */
    if (['ايقاف', 'إيقاف', 'off'].includes(sub)) { rec.enabled = false; save(); return m.reply('⏸️ تم إيقاف التفاعل معاك') }
    if (['تشغيل', 'تفعيل', 'on'].includes(sub)) { rec.enabled = true; save(); return m.reply('✅ تم تشغيل التفاعل معاك') }

    return m.reply(`❌ أمر غير معروف. اكتب ${usedPrefix + command} للمساعدة`)
}

/* ---------- التفاعل التلقائي ---------- */
const lastReact = new Map()

handler.before = async (m, { conn }) => {
    try {
        if (!m || m.fromMe || m.isBaileys || !m.text) return false
        if (/^[.!#\/]/.test(m.text.trim())) return false // مش بنرد على الأوامر

        const found = findUser(idsOf(m))
        if (!found || !found.user.enabled || !found.user.stickers.length) return false

        const now = Date.now()
        if (now - (lastReact.get(found.key) || 0) < COOLDOWN_MS) return false
        lastReact.set(found.key, now)

        const pick = found.user.stickers[Math.floor(Math.random() * found.user.stickers.length)]
        await conn.sendMessage(m.chat, { sticker: Buffer.from(pick.b64, 'base64') }, { quoted: m })
    } catch (e) {
        console.error('[تفاعل_ستيكر:before]', e?.message)
    }
    return false // نكمل باقي البلجنز عادي
}

handler.help = ['تفاعل_ستيكر اضف']
handler.tags = ['sticker']
handler.command = /^(تفاعل_ستيكر|تفاعل-ستيكر|stickerreact)$/i

export default handler