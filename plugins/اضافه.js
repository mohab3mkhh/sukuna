// plugins/اضف.js
// ✦ ROXY BOT - Hidden Sticker Auto Reply ✦

import fs from 'fs'
import path from 'path'

const DB_DIR = './data'
const DB_FILE = path.join(DB_DIR, 'sticker-reactions.json')

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true })
}

function loadDB() {
  try {
    return fs.existsSync(DB_FILE)
      ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
      : {}
  } catch {
    return {}
  }
}

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2))
}

function findSticker(obj, depth = 0, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || depth > 7) return null
  if (seen.has(obj)) return null
  seen.add(obj)

  if (obj.stickerMessage) return obj.stickerMessage

  if (
    obj.mtype === 'stickerMessage' &&
    obj.msg
  ) return obj.msg

  if (
    obj.mimetype === 'image/webp' &&
    obj.fileSha256 &&
    obj.mediaKey
  ) return obj

  for (const key of Object.keys(obj)) {
    if (['key', 'chat', 'sender'].includes(key)) continue

    const result = findSticker(obj[key], depth + 1, seen)
    if (result) return result
  }

  return null
}

function toBase64(value) {
  if (!value) return value
  if (Buffer.isBuffer(value)) return value.toString('base64')
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString('base64')
  }
  return value
}

function prepareSticker(sticker) {
  return {
    url: sticker.url,
    fileSha256: toBase64(sticker.fileSha256),
    fileEncSha256: toBase64(sticker.fileEncSha256),
    mediaKey: toBase64(sticker.mediaKey),
    mimetype: sticker.mimetype || 'image/webp',
    height: sticker.height || 512,
    width: sticker.width || 512,
    directPath: sticker.directPath,
    fileLength: sticker.fileLength,
    mediaKeyTimestamp: sticker.mediaKeyTimestamp,
    firstFrameLength: sticker.firstFrameLength,
    firstFrameSidecar: toBase64(sticker.firstFrameSidecar),
    isAnimated: sticker.isAnimated || false,
    contextInfo: {},
    stickerSentTs: Date.now(),
    isAvatar: false,
    isAiSticker: false,
    isLottie: false
  }
}

function getText(m) {
  return String(
    m.text ||
    m.body ||
    m.message?.conversation ||
    m.message?.extendedTextMessage?.text ||
    ''
  ).trim()
}

let handler = async (m, { conn, command }) => {
  const sender = m.sender
  if (!sender) return

  const db = loadDB()

  // إضافة الملصق
  if (command === 'اضف') {
    const quoted = m.quoted

    if (!quoted) {
      return m.reply('❌ اعمل رد على الملصق واكتب اضف.')
    }

    const sticker = findSticker(quoted)

    if (!sticker) {
      return m.reply('❌ الرسالة المحددة ليست ملصقاً.')
    }

    const prepared = prepareSticker(sticker)

    if (!prepared.url || !prepared.mediaKey) {
      return m.reply('❌ تعذر استخراج بيانات الملصق.')
    }

    db[sender] = {
      sticker: prepared,
      updated: Date.now()
    }

    saveDB(db)

    return m.reply(
      '╭━━〔 ✦ 𝐑𝐎𝐗𝐘 ✦ 〕━━╮\n' +
      '┃\n' +
      '┃ ✅ تم حفظ الملصق بنجاح!\n' +
      '┃\n' +
      '┃ ✦ لن يتم إرسال الملصق الآن.\n' +
      '┃ ✦ روكسي ستتفاعل به مع رسائلك.\n' +
      '┃\n' +
      '╰━━━━━━━━━━━━━━━━╯'
    )
  }

  // حذف الملصق
  if (command === 'حذف') {
    if (!db[sender]) {
      return m.reply('❌ لا يوجد ملصق محفوظ لرقمك.')
    }

    delete db[sender]
    saveDB(db)

    return m.reply('✅ تم حذف الملصق وإيقاف التفاعل التلقائي.')
  }
}

// التفاعل التلقائي المخفي
handler.before = async function (m, { conn }) {
  try {
    if (!m.sender || m.fromMe || m.isBaileys) return
    if (m.key?.fromMe) return

    const body = getText(m)

    // تجاهل الأوامر
    if (/^[.!#/]/.test(body)) return
    if (/^(اضف|حذف)$/i.test(body)) return

    const db = loadDB()
    const user = db[m.sender]

    if (!user?.sticker) return

    await conn.relayMessage(
      m.chat,
      {
        messageContextInfo: {
          messageAssociation: {
            associationType: 11,
            parentMessageKey: m.key
          }
        },
        stickerMessage: user.sticker
      },
      {}
    )

    return true
  } catch (error) {
    console.error('ROXY HIDDEN STICKER ERROR:', error)
  }
}

handler.command = /^(اضف|حذف)$/i
handler.help = ['اضف', 'حذف']
handler.tags = ['fun']
handler.group = false
handler.limit = false

export default handler