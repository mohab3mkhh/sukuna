/**
 * plugins/قص.js
 * رد على صوت/فيديو واكتب: .قص 10-30  أو  .قص 1:30-2:10
 * يقص المقطع من الثانية الأولى للتانية ويبعته بنفس النوع (صوت أو فيديو)
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const run = promisify(execFile)
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe'

// "1:30" أو "90" أو "1:02:10" => ثواني
function parseTime(s) {
  s = String(s).trim()
  if (!/^\d+(:\d{1,2}){0,2}$/.test(s)) return null
  const parts = s.split(':').map(Number)
  if (parts.some(Number.isNaN)) return null
  return parts.reduce((acc, v) => acc * 60 + v, 0)
}

function fmt(s) {
  s = Math.max(0, Math.round(s))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

async function probeDuration(file) {
  try {
    const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
    const d = parseFloat(stdout)
    return Number.isFinite(d) ? d : null
  } catch {
    return null
  }
}

// بيتأكد من نوع الملف الحقيقي بعد التحميل (عنده سترِيم فيديو حقيقي ولا لأ)
// بنستبعد "attached_pic" لأنها صورة غلاف الأغنية (cover art) مش فيديو فعلي
async function probeHasVideo(file) {
  try {
    const { stdout } = await run(FFPROBE, [
      '-v', 'error', '-select_streams', 'v',
      '-show_entries', 'stream=codec_type:stream_disposition=attached_pic',
      '-of', 'csv=p=0', file
    ])
    return stdout
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .some(line => !line.endsWith(',1') && !line.endsWith(',1\r'))
  } catch {
    return false
  }
}

const handler = async (m, { conn, text, usedPrefix = '.', command = 'قص' }) => {
  const react = (e) => conn.sendMessage(m.chat, { react: { text: e, key: m.key } }).catch(() => {})
  const q = m.quoted

  const raw = (text || '').trim()
  const match = raw.match(/^(\d+(?::\d{1,2}){0,2})\s*-\s*(\d+(?::\d{1,2}){0,2})$/)

  if (!q || !match) {
    return m.reply(
      `رد على صوت أو فيديو واكتب المدة اللي عايز تقصها:\n` +
      `${usedPrefix}${command} 10-30\n` +
      `${usedPrefix}${command} 1:30-2:10\n\n` +
      `(لازم ترد على الميديا وتكتب البداية-النهاية بالثواني أو دقيقة:ثانية)`
    )
  }

  const start = parseTime(match[1])
  const end = parseTime(match[2])
  if (start === null || end === null || end <= start) {
    await react('❌')
    return m.reply('❌ المدة غلط، لازم النهاية تكون بعد البداية. مثال: .قص 10-30')
  }

  const qmsg = q.msg || q.message?.audioMessage || q.message?.videoMessage || q.fakeObj?.message?.audioMessage || q.fakeObj?.message?.videoMessage
  let isAudio = /audio/i.test(q.mtype || q.type || '') || !!(q.message?.audioMessage)
  let isVideo = /video/i.test(q.mtype || q.type || '') || !!(q.message?.videoMessage)

  if (!isAudio && !isVideo) {
    await react('❌')
    return m.reply('❌ رد على ملف صوت أو فيديو عشان أقدر أقصه.')
  }

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cut-'))
  try {
    await react('⏳')

    let inputBuf
    if (typeof q.download === 'function') {
      inputBuf = await q.download()
    } else {
      const baileys = await import('@whiskeysockets/baileys')
      const stream = await baileys.downloadContentFromMessage(qmsg, isVideo ? 'video' : 'audio')
      const chunks = []
      for await (const c of stream) chunks.push(c)
      inputBuf = Buffer.concat(chunks)
    }

    // بناخد الامتداد بحرص: أي حاجة غير mp4/mkv/webm بنحطها .bin الأول لحد ما نتأكد من محتواها فعلاً
    const probeExt = isVideo ? 'mp4' : 'bin'
    let inFile = path.join(tmp, 'in.' + probeExt)
    await fs.writeFile(inFile, inputBuf)

    // تأكيد نهائي: لو الملف فيه سترِيم فيديو فعلياً، نعامله كفيديو حتى لو الرسالة كانت متصنفة صوت (والعكس)
    const hasVideo = await probeHasVideo(inFile)
    if (hasVideo && !isVideo) {
      isVideo = true; isAudio = false
      const newFile = path.join(tmp, 'in.mp4')
      await fs.rename(inFile, newFile)
      inFile = newFile
    } else if (!hasVideo && isVideo) {
      isVideo = false; isAudio = true
    }
    if (!isVideo && probeExt === 'bin') {
      const newFile = path.join(tmp, 'in.m4a')
      await fs.rename(inFile, newFile)
      inFile = newFile
    }

    const duration = await probeDuration(inFile)
    const realEnd = duration ? Math.min(end, duration) : end
    const realStart = duration ? Math.min(start, duration) : start
    if (duration && realStart >= duration) {
      await react('❌')
      return m.reply(`❌ الملف طوله ${fmt(duration)} بس، البداية اللي اخترتها أكتر من كده.`)
    }

    const outFile = path.join(tmp, isVideo ? 'out.mp4' : 'out.m4a')
    const args = isVideo
      ? ['-y', '-v', 'error', '-ss', String(realStart), '-to', String(realEnd), '-i', inFile,
         '-map', '0:v:0', '-map', '0:a:0?',
         '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', outFile]
      : ['-y', '-v', 'error', '-ss', String(realStart), '-to', String(realEnd), '-i', inFile,
         '-vn', '-c:a', 'aac', '-b:a', '128k', outFile]

    await run(FFMPEG, args, { timeout: 120000 })

    const outBuf = await fs.readFile(outFile)
    if (outBuf.length < 500) throw new Error('المقطع طلع فاضي، جرّب مدة تانية')

    if (isVideo) {
      await conn.sendMessage(m.chat, {
        video: outBuf,
        mimetype: 'video/mp4',
        caption: `✂️ من ${fmt(realStart)} إلى ${fmt(realEnd)}\n\n> ⛩️ SUKUNA BOT ⛩️`
      }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, {
        audio: outBuf,
        mimetype: 'audio/mp4',
        fileName: `cut_${Math.round(realStart)}-${Math.round(realEnd)}.m4a`
      }, { quoted: m })
      await conn.sendMessage(m.chat, { text: `✂️ من ${fmt(realStart)} إلى ${fmt(realEnd)}` }, { quoted: m })
    }

    await react('✅')
  } catch (e) {
    console.error('[قص]', e?.message || e)
    await react('❌')
    await m.reply(`❌ ${e?.message || 'حصل خطأ أثناء القص'}`)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
  }
}

handler.help = ['قص <بداية-نهاية>']
handler.tags = ['tools']
handler.command = /^(قص|cut|trim)$/i

export default handler