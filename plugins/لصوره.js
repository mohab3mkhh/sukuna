// plugins/ستيكر-تحويل.js
//   .لصوره   → ستيكر (عادي أو بصوت) → صورة عادية
//   .لفيديو  → ستيكر متحرك → فيديو | ستيكر بصوت → فيديو بصوت
//   .لصوت    → ستيكر بصوت → الصوت لوحده

import { writeFileSync, readFileSync, unlinkSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import sharp from 'sharp'
import { downloadContentFromMessage } from '@whiskeysockets/baileys'

const execFileAsync = promisify(execFile)
const FFMPEG = existsSync('/root/.nix-profile/bin/ffmpeg') ? '/root/.nix-profile/bin/ffmpeg' : 'ffmpeg'
const ff = (args) => execFileAsync(FFMPEG, ['-y', ...args], { maxBuffer: 16 * 1024 * 1024, timeout: 120000 })
const EVEN = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

/* ---------- ستيكر بصوت (audioStickerMessage) ---------- */
function rawQuoted(m) {
  return m.msg?.contextInfo?.quotedMessage || m.quoted?.fakeObj?.message || m.quoted?.message || null
}

function deepFind(obj, key, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return null
  if (obj[key]) return obj[key]
  for (const v of Object.values(obj)) {
    const r = deepFind(v, key, depth + 1)
    if (r) return r
  }
  return null
}

function getAudioSticker(m) {
  const raw = rawQuoted(m)
  if (!raw) return null
  const wrapper = deepFind(raw, 'audioStickerMessage')
  const sticker = wrapper ? deepFind(wrapper, 'stickerMessage') : deepFind(raw, 'stickerMessage')
  const audio = sticker?.audioMessage || (wrapper ? deepFind(wrapper, 'audioMessage') : null)
  if (!sticker || !audio) return null
  return { sticker, audio }
}

// لو الـ mediaKey جاي نص base64 نحوله Buffer
const fixMedia = (msg) => {
  const o = { ...msg }
  for (const k of ['mediaKey', 'fileSha256', 'fileEncSha256']) {
    if (typeof o[k] === 'string') o[k] = Buffer.from(o[k], 'base64')
  }
  return o
}

async function dl(msg, type) {
  const stream = await downloadContentFromMessage(fixMedia(msg), type)
  const chunks = []
  for await (const c of stream) chunks.push(c)
  return Buffer.concat(chunks)
}

/* ---------- فريمات الستيكر المتحرك ---------- */
async function extractFrames(buffer, ts, tmpFiles) {
  const metadata = await sharp(buffer, { animated: true }).metadata()
  const pages = metadata.pages || 1
  if (pages <= 1) return null

  const delays = Array.isArray(metadata.delay) ? metadata.delay.filter(Boolean) : []
  const avg = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : 100
  const fps = Math.max(1, Math.min(30, Math.round(1000 / avg)))

  for (let i = 0; i < pages; i++) {
    const framePath = join(tmpdir(), `frame_${ts}_${String(i).padStart(4, '0')}.png`)
    await sharp(buffer, { page: i }).png().toFile(framePath)
    tmpFiles.push(framePath)
  }
  return { fps, pattern: join(tmpdir(), `frame_${ts}_%04d.png`) }
}

let handler = async (m, { conn, command }) => {
  const quoted = m.quoted
  if (!quoted) return m.reply('⚠️ ريبلاي على ستيكر!')

  const cmd = String(command || '').toLowerCase()
  const audioSticker = getAudioSticker(m)

  const mime = quoted.mimetype || ''
  const isSticker = audioSticker || mime === 'image/webp' || quoted.mediaType === 'sticker' || quoted.mtype === 'stickerMessage'
  if (!isSticker) return m.reply('⚠️ ريبلاي على ستيكر فقط!')

  if (cmd === 'لصوت' && !audioSticker) return m.reply('⚠️ الستيكر ده ملوش صوت!')

  await m.react('⏳')

  const ts = Date.now()
  const tmpFiles = []
  const tmp = (name) => { const p = join(tmpdir(), `${name}_${ts}`); tmpFiles.push(p); return p }

  try {
    const buffer = audioSticker ? await dl(audioSticker.sticker, 'sticker') : await quoted.download()
    if (!buffer || buffer.length < 100) throw new Error('تعذر تحميل الستيكر')

    /* ===== لصوره ===== */
    if (cmd === 'لصوره') {
      const img = await sharp(buffer).png().toBuffer()
      await conn.sendMessage(m.chat, { image: img, caption: '🖼️ تم تحويل الستيكر لصورة!' }, { quoted: m })

    /* ===== لصوت ===== */
    } else if (cmd === 'لصوت') {
      const audioBuf = await dl(audioSticker.audio, 'audio')
      await conn.sendMessage(m.chat, { audio: audioBuf, mimetype: 'audio/ogg; codecs=opus', ptt: false }, { quoted: m })

    /* ===== لفيديو ===== */
    } else if (cmd === 'لفيديو') {
      const tmpOut = tmp('out.mp4')

      if (audioSticker) {
        // ستيكر بصوت → فيديو بصوت
        const audioBuf = await dl(audioSticker.audio, 'audio')
        const tmpAudio = tmp('audio.ogg')
        writeFileSync(tmpAudio, audioBuf)

        const anim = await extractFrames(buffer, ts, tmpFiles)
        if (anim) {
          // متحرك: نعمل فيديو صامت ونكرره على مدة الصوت
          const silent = tmp('silent.mp4')
          await ff(['-framerate', String(anim.fps), '-i', anim.pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', EVEN, silent])
          await ff([
            '-stream_loop', '-1', '-i', silent, '-i', tmpAudio,
            '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
            '-shortest', '-movflags', '+faststart', tmpOut
          ])
        } else {
          // ثابت: صورة ثابتة طول مدة الصوت
          const tmpImg = tmp('still.png')
          await sharp(buffer)
            .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 1 } })
            .flatten({ background: '#000000' })
            .png().toFile(tmpImg)
          await ff([
            '-loop', '1', '-framerate', '25', '-i', tmpImg, '-i', tmpAudio,
            '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-vf', EVEN,
            '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', tmpOut
          ])
        }

        await conn.sendMessage(m.chat, {
          video: readFileSync(tmpOut), mimetype: 'video/mp4',
          caption: '🎥 تم تحويل الستيكر لفيديو بصوت!'
        }, { quoted: m })

      } else {
        // ستيكر متحرك عادي → فيديو
        const anim = await extractFrames(buffer, ts, tmpFiles)
        if (!anim) return m.reply('⚠️ الستيكر ده مش متحرك!')

        await ff(['-framerate', String(anim.fps), '-i', anim.pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', EVEN, '-movflags', '+faststart', tmpOut])
        await conn.sendMessage(m.chat, {
          video: readFileSync(tmpOut), mimetype: 'video/mp4',
          caption: '🎥 تم تحويل الستيكر لفيديو!'
        }, { quoted: m })
      }
    }

    await m.react('✅')

  } catch (e) {
    console.error('[StickerConverter]', e.message)
    await m.react('❌')
    m.reply(`❌ خطأ: ${String(e.message).slice(0, 200)}`)
  } finally {
    for (const f of tmpFiles) { try { unlinkSync(f) } catch {} }
  }
}

handler.help = ['لصوره', 'لفيديو',]
handler.tags = ['tools']
handler.command = /^(لصوره|لفيديو)$/i

export default handler