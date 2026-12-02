// plugins/join-group.js
// .خش <رابط_الجروب|كود_الدعوة> — للمطور فقط
// .الكل-خش <رابط_الجروب|كود_الدعوة> — يضم كل المنصبين/البوتات الفرعية للبوت (للمطور فقط)

import fs from 'fs'
import path from 'path'

const INVITE_RE = /(?:https?:\/\/)?(?:chat\.whatsapp\.com\/|whatsapp(?:\.com)?\/invite\/)?([0-9A-Za-z_-]{15,})/i
const WELCOME_IMAGE_PATH = path.join(process.cwd(), 'media', 'welcome.jpg')
const DATA_DIR = path.join(process.cwd(), 'data')
const LOG_FILE = path.join(DATA_DIR, 'join-attempts.json')
const MAX_RETRIES = 3          // لأخطاء الشبكة المؤقتة فقط، وبصمت
const BASE_DELAY_MS = 2000

const OWNERS = ['201036547166', '201016855501', '201066036607']
const numOf = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')

function isOwner(m, conn) {
  const extra = (global.owner || []).map(o => numOf(Array.isArray(o) ? o[0] : o))
  const botNum = numOf(conn?.user?.id || conn?.user?.jid || '')
  const senderNum = numOf(m.sender || m.key?.participant || m.chat || '')
  return Boolean(
    m.fromMe ||
    OWNERS.includes(senderNum) ||
    extra.includes(senderNum) ||
    (botNum && senderNum === botNum)
  )
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

function log(entry) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    let arr = []
    try { arr = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8') || '[]') } catch {}
    arr.push(entry)
    if (arr.length > 200) arr = arr.slice(-200)
    fs.writeFileSync(LOG_FILE, JSON.stringify(arr, null, 2))
  } catch {}
}

function toGjid(x) {
  if (!x || typeof x !== 'string') return null
  if (x.endsWith('@g.us')) return x
  if (/^\d{10,}(-\d+)?$/.test(x)) return `${x}@g.us`
  return null
}

function extractJid(res) {
  if (!res) return null
  if (typeof res === 'string') return toGjid(res)
  for (const k of ['gid', 'id', 'jid', 'groupJid', 'groupId']) {
    const j = toGjid(res?.[k]); if (j) return j
  }
  try { const f = JSON.stringify(res).match(/(\d{10,}(?:-\d+)?@g\.us)/); if (f) return f[1] } catch {}
  return null
}

// تصنيف الخطأ عشان نعرف نعيد ولا لأ
function classify(e) {
  const s = `${e?.message || ''} ${e?.data || ''} ${e?.output?.statusCode || ''}`.toLowerCase()
  if (/already|conflict|409/.test(s)) return 'already'
  if (/gone|expired|not-found|404|410|revoked|invalid/.test(s)) return 'invalid'
  if (/forbidden|not-authorized|401|403|removed|banned/.test(s)) return 'forbidden'
  if (/approval|request-sent|pending|membership/.test(s)) return 'pending'
  return 'retry'
}

// أول دالة موجودة تنجح — لو اتنفذت من غير خطأ يبقى انضمّ
async function accept(conn, code) {
  let lastErr = null
  for (const m of ['groupAcceptInvite', 'acceptGroupInvite', 'acceptInvite']) {
    if (typeof conn[m] !== 'function') continue
    try {
      const res = await conn[m](code)
      return { res, method: m }
    } catch (e) { lastErr = e; if (classify(e) !== 'retry') throw e }
  }
  throw lastErr || new Error('no-accept-method')
}

async function sendWelcome(sock, jid) {
  if (!jid) return
  const welcome = 'تم اضافه العظمه فجروبك'
  try {
    if (fs.existsSync(WELCOME_IMAGE_PATH))
      await sock.sendMessage(jid, { image: fs.readFileSync(WELCOME_IMAGE_PATH), caption: welcome })
    else await sock.sendMessage(jid, { text: welcome })
  } catch (e) { console.error('[خش] فشل إرسال الترحيب:', e.message) }
}

async function joinSingleClient(sock, code, requester) {
  const base = { time: new Date().toISOString(), requester }
  let lastErr = null

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const { res, method } = await accept(sock, code)
      const jid = extractJid(res)
      log({ ...base, code, attempt, result: 'joined', method, jid })
      await sendWelcome(sock, jid)
      return { kind: 'joined', label: 'تم الدخول للجروب' }
    } catch (e) {
      lastErr = e
      const kind = classify(e)
      log({ ...base, code, attempt, result: kind, error: e?.message || String(e) })

      if (kind === 'already') return { kind, label: 'موجود بالفعل في الجروب' }
      if (kind === 'invalid') return { kind, label: 'الرابط منتهي أو غير صحيح' }
      if (kind === 'forbidden') return { kind, label: 'ممنوع من دخول الجروب' }
      if (kind === 'pending') return { kind, label: 'تم إرسال طلب انضمام (بانتظار الموافقة)' }

      if (attempt < MAX_RETRIES) await sleep(BASE_DELAY_MS * attempt)
    }
  }

  return {
    kind: 'failed',
    label: `فشل بعد ${MAX_RETRIES} محاولات (${lastErr?.message || lastErr})`
  }
}

