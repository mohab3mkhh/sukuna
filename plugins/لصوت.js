// plugins/لصوت.js
/**
 * 🎵 SUKUNA Audio Extractor - Simple CMD Edition
 * 
 * ميزات:
 * - استخدام FFmpeg مباشرة عبر CMD ✅
 * - بدون مكاتب إضافية ✅
 * - logs نظيفة ✅
 * - سريع وفعال ✅
 * 
 * ༒⫷ 𝙍𝘼𝙂𝙉𝘼 • 𝘾𝙍𝙄𝙈𝙎𝙊𝙉 ⫸༒: ⚜️ CRIMSON VOID ⚜️
 */

import { writeFileSync, readFileSync, unlinkSync, existsSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { exec } from 'child_process'
import { promisify } from 'util'

import { proto, downloadContentFromMessage } from '@whiskeysockets/baileys'

const execPromise = promisify(exec)

// ════════════════════════════════════════════════════════
// 🔊 دعم ستيكرات الصوت (audioStickerMessage = حقل 134)
// Baileys بتتجاهل الحقل ده، فبنقرأ الصوت اللي جوه الستيكر (حقل 26) وقت فك الرسالة
// ونحفظه في كاش بمفتاح بصمة الستيكر (fileSha256)، وأمر لصوت يرجع له من الكاش.
// أي خطأ هنا بيرجّع النتيجة الأصلية، فمفيش خطر على باقي الرسايل.
// ════════════════════════════════════════════════════════
const TAG_134 = Buffer.from([0xb2, 0x08])
if (!global.__audioStickerCache) global.__audioStickerCache = new Map()
const ASC = global.__audioStickerCache

function readVarint(buf, pos) {
  let result = 0, shift = 0
  while (pos < buf.length) {
    const b = buf[pos++]
    result += (b & 0x7f) * 2 ** shift
    if (!(b & 0x80)) return [result, pos]
    shift += 7
    if (shift > 49) break
  }
  throw new Error('varint')
}
function scanFields(buf) {
  const out = []
  let pos = 0
  while (pos < buf.length) {
    const start = pos
    let tag; [tag, pos] = readVarint(buf, pos)
    const num = Math.floor(tag / 8), wt = tag & 7
    let data = null
    if (wt === 0) { [, pos] = readVarint(buf, pos) }
    else if (wt === 1) pos += 8
    else if (wt === 5) pos += 4
    else if (wt === 2) { let len; [len, pos] = readVarint(buf, pos); data = buf.subarray(pos, pos + len); pos += len }
    else throw new Error('wiretype')
    if (pos > buf.length) throw new Error('overflow')
    out.push({ num, wt, start, end: pos, data })
  }
  return out
}
// من محتوى حقل 134 → { sticker: bytes ستيكر بدون الصوت, audio: bytes الصوت }
export function splitAudioSticker(raw134) {
  const future = scanFields(raw134).find(f => f.num === 1 && f.data)
  const inner = future && scanFields(future.data).find(f => f.num === 26 && f.data)
  if (!inner) return null
  let audio = null
  const parts = []
  for (const f of scanFields(inner.data)) {
    if (f.num === 26 && f.wt === 2) { audio = f.data; continue }
    parts.push(inner.data.subarray(f.start, f.end))
  }
  return { sticker: Buffer.concat(parts), audio }
}
export function shaKey(v) {
  if (!v) return null
  if (typeof v === 'string') {
    if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase()
    try { return Buffer.from(v, 'base64').toString('hex') } catch { return v }
  }
  try { return Buffer.from(v).toString('hex') } catch { return null }
}
function cachePut(key, audioMsg) {
  if (!key) return
  ASC.set(key, audioMsg)
  if (ASC.size > 300) ASC.delete(ASC.keys().next().value)
}

if (!proto.Message.__audioCapturePatched) {
  const _dec = proto.Message.decode
  proto.Message.decode = function (reader, length) {
    const msg = _dec.call(this, reader, length)
    try {
      let raw
      if (reader && reader.buf) {
        const end = length === undefined ? reader.len : reader.pos
        const start = length === undefined ? 0 : Math.max(0, end - length)
        raw = reader.buf.subarray(start, end)
      } else if (reader instanceof Uint8Array) raw = reader
      if (raw && Buffer.from(raw.buffer, raw.byteOffset, raw.length).includes(TAG_134)) {
        const f = scanFields(Buffer.from(raw)).find(x => x.num === 134 && x.data)
        const parts = f && splitAudioSticker(f.data)
        if (parts?.audio) {
          const audioMsg = proto.Message.AudioMessage.decode(parts.audio)
          const st = proto.Message.StickerMessage.decode(parts.sticker)
          cachePut(shaKey(st.fileSha256) || shaKey(st.fileEncSha256), audioMsg)
          Object.defineProperty(msg, '__audioMsg', { value: audioMsg, enumerable: false, configurable: true })
        }
      }
    } catch { /* نرجّع الأصلي */ }
    return msg
  }
  proto.Message.__audioCapturePatched = true
}

function findStickerAudio(q) {
  const direct = q?.msg?.__audioMsg || q?.__audioMsg
  if (direct) return direct
  const m = q?.msg || q || {}
  for (const k of [m.fileSha256, q?.fileSha256, m.fileEncSha256, q?.fileEncSha256]) {
    const a = ASC.get(shaKey(k)); if (a) return a
  }
  return null
}
async function downloadAudioMsg(audioMsg) {
  const stream = await downloadContentFromMessage(audioMsg, 'audio')
  const chunks = []
  for await (const c of stream) chunks.push(c)
  return Buffer.concat(chunks)
}

// ════════════════════════════════════════════════════════
// ⚙️ CONFIGURATION
// ════════════════════════════════════════════════════════

const CONFIG = {
  MAX_FILE_SIZE_MB: 500,
  AUDIO_BITRATE: '192k',
  AUDIO_SAMPLE_RATE: 44100,
  TEMP_DIR: tmpdir()
}

// ════════════════════════════════════════════════════════
// 🎵 EXTRACT AUDIO - SIMPLE CMD
// ════════════════════════════════════════════════════════

async function extractAudioSimple(inputPath, outputPath) {
  try {
    // أمر FFmpeg بسيط ونظيف
    const command = `ffmpeg -i "${inputPath}" -vn -acodec libmp3lame -b:a ${CONFIG.AUDIO_BITRATE} -ar ${CONFIG.AUDIO_SAMPLE_RATE} -loglevel error -y "${outputPath}"`
    
    // تنفيذ الأمر (بدون output ما عدا الأخطاء)
    await execPromise(command, {
      maxBuffer: 50 * 1024 * 1024,
      windowsHide: true // إخفاء نافذة CMD
    })
    
    if (!existsSync(outputPath)) {
      throw new Error('فشل إنشاء ملف الصوت')
    }
    
    return outputPath
    
  } catch (error) {
    throw new Error(`فشل الاستخراج: ${error.message}`)
  }
}

// ════════════════════════════════════════════════════════
// 📊 GET FILE INFO
// ════════════════════════════════════════════════════════

function getFileSizeMB(filePath) {
  const stats = statSync(filePath)
  return stats.size / (1024 * 1024)
}

async function getAudioDuration(filePath) {
  try {
    const command = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${filePath}"`
    const { stdout } = await execPromise(command, { windowsHide: true })
    return parseFloat(stdout.trim()) || 0
  } catch {
    return 0
  }
}

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

// ════════════════════════════════════════════════════════
// 🧹 CLEANUP
// ════════════════════════════════════════════════════════

function cleanup(...files) {
  for (const file of files) {
    try {
      if (file && existsSync(file)) {
        unlinkSync(file)
      }
    } catch {}
  }
}

// ════════════════════════════════════════════════════════
// 🎬 MAIN HANDLER
// ════════════════════════════════════════════════════════

let handler = async (m, { conn, usedPrefix, command }) => {
  
  // التحقق من الـ Reply
  if (!m.quoted) {
    return m.reply(`❌ *عمل رد على فيديو!*\n\n📝 *الطريقة:*\n1️⃣ اعمل رد على فيديو\n2️⃣ اكتب: ${usedPrefix}${command}\n\n🎵 *مثال:*\n[رد على فيديو] → ${usedPrefix}لصوت`)
  }
  
  // التحقق من نوع الرسالة (فيديو أو ستيكر صوت)
  const quotedMsg = m.quoted
  const qMime = String(quotedMsg.mimetype || quotedMsg.msg?.mimetype || '')
  const isSticker = quotedMsg.mtype === 'stickerMessage' || qMime.includes('webp')
  if (!isSticker && !qMime.startsWith('video/')) {
    return m.reply('❌ *الرد يجب يكون على فيديو أو ستيكر صوت!*\n\n🎥 اعمل رد على فيديو أو ستيكر صوتي وحاول تاني')
  }
  let stickerAudio = null
  if (isSticker) {
    stickerAudio = findStickerAudio(quotedMsg)
    if (!stickerAudio) {
      return m.reply('🔇 *الستيكر ده مفيهوش صوت* (أو اتبعت قبل ما البوت يشتغل).\n\n💡 ابعت الستيكر تاني وارد عليه بالأمر.')
    }
  }
  
  let tempVideo = null
  let tempAudio = null
  
  try {
    // رسالة الانتظار
    const wait = await m.reply(`🎵 *جاري استخراج الصوت${stickerAudio ? ' من الستيكر' : ''}...*\n\n⏳ انتظر قليلاً...`)
    
    // تجهيز المسارات
    const timestamp = Date.now()
    tempVideo = join(CONFIG.TEMP_DIR, `vid_${timestamp}.${stickerAudio ? 'ogg' : 'mp4'}`)
    tempAudio = join(CONFIG.TEMP_DIR, `aud_${timestamp}.mp3`)
    
    // تحميل الفيديو
    const videoBuffer = stickerAudio ? await downloadAudioMsg(stickerAudio) : await quotedMsg.download()
    if (!videoBuffer || !videoBuffer.length) {
      throw new Error('فشل تحميل الفيديو')
    }
    
    // حفظ الفيديو
    writeFileSync(tempVideo, videoBuffer)
    
    const videoSize = getFileSizeMB(tempVideo)
    
    // التحقق من الحجم
    if (videoSize > CONFIG.MAX_FILE_SIZE_MB) {
      throw new Error(`الفيديو كبير جداً (${videoSize.toFixed(1)}MB). الحد الأقصى ${CONFIG.MAX_FILE_SIZE_MB}MB`)
    }
    
    // استخراج الصوت (بدون logs)
    await extractAudioSimple(tempVideo, tempAudio)
    
    // معلومات الصوت
    const audioSize = getFileSizeMB(tempAudio)
    const duration = await getAudioDuration(tempAudio)
    const durationStr = formatDuration(duration)
    
    // قراءة الصوت
    const audioBuffer = readFileSync(tempAudio)
    
    // إرسال الصوت
    await conn.sendMessage(m.chat, {
      audio: audioBuffer,
      mimetype: 'audio/mpeg',
      fileName: `SUKUNA_Audio_${timestamp}.mp3`,
      ptt: false
    }, { quoted: m })
    
    // رسالة النجاح
    const success = `╭─━━━〔 🎵 Audio 〕━━━─╮
✅ *تم الاستخراج بنجاح*

📊 *المعلومات:*
• الحجم: ${audioSize.toFixed(2)} MB
• المدة: ${durationStr}
• الجودة: ${CONFIG.AUDIO_BITRATE}

⚡ *SUKUNA Extractor*
╰─━━━〔 ✨ 〕━━━─╯`
    
    await m.reply(success)
    
  } catch (error) {
    let errorMsg = '❌ *فشل استخراج الصوت*\n\n'
    
    if (error.message.includes('فشل تحميل')) {
      errorMsg += '📥 فشل تحميل الفيديو\n\n💡 حاول مرة أخرى'
    } else if (error.message.includes('كبير جداً')) {
      errorMsg += `📊 ${error.message}\n\n💡 جرب فيديو أصغر`
    } else if (error.message.includes('فشل الاستخراج')) {
      errorMsg += '🎵 الفيديو ليس فيه صوت\n\n💡 تأكد أن الفيديو فيه صوت'
    } else if (error.message.includes('ffmpeg') || error.message.includes('not found')) {
      errorMsg += '🔧 FFmpeg غير مثبت\n\n💡 ثبت FFmpeg أولاً:\n```npm install @ffmpeg-installer/ffmpeg```'
    } else {
      errorMsg += `📝 ${error.message}\n\n💡 حاول مرة أخرى`
    }
    
    await m.reply(errorMsg)
    
  } finally {
    // تنظيف الملفات
    cleanup(tempVideo, tempAudio)
  }
}

// ════════════════════════════════════════════════════════
// 📋 PLUGIN INFO
// ════════════════════════════════════════════════════════

handler.help = ['لصوت', 'toaudio', 'tomp3']
handler.tags = ['tools']
handler.command = /^(لصوت|toaudio|tomp3|audio|صوت)$/i
handler.limit = true

export default handler