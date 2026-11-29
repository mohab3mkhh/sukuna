// plugins/fakehack.js
// 😈 .تهكير @منشن  — مقلب تهكير وهمي (مجرد أنيميشن، مفيش أي اختراق حقيقي)
// SUKUNA BOT / MOHAB

const decorateTitle = title => `『 ${title} 』`
const FOOTER = `\n\n╭───────────────╮\n│ ⛩️ SUKUNA BOT ⛩️\n│ 👑 MOHAB\n╰───────────────╯`
const withCredit = text => `${text}${FOOTER}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rnd = n => Math.floor(Math.random() * n)
const randomCode = () => (rnd(0xFFFFFFFF) + 0x10000000).toString(16).toUpperCase()

const handler = async (m, { conn, usedPrefix = '.', command = 'تهكير' }) => {
    // الهدف: منشن أو رد على رسالة
    const target = (m.mentionedJid && m.mentionedJid[0]) || m.quoted?.sender || m.msg?.contextInfo?.participant
    if (!target) return conn.sendMessage(m.chat, { text: `منشن للضحية يا هكر! 😂\nمثال: ${usedPrefix}${command} @فلان` }, { quoted: m })

    const username = String(target).split('@')[0].split(':')[0]
    const view = status => withCredit(`${decorateTitle('System Access 🛡️')}\n\nهدف الاختراق: @${username}\n\n[Status]: ${status}`)

    const stages = [
        `جاري الاتصال بـ IP: 192.168.${rnd(255)}.${rnd(255)}...`,
        `اختراق التشفير (AES-256): [${randomCode()}]...`,
        `تحميل قاعدة بيانات الواتساب: 24%...`,
        `تحميل قاعدة بيانات الواتساب: 58%...`,
        `تحميل قاعدة بيانات الواتساب: 99%...`,
        `جاري جلب صور البروفايل وكلمات السر...`,
        `تم اختراق الحساب بالكامل! 😈`,
    ]

    // الرسالة الأولى (ونحتفظ بالـ key عشان نعدّلها)
    const sent = await conn.sendMessage(m.chat, { text: view(stages[0]), mentions: [target] }, { quoted: m })
    const key = sent?.key
    if (!key) return

    const edit = text => conn.sendMessage(m.chat, { text, edit: key, mentions: [target] })
    try {
        for (const stage of stages.slice(1)) {
            await sleep(1500)
            await edit(view(stage))
        }
        await sleep(1500)
        await edit(withCredit(
            `${decorateTitle('⚠️ تم الاختراق بنجاح ⚠️')}\n\n` +
            `تم سحب كافة البيانات بنجاح من جهاز @${username}!\n\n` +
            `يُرجى عدم تسجيل الخروج أو إطفاء الهاتف...\n\n` +
            `😂 مقلب يا وحش! ده مجرد هزار ومفيش حاجة اتسحبت.`
        ))
    } catch (e) {
        console.error('[تهكير]', e?.message || e)
    }
}

handler.help = ['تهكير @منشن']
handler.tags = ['fun']
handler.command = /^(تهكير|هكر|hack)$/i

export default handler