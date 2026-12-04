// plugins/رجع_من_اللوج.js — للمطور فقط
/**
 * يدوّر في لوج البوت (اللي بيسجّله لوج.js في الذاكرة) على أسماء البوتات الفرعية القديمة
 * من سطور زي:  📤 +20 112 291 1834 ~⚡⬛SpY⬛⚡
 *
 *  .اسماء_من_اللوج          ← عرض: لكل بوت فرعي كل الأسماء اللي ظهرت في اللوج ووقت أول ظهور
 *  .رجع_من_اللوج تأكيد      ← يرجّع كل بوت لأقدم اسم ظهر له في اللوج (الأصلي غالبًا)
 *  .رجع_من_اللوج <رقم> <رقم الاسم من القايمة>   ← يرجّع بوت معيّن لاسم محدد من القايمة
 *
 * لازم لوج.js يكون محمّل ومتسجّل قبل ما الاسم يتغير، واللوج بيتمسح مع كل Restart.
 * ⚜️ SUKUNA BOT • MOHAB ⚜️
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const numOf = (c) => String(c?.user?.jid || c?.user?.id || '').split('@')[0].split(':')[0]
const isOpen = (c) => c?.ws?.readyState === 1 || c?.ws?.isOpen === true || c?.ws?.socket?.readyState === 1
const cut = (s, n = 25) => Array.from(s).slice(0, n).join('')
const fmtTime = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour12: false })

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

function subBots() {
  const main = numOf(global.conn), seen = new Set()
  return (global.conns || []).filter((c) => {
    const n = numOf(c)
    if (!n || n === main || seen.has(n)) return false
    seen.add(n)
    return isOpen(c)
  })
}

// number → [{ name, first, count }] مرتبة من الأقدم للأحدث
function scanLog() {
  const buf = global.__logCap?.buf || []
  const map = new Map()
  const re = /\+(\d[\d ]{8,18}\d)\s*~\s*(.+?)\s*$/
  for (const { t, line } of buf) {
    const mm = line.match(re)
    if (!mm) continue
    const num = mm[1].replace(/\D/g, '')
    const name = mm[2].replace(/^[|│\s]+|[|│\s]+$/g, '')
    if (!name) continue
    const list = map.get(num) || []
    const hit = list.find((x) => x.name === name)
    if (hit) hit.count++
    else list.push({ name, first: t, count: 1 })
    map.set(num, list)
  }
  return { map, size: buf.length }
}

const handler = async (m, { conn, text, usedPrefix, command, isROwner }) => {
  if (!isROwner) return m.reply('❌ الأمر ده للمطور فقط.')
  const subs = subBots()
  if (!subs.length) return m.reply('مفيش بوتات فرعية متصلة دلوقتي.')
  const { map, size } = scanLog()
  if (!size) return m.reply('⚠️ مفيش لوج متسجّل. تأكد إن لوج.js موجود في plugins (وإن البوت ماعملش Restart بعد الغلطة).')

  const t = (text || '').trim()

  // ── عرض
  if (/^(اسماء_من_اللوج)$/i.test(command)) {
    const out = subs.map((c) => {
      const n = numOf(c), list = map.get(n) || []
      const names = list.length
        ? list.map((x, i) => `   ${i + 1}) ${x.name}  (${fmtTime(x.first)} ×${x.count})`).join('\n')
        : '   ❓ مش ظاهر في اللوج'
      return `+${n} | الحالي: ${c.user?.name || '—'}\n${names}`
    })
    return m.reply(`📜 *أسماء البوتات في اللوج* (${size} سطر)\n\n${out.join('\n\n')}\n\n` +
      `الأقدم (رقم 1) غالبًا هو الأصلي.\n• ${usedPrefix}رجع_من_اللوج تأكيد ← يرجّع الكل للأقدم\n• ${usedPrefix}رجع_من_اللوج <رقم> <رقم الاسم> ← بوت واحد`)
  }

  // ── رجوع لبوت واحد باسم محدد
  const one = t.match(/^\+?(\d{8,15})\s+(\d{1,2})$/)
  if (one) {
    const c = subs.find((x) => numOf(x) === one[1])
    const pick = (map.get(one[1]) || [])[parseInt(one[2]) - 1]
    if (!c || !pick) return m.reply('❌ رقم البوت أو رقم الاسم غلط. شوف القايمة بـ ' + usedPrefix + 'اسماء_من_اللوج')
    await setName(c, cut(pick.name))
    return m.reply(`✅ +${one[1]} ← ${pick.name}`)
  }

  if (!/^(تأكيد|تاكيد|confirm)$/i.test(t)) {
    return m.reply(`شوف الأول: ${usedPrefix}اسماء_من_اللوج\nوبعدين: ${usedPrefix + command} تأكيد`)
  }

  // ── رجوع الكل لأقدم اسم
  await m.reply(`⏳ جاري استرجاع ${subs.length} بوت من اللوج...`)
  const done = [], missing = [], same = []
  for (const c of subs) {
    const n = numOf(c), first = (map.get(n) || [])[0]
    if (!first) { missing.push('+' + n); continue }
    if (first.name === (c.user?.name || '').trim()) { same.push('+' + n); continue }
    try { await setName(c, cut(first.name)); done.push(`+${n} ← ${first.name}`) } catch (e) { missing.push(`+${n} (فشل: ${e?.message})`) }
    await sleep(1500)
  }
  let msg = `✅ اترجّع: ${done.length}` + (done.length ? '\n' + done.join('\n') : '')
  if (same.length) msg += `\n➖ اسمه الأقدم هو الحالي (مفيش تغيير): ${same.join(' ')}`
  if (missing.length) msg += `\n❓ ماتلقاش/فشل:\n${missing.join('\n')}\n(حدد بإيدك: ${usedPrefix}ضبط_اسم <رقم> <الاسم>)`
  return m.reply(msg)
}

handler.help = ['اسماء_من_اللوج', 'رجع_من_اللوج']
handler.tags = ['owner']
handler.command = /^(اسماء_من_اللوج|رجع_من_اللوج)$/i
handler.rowner = true

export default handler