function collectDeployedClients(conn) {
  const pool = []
  const seen = new Set()

  const addSock = (sock, fallbackName) => {
    if (!sock || typeof sock !== 'object') return
    const hasAccept = ['groupAcceptInvite', 'acceptGroupInvite', 'acceptInvite'].some(fn => typeof sock[fn] === 'function')
    if (!hasAccept) return
    const id = numOf(sock?.user?.id || sock?.user?.jid || '') || fallbackName
    if (seen.has(id) && seen.size > 0) return
    seen.add(id)
    pool.push({ name: sock?.user?.id ? `${numOf(sock.user.id)}` : fallbackName, sock })
  }

  const rawLists = [
    ...(Array.isArray(global.conns) ? global.conns : []),
    ...(Array.isArray(global.subBots) ? global.subBots : []),
    ...(global.jadibotSockets instanceof Map ? Array.from(global.jadibotSockets.values()) : []),
    ...(global.bots instanceof Map ? Array.from(global.bots.values()) : [])
  ]

  rawLists.forEach((s, idx) => addSock(s, `منصّب #${idx + 1}`))
  if (!pool.length) addSock(conn, 'البوت الرئيسي')

  return pool
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const reply = t => conn.sendMessage(m.chat, { text: t }, { quoted: m }).catch(() => {})
  const cmdClean = String(command || '').trim()

  if (!isOwner(m, conn)) {
    return reply('❌ هذا الأمر مخصص للمطور فقط.')
  }

  const isAll = /^الكل-خش$/i.test(cmdClean)

  if (!text?.trim()) {
    return reply(
      isAll
        ? `✳️ أرسل رابط الدعوة أو كودها بعد الأمر.\nمثال: ${usedPrefix}الكل-خش https://chat.whatsapp.com/AbCdEfGhIjKlMnO`
        : `✳️ أرسل رابط الدعوة أو كودها بعد الأمر.\nمثال: ${usedPrefix}خش https://chat.whatsapp.com/AbCdEfGhIjKlMnO`
    )
  }

  const match = text.trim().match(INVITE_RE)
  if (!match) return reply('❌ مش قادر أستخرج كود الدعوة، تأكد من الرابط.')
  const code = match[1]

  if (isAll) {
    const clients = collectDeployedClients(conn)
    if (!clients.length) {
      return reply('❌ مفيش أي بوتات أو جلسات منصّبة متاحة للانضمام.')
    }

    await reply(`⏳ جاري ضم *${clients.length}* من المنصّبين للجروب...`)

    const report = []
    for (const item of clients) {
      const res = await joinSingleClient(item.sock, code, m.sender)
      const icon = res.kind === 'joined' ? '✅' : res.kind === 'already' || res.kind === 'pending' ? 'ℹ️' : '❌'
      report.push(`${icon} *${item.name}:* ${res.label}`)
    }

    return reply(
      `╭━━━〔 👥 *الـكـل يـخـش* 〕━━━⬣\n` +
      `┃ 📊 *العدد:* ${clients.length}\n` +
      `┃\n` +
      report.map(r => `┃ ${r}`).join('\n') + '\n' +
      `╰━━━━━━━━━━━━━━⬣\n\n` +
      `> ⛩️ SUKUNA BOT ⛩️`
    )
  }

  await reply('⏳ سوكونا بيدخل الجروب...')

  const outcome = await joinSingleClient(conn, code, m.sender)
  if (outcome.kind === 'joined') return reply('✅ تم الدخول للجروب.')
  if (outcome.kind === 'already') return reply('⚠️ البوت موجود بالفعل في الجروب ده.')
  if (outcome.kind === 'invalid') return reply('❌ الرابط منتهي أو غير صحيح، ابعت رابط جديد.')
  if (outcome.kind === 'forbidden') return reply('❌ البوت ممنوع من دخول الجروب ده (اتشال منه قبل كده أو الرابط مش متاح له).')
  if (outcome.kind === 'pending') return reply('📨 الجروب بيحتاج موافقة الأدمن، اتبعت طلب الانضمام.')

  return reply(`❌ ${outcome.label}.\nجرّب رابط جديد أو ضيف البوت يدويًا.`)
}

handler.help = ['خش <رابط_الجروب>', 'الكل-خش <رابط_الجروب>']
handler.tags = ['group', 'owner']
handler.command = /^(خش|الكل-خش)$/i

export default handler