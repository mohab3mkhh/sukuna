// plugins/رجع_اسماء.js
/**
 * 🔁 استرجاع أسماء البوتات الفرعية بعد ما .اسمك غيّرتها بالغلط
 *
 *  .اسماء_البوتات            ← يعرض كل بوت فرعي واسمه الحالي والاسم القديم اللي لقيته
 *  .رجع_اسماء                ← يرجّع كل بوت لاسمه القديم (لو اتلقى)
 *  .ضبط_اسم <رقم> <الاسم>    ← تحديد اسم بوت معيّن بإيدك (للي ماتلقاش اسمه)
 *  .ضبط_اسم كل <الاسم>       ← نفس الاسم لكل البوتات اللي ماتلقاش لها اسم قديم
 *
 * الاسم القديم بيتدوّر عليه في: بيانات الجلسة (creds.json / .bak) ثم قاعدة بيانات المستخدمين.
 * للمطور فقط • ⚜️ SUKUNA BOT • MOHAB ⚜️
 */
import fs from 'fs'
import path from 'path'

const SESSIONS = path.join(process.cwd(), 'Sessions', 'SubBot')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const numOf = (c) => String(c?.user?.jid || c?.user?.id || '').split('@')[0].split(':')[0]
const isOpen = (c) => c?.ws?.readyState === 1 || c?.ws?.isOpen === true || (c?.ws?.socket?.readyState === 1)

function subBots() {
  const main = numOf(global.conn)
  const seen = new Set()
  return (global.conns || []).filter((c) => {
    const n = numOf(c)
    if (!n || n === main || seen.has(n)) return false
    seen.add(n)
    return isOpen(c)
  })
}

function readName(file) {
  try { return String(JSON.parse(fs.readFileSync(file, 'utf8'))?.me?.name || '').trim() } catch { return '' }
}

// كل المصادر اللي ممكن يكون فيها الاسم القديم
function allCandidates(conn) {
  const n = numOf(conn)
  return [
    ['creds.bak', readName(path.join(SESSIONS, n, 'creds.json.bak'))],
    ['creds', readName(path.join(SESSIONS, n, 'creds.json'))],
    ['db', String(global.db?.data?.users?.[`${n}@s.whatsapp.net`]?.name || '').trim()],
  ].filter(([, v]) => v)
}

// أول اسم مختلف عن الحالي من مصادر مختلفة
function findOldName(conn) {
  const cur = String(conn.user?.name || '').trim()
  const hit = allCandidates(conn).find(([, v]) => v !== cur)
  return hit ? hit[1] : ''
}

async function setName(conn, name) {
  if (typeof conn.updateProfileName !== 'function') throw new Error('updateProfileName غير متاح')
  await conn.updateProfileName(name)
  // الاسم اللي بيظهر للناس بيطلع من creds.me.name عن طريق الـ presence، فلازم نحدّثه ونبعت presence
  try {
    const creds = conn.authState?.creds
    if (creds?.me) {
      creds.me.name = name
      conn.ev?.emit?.('creds.update', { me: creds.me })
    }
    if (conn.user) conn.user.name = name
    await conn.sendPresenceUpdate?.('available')
  } catch (e) { console.error('[setName] presence:', e?.message) }
}

const handler = async (m, { conn, text, usedPrefix, command, isROwner }) => {
  if (!isROwner) return m.reply('❌ الأمر ده للمطور فقط.')
  const subs = subBots()
  if (!subs.length) return m.reply('مفيش بوتات فرعية متصلة دلوقتي.')

  // ── عرض
  if (/^(اسماء_البوتات|botnames)$/i.test(command)) {
    const lines = subs.map((c, i) => {
      const old = findOldName(c)
      const src = allCandidates(c).map(([k, v]) => `${k}=${v}`).join(' | ') || 'لا شيء'
      return `${i + 1}. +${numOf(c)}\n   الحالي: ${c.user?.name || '—'}\n   القديم: ${old || 'مش لاقيه ❓'}\n   المصادر: ${src}`
    })
    return m.reply(`🤖 *البوتات الفرعية (${subs.length})*\n\n${lines.join('\n\n')}\n\n` +
      `• ${usedPrefix}رجع_اسماء ← يرجّع اللي اتلقى اسمه\n• ${usedPrefix}ضبط_اسم <رقم> <الاسم> ← يدوي`)
  }

  // ── ضبط يدوي
  if (/^(ضبط_اسم|setbotname)$/i.test(command)) {
    const t = (text || '').trim()
    const mm = t.match(/^(كل|all|\+?\d{6,15})\s+(.+)$/i)
    if (!mm) return m.reply(`❌ الاستخدام:\n${usedPrefix}${command} 201234567890 الاسم\n${usedPrefix}${command} كل الاسم`)
    const name = mm[2].trim().slice(0, 25)
    const targets = /^(كل|all)$/i.test(mm[1])
      ? subs.filter((c) => !findOldName(c))
      : subs.filter((c) => numOf(c) === mm[1].replace(/\D/g, ''))
    if (!targets.length) return m.reply('❌ مفيش بوت مطابق.')
    let ok = 0, fail = 0
    for (const c of targets) {
      try { await setName(c, name); ok++ } catch (e) { fail++; console.error('[ضبط_اسم]', numOf(c), e?.message) }
      await sleep(1500)
    }
    return m.reply(`✅ اتغيّر: ${ok}${fail ? ` | ❌ فشل: ${fail}` : ''}\nالاسم: ${name}`)
  }

  // ── استرجاع تلقائي
  await m.reply(`⏳ جاري استرجاع أسماء ${subs.length} بوت...`)
  let ok = 0, fail = 0
  const missing = [], done = []
  for (const c of subs) {
    const old = findOldName(c)
    if (!old) { missing.push(numOf(c)); continue }
    try { await setName(c, old); ok++; done.push(`+${numOf(c)}: ${c.user?.name || '—'} ← ${old}`) } catch (e) { fail++; console.error('[رجع_اسماء]', numOf(c), e?.message) }
    await sleep(1500)
  }
  let msg = `✅ اترجّع: ${ok}` + (done.length ? '\n' + done.join('\n') : '')
  if (fail) msg += `\n❌ فشل: ${fail}`
  if (missing.length) {
    msg += `\n❓ ماتلقاش اسمهم القديم (${missing.length}):\n${missing.map((x) => '+' + x).join('\n')}\n\n` +
      `حددهم بإيدك:\n${usedPrefix}ضبط_اسم <رقم> <الاسم>`
  }
  return m.reply(msg)
}

handler.help = ['اسماء_البوتات', 'رجع_اسماء', 'ضبط_اسم']
handler.tags = ['owner']
handler.command = /^(اسماء_البوتات|botnames|رجع_اسماء|restorenames|ضبط_اسم|setbotname)$/i
handler.rowner = true

export default handler