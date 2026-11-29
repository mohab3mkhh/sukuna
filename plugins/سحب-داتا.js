// plugins/هوكولر.js
// 📞 .رقم <رقم>  → يسأل بوت تليجرام @whocallerv5Bot بحسابك ويرجّع النتيجة (للمطور بس)
// بيستخدم نفس متغيرات أمر ارسم: TG_API_ID / TG_API_HASH / TG_SESSION (و TG_SESSION_2 احتياطي)
// اختياري: WHOCALLER_COOLDOWN_SEC (الافتراضي 5)

import { TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions/index.js'

const BOT = 'whocallerv5Bot'
const FOOTER = '⛩️ SUKUNA BOT ⛩️'
const TIMEOUT = 30_000
const COOLDOWN_MS = (Number(process.env.WHOCALLER_COOLDOWN_SEC) || 5) * 1000

const OWNERS = ['201036547166', '201016855501', '201066036607']
const numOf = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')
const isOwner = m => {
    const extra = (global.owner || []).map(o => numOf(Array.isArray(o) ? o[0] : o))
    const n = numOf(m.sender)
    return !!m.fromMe || OWNERS.includes(n) || extra.includes(n)
}

const sessions = () => [process.env.TG_SESSION, process.env.TG_SESSION_2].filter(Boolean)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = (...a) => console.log('[هوكولر]', ...a)

// نفس مخزن اتصالات أمر ارسم (نفس الـ session ماينفعش يتفتح اتنين مرة واحدة)
async function getClient(i = 0) {
    if (!global._drawTgClients) global._drawTgClients = {}
    if (global._drawTgClients[i]?.connected) return global._drawTgClients[i]
    const apiId = parseInt(process.env.TG_API_ID)
    const apiHash = process.env.TG_API_HASH
    const session = sessions()[i]
    if (!apiId || !apiHash || !session) throw new Error('ENV_MISSING')
    const client = new TelegramClient(new StringSession(session), apiId, apiHash, { connectionRetries: 5 })
    await client.connect()
    log(`✅ متصل بحساب ${i + 1}`)
    global._drawTgClients[i] = client
    return client
}

// تجهيز الرقم: 010xxxxxxxx → 2010xxxxxxxx ، شيل + والمسافات
export function normalizeNumber(raw) {
    let d = String(raw || '').replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/\D/g, '')
    d = d.replace(/^00/, '')
    if (/^01[0125]\d{8}$/.test(d)) d = '2' + d       // رقم مصري محلي
    return d
}

const DONE_RE = /النتيجة|لم يتم العثور|الرقم\s*:|غير صالح|غير صحيح|خطأ|الحد|limit/i

async function lookup(client, number) {
    const recent = async () => Array.from(await client.getMessages(BOT, { limit: 10 }))
    const baseId = (await recent())[0]?.id || 0
    const startSec = Math.floor(Date.now() / 1000)
    const fresh = m => !m.out && (m.id > baseId || (m.editDate && m.editDate >= startSec - 2))

    const ask = async () => {
        await client.sendMessage(BOT, { message: number })
        const end = Date.now() + TIMEOUT
        while (Date.now() < end) {
            await sleep(1000)
            const hit = (await recent()).filter(fresh).find(m => m.message && DONE_RE.test(m.message))
            if (hit) return hit.message
        }
        return null
    }

    let text = await ask()
    if (!text) {
        // يمكن البوت مستني "بحث جديد" أو /start
        log('مفيش رد، بجرّب بحث جديد')
        await client.sendMessage(BOT, { message: '🔎 بحث جديد' })
        await sleep(2000)
        text = await ask()
    }
    if (!text) {
        const seen = (await recent()).filter(m => !m.out && m.id > baseId && m.message).map(m => m.message).join('\n---\n')
        throw Object.assign(new Error('NO_REPLY'), { extra: seen })
    }
    return text
}

let busy = false
const reply = (conn, m, text) => conn.sendMessage(m.chat, { text }, { quoted: m })
if (!global.whoLast) global.whoLast = new Map()

const handler = async (m, { conn, text, usedPrefix = '.', command }) => {
    if (!isOwner(m)) return reply(conn, m, '❌ الأمر ده للمطور بس')

    const raw = String(text || '').trim() || m.quoted?.text || ''
    const number = normalizeNumber(raw)
    if (number.length < 7 || number.length > 15)
        return reply(conn, m, `📞 اكتب الرقم بعد الأمر:\n*${usedPrefix}${command || 'رقم'} 2010xxxxxxxx*\n(أو 010xxxxxxxx)\n\n> ${FOOTER}`)

    const left = COOLDOWN_MS - (Date.now() - (global.whoLast.get(m.sender) || 0))
    if (left > 0) return reply(conn, m, `⏳ استنى ${Math.ceil(left / 1000)} ثانية`)
    if (busy) return reply(conn, m, '⏳ فيه بحث شغال دلوقتي، جرّب بعد ثواني')
    busy = true
    global.whoLast.set(m.sender, Date.now())

    try { await conn.sendMessage(m.chat, { react: { text: '🔎', key: m.key } }) } catch {}
    try {
        const n = sessions().length
        if (!n) throw new Error('ENV_MISSING')
        let result, lastErr
        for (let i = 0; i < n && !result; i++) {
            try { result = await lookup(await getClient(i), number) }
            catch (e) { lastErr = e; log(`الحساب ${i + 1} فشل:`, e?.message); if (e?.message === 'ENV_MISSING') break }
        }
        if (!result) throw lastErr || new Error('NO_REPLY')

        await reply(conn, m, `📞 *نتيجة البحث*\n\n${result.trim()}\n\n> ${FOOTER}`)
        try { await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key } }) } catch {}
    } catch (e) {
        console.error('[هوكولر] فشل:', e?.message || e, e?.extra || '')
        try { await conn.sendMessage(m.chat, { react: { text: '❌', key: m.key } }) } catch {}
        const msg = e?.message === 'ENV_MISSING' ? 'متغيرات TG_API_ID / TG_API_HASH / TG_SESSION ناقصة في Railway'
            : e?.message === 'NO_REPLY' ? `البوت ماردّش في الوقت المحدد.${e.extra ? '\nآخر رد منه:\n' + String(e.extra).slice(0, 300) : ''}`
            : String(e?.message || e).slice(0, 200)
        await reply(conn, m, `❌ *فشل البحث*\n\n⚠️ ${msg}`)
    } finally { busy = false }
}

handler.help = ['رقم <رقم>']
handler.tags = ['tools']
handler.command = /^(سحب-داتا|هوكولر|whocaller|كولر)$/i
export default handler