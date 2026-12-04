/**
 * plugins/يوتيوب.js
 * يوتيوب بحث وتحميل
 * v2: إصلاح الفيديو قبل الإرسال (المدة 0 / التقديم / الحفظ) — الإصلاح جوه الملف نفسه (مفيش ملفات تانية)
 */

import axios from 'axios'
import fetch from 'node-fetch'
import fs from 'fs'
import path from 'path'
import os from 'os'
import http from 'http'
import https from 'https'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { generateWAMessageContent } from '@whiskeysockets/baileys'

// ✅ استخدام ملف الأزرار
import { sendButtons, btn, getButtonId } from '../lib/buttons.js'

const TMP = os.tmpdir()
const execFileP = promisify(execFile)

/* ---------- إصلاح الفيديو (المدة 0 / التقديم / الحفظ) ----------
   ملفات cnv.cx بتيجي MP4 "مقطّعة" والهيدر فيها مدة صفر. بنعمل remux بـ ffmpeg
   من غير إعادة ترميز (سريع وبنفس الجودة). لو ffmpeg مش موجود الفيديو بيتبعت زي ما هو. */
let _ffmpegBin
async function getFfmpegBin() {
    if (_ffmpegBin !== undefined) return _ffmpegBin
    const cands = [fs.existsSync('/root/.nix-profile/bin/ffmpeg') ? '/root/.nix-profile/bin/ffmpeg' : null]
    try { const mod = await import('@ffmpeg-installer/ffmpeg'); cands.push(mod.path || mod.default?.path) } catch {}
    cands.push('ffmpeg')
    for (const c of [...new Set(cands.filter(Boolean))]) {
        try { await execFileP(c, ['-version'], { timeout: 15000 }); return (_ffmpegBin = c) } catch {}
    }
    console.log('[fixVideo] ffmpeg مش موجود — الفيديو هيتبعت زي ما هو')
    return (_ffmpegBin = null)
}

async function fixVideoFile(inPath) {
    const bin = await getFfmpegBin()
    if (!bin) return { path: inPath, fixed: false }
    let remuxTimeout = 120000
    try { remuxTimeout = Math.max(120000, Math.ceil(fs.statSync(inPath).size / (15 * 1048576)) * 1000) } catch {}
    const out = inPath.replace(/\.mp4$/i, '') + '_fx.mp4'
    try {
        await execFileP(bin, ['-y', '-v', 'error', '-i', inPath, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', out], { timeout: remuxTimeout })
        if (fs.statSync(out).size < 1000) throw new Error('الناتج فاضي')
        return { path: out, fixed: true }
    } catch (e) {
        try { fs.unlinkSync(out) } catch {}
        console.log('[fixVideo] فشل:', String(e.message).slice(0, 150))
        return { path: inPath, fixed: false }
    }
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'

const HEADERS = {
    'User-Agent': UA,
    'Origin': 'https://iframe.y2meta-uk.com',
    'Referer': 'https://iframe.y2meta-uk.com/'
}

const VIDEO_QUALITIES = [
    { label: '360p', value: '360', emoji: '📱' },
    { label: '480p', value: '480', emoji: '📺' },
    { label: '720p HD', value: '720', emoji: '🎬' },
    { label: '1080p Full HD', value: '1080', emoji: '🎥' },
    { label: '1440p 2K', value: '1440', emoji: '💎' },
    { label: '2160p 4K', value: '2160', emoji: '🌟' }
]

const AUDIO_QUALITIES = [
    { label: 'MP3 128kbps', value: '128', emoji: '🎵' },
    { label: 'MP3 256kbps', value: '256', emoji: '🎧' },
    { label: 'MP3 320kbps', value: '320', emoji: '🎼' }
]

const MAX_VIDEOS = 10

if (!global.ytCache) global.ytCache = new Map()
if (!global.ytSearchCache) global.ytSearchCache = new Map()

function extractVideoId(url) {
    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
        /^([a-zA-Z0-9_-]{11})$/
    ]
    for (const p of patterns) {
        const m = url.match(p)
        if (m) return m[1]
    }
    return null
}

function genId() {
    return Math.random().toString(36).slice(2, 10)
}

async function searchYouTube(query, limit = 10) {
    const cacheKey = query.toLowerCase().trim()
    const cached = global.ytSearchCache.get(cacheKey)
    if (cached && Date.now() - cached.time < 30 * 60 * 1000) {
        return cached.results.slice(0, limit)
    }

    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
    const res = await fetch(url, {
        headers: {
            'User-Agent': UA,
            'Accept-Language': 'en-US,en;q=0.9',
            'Cookie': 'SOCS=CAI'
        },
        timeout: 20000
    })

    if (!res.ok) throw new Error('HTTP ' + res.status)
    const html = await res.text()

    const match = html.match(/var ytInitialData = ({.+?});<\/script>/)
    if (!match) throw new Error('ما لقيناش بيانات البحث')

    const data = JSON.parse(match[1])
    const contents = data.contents?.twoColumnSearchResultsRenderer?.primaryContents
        ?.sectionListRenderer?.contents || []

    const videos = []
    for (const section of contents) {
        const items = section.itemSectionRenderer?.contents || []
        for (const item of items) {
            const v = item.videoRenderer
            if (!v) continue
            const thumbs = v.thumbnail?.thumbnails || []
            videos.push({
                id: v.videoId,
                title: v.title?.runs?.[0]?.text || '',
                author: v.ownerText?.runs?.[0]?.text || '',
                duration: v.lengthText?.simpleText || '',
                views: v.viewCountText?.simpleText || '',
                published: v.publishedTimeText?.simpleText || '',
                thumbnail: thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`
            })
            if (videos.length >= limit) break
        }
        if (videos.length >= limit) break
    }

    global.ytSearchCache.set(cacheKey, { results: videos, time: Date.now() })
    if (global.ytSearchCache.size > 50) {
        const firstKey = global.ytSearchCache.keys().next().value
        global.ytSearchCache.delete(firstKey)
    }

    return videos
}

async function getVideoInfo(videoId) {
    const r = await axios.get(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, {
        headers: { 'User-Agent': UA },
        timeout: 20000
    })
    return {
        title: r.data?.title || 'YouTube Video',
        author: r.data?.author_name || 'Unknown',
        thumbnail: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
        thumbnailFallback: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    }
}

async function getDownloadKey(videoId) {
    const r = await axios.get(`https://cnv.cx/v2/sanity/key?id=${videoId}`, {
        headers: HEADERS,
        timeout: 20000
    })
    if (!r.data?.key) throw new Error('فشل جلب المفتاح')
    return r.data.key
}

async function convertVideoOnce(videoId, options) {
    const key = await getDownloadKey(videoId)
    await new Promise(r => setTimeout(r, 1500))

    const params = new URLSearchParams({
        link: `https://youtu.be/${videoId}`,
        format: options.format,
        videoQuality: options.videoQuality,
        filenameStyle: 'pretty',
        vCodec: 'h264'
    })

    if (options.format === 'mp3' && options.audioBitrate) {
        params.set('audioBitrate', options.audioBitrate)
    }

    const r = await axios.post('https://cnv.cx/v2/converter', params.toString(), {
        headers: {
            ...HEADERS,
            'Content-Type': 'application/x-www-form-urlencoded',
            'accept': '*/*',
            'key': key
        },
        timeout: 300000,
        validateStatus: () => true
    })

    if (r.status === 200 && r.data?.url) return r.data
    if (r.data?.errorMsg) throw new Error(r.data.errorMsg)
    throw new Error('فشل التحويل: ' + r.status)
}

// بيحاول 3 مرات (ساعات المحوّل بيفشل أو بيتأخر مع الفيديوهات الكبيرة)
async function convertVideo(videoId, options) {
    let lastErr
    for (let i = 0; i < 3; i++) {
        try { return await convertVideoOnce(videoId, options) } catch (e) {
            lastErr = e
            console.log(`[convert] محاولة ${i + 1} فشلت: ${e.message}`)
            if (/private|unavailable|not available|copyright/i.test(e.message)) break
            await new Promise(r => setTimeout(r, 3000))
        }
    }
    throw lastErr
}

/* ---------- تحميل بالستريم على الديسك + نسبة مئوية + استئناف ----------
   مفيش buffer في الذاكرة (الفيديوهات الكبيرة كانت بتفشل/بتقعد كتير). لو الاتصال وقع أو وقف
   بيكمّل من نفس المكان (Range) بدل ما يبدأ من الأول. */
const MAX_BYTES = 1.8 * 1024 * 1024 * 1024   // أقصى حجم مسموح (1.8GB)
const STALL_MS = 45000                       // لو مفيش بيانات 45 ثانية → نعيد الاتصال
const DOC_THRESHOLD = 100 * 1024 * 1024      // أكبر من كده يتبعت كملف (document)

function openStream(url, startAt, redirects = 0) {
    return new Promise((resolve, reject) => {
        const lib = url.startsWith('https') ? https : http
        const headers = { 'User-Agent': UA, 'Referer': 'https://cnv.cx/', 'Origin': 'https://cnv.cx' }
        if (startAt > 0) headers.Range = `bytes=${startAt}-`
        const req = lib.get(url, { headers }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                res.resume()
                if (redirects >= 5) return reject(new Error('redirects كتير'))
                return resolve(openStream(new URL(res.headers.location, url).toString(), startAt, redirects + 1))
            }
            if (res.statusCode !== 200 && res.statusCode !== 206) {
                res.resume()
                return reject(new Error('HTTP ' + res.statusCode))
            }
            resolve({ res, req })
        })
        req.on('error', reject)
        req.setTimeout(30000, () => req.destroy(new Error('timeout في الاتصال')))
    })
}

async function downloadToFile(url, outFile, onProgress, retries = 6) {
    let done = 0, total = 0, lastErr
    fs.writeFileSync(outFile, '')
    const t0 = Date.now()
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const { res, req } = await openStream(url, done)
            if (res.statusCode === 200 && done > 0) { done = 0; fs.writeFileSync(outFile, '') }   // السيرفر مش بيدعم Range
            const len = parseInt(res.headers['content-length'] || '0', 10)
            const cr = /\/(\d+)$/.exec(res.headers['content-range'] || '')
            if (cr) total = parseInt(cr[1], 10)
            else if (len) total = done + len
            if (total > MAX_BYTES) { req.destroy(); throw Object.assign(new Error(`الملف كبير جداً (${formatSize(total)}) — الحد ${formatSize(MAX_BYTES)}`), { fatal: true }) }

            await new Promise((resolve, reject) => {
                const ws = fs.createWriteStream(outFile, { flags: 'a' })
                let stall = setTimeout(() => req.destroy(new Error('التحميل وقف')), STALL_MS)
                res.on('data', (chunk) => {
                    done += chunk.length
                    clearTimeout(stall)
                    stall = setTimeout(() => req.destroy(new Error('التحميل وقف')), STALL_MS)
                    try { onProgress?.({ done, total, speed: done / Math.max(1, (Date.now() - t0) / 1000) }) } catch {}
                })
                res.on('error', (e) => { clearTimeout(stall); ws.destroy(); reject(e) })
                res.on('aborted', () => { clearTimeout(stall); ws.destroy(); reject(new Error('الاتصال اتقطع')) })
                res.pipe(ws)
                ws.on('finish', () => { clearTimeout(stall); resolve() })
                ws.on('error', (e) => { clearTimeout(stall); reject(e) })
            })
            if (total && done < total) throw new Error('الاتصال اتقطع')
            if (done < 10000) throw new Error('الملف فاضي')
            return done
        } catch (e) {
            if (e.fatal) throw e
            lastErr = e
            console.log(`[DL] محاولة ${attempt + 1} فشلت عند ${formatSize(done)}: ${e.message}`)
            // لو الملف اتحمّل بالكامل رغم الخطأ
            try { done = fs.statSync(outFile).size } catch {}
            if (total && done >= total) return done
            await new Promise(r => setTimeout(r, 2000))
        }
    }
    throw new Error('فشل التحميل بعد عدة محاولات: ' + (lastErr?.message || ''))
}

// شريط تقدم نصي
function progressBar(pct, width = 12) {
    const f = Math.max(0, Math.min(width, Math.round((pct / 100) * width)))
    return '▰'.repeat(f) + '▱'.repeat(width - f)
}
function fmtEta(sec) {
    if (!isFinite(sec) || sec < 0) return '—'
    sec = Math.round(sec)
    return sec >= 60 ? `${Math.floor(sec / 60)}د ${sec % 60}ث` : `${sec}ث`
}

// بيعدّل رسالة الحالة (مع throttle عشان واتساب مايحظرش التعديلات السريعة)
function makeEditor(conn, chat, key) {
    let last = 0, lastText = '', busy = false
    return async function edit(text, force = false) {
        const now = Date.now()
        if (!force && (busy || now - last < 3000)) return
        if (text === lastText) return
        busy = true
        try {
            await conn.sendMessage(chat, { text, edit: key })
            last = Date.now(); lastText = text
        } catch (e) { /* تجاهل أخطاء التعديل */ } finally { busy = false }
    }
}

async function getThumbBuffer(url, fallback) {
    const urls = [url, fallback].filter(Boolean)
    for (const u of urls) {
        try {
            const r = await axios.get(u, {
                headers: { 'User-Agent': UA },
                responseType: 'arraybuffer',
                timeout: 15000
            })
            if (r.data?.length > 1000) return Buffer.from(r.data)
        } catch {}
    }
    return null
}

function formatSize(bytes) {
    if (!bytes || bytes < 1024) return bytes + ' B'
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(2) + ' MB'
    return (bytes / 1073741824).toFixed(2) + ' GB'
}

function cleanViews(str) {
    return str.replace(/\s*views?/i, '').trim()
}

// ✅ إرسال نتيجة البحث باستخدام sendButtons
async function sendSearchResults(conn, m, query, videos) {
    const selected = videos.slice(0, MAX_VIDEOS)

    // بناء أزرار القائمة
    const rows = selected.map((v, i) => {
        const btnId = genId()
        global.ytCache.set(btnId, {
            videoId: v.id,
            type: 'quality_menu',
            title: v.title,
            author: v.author,
            createdAt: Date.now()
        })
        return {
            title: `${i + 1}. ${v.title.slice(0, 50)}`,
            description: `👤 ${v.author} | ⏱️ ${v.duration} | 👁️ ${cleanViews(v.views)}`,
            id: `ytdl_${btnId}`
        }
    })

    // صورة الغلاف لأول فيديو
    const thumb = await getThumbBuffer(selected[0]?.thumbnail, `https://i.ytimg.com/vi/${selected[0]?.id}/hqdefault.jpg`)

    await sendButtons(conn, m.chat, {
        title: '🎬 YouTube',
        subtitle: query,
        text: `🔍 *بحث يوتيوب:* ${query}\n📊 *النتائج:* ${selected.length}`,
        footer: '⛩️ SUKUNA BOT',
        image: thumb || 'https://i.ytimg.com/vi/' + (selected[0]?.id || 'dQw4w9WgXcQ') + '/hqdefault.jpg',
        buttons: [btn.list('🎬 اختر فيديو', [{
            title: 'النتائج',
            rows
        }])]
    }, m)
}

// ✅ عرض قائمة الجودات
async function showQualityMenu(conn, m, videoId, title, author) {
    // جودات الفيديو
    const videoRows = VIDEO_QUALITIES.map(q => {
        const btnId = genId()
        global.ytCache.set(btnId, {
            videoId,
            type: 'video',
            quality: q.value,
            title,
            createdAt: Date.now()
        })
        return {
            title: `${q.emoji} ${q.label}`,
            description: 'فيديو MP4',
            id: `ytdl_${btnId}`
        }
    })

    // جودات الصوت
    const audioRows = AUDIO_QUALITIES.map(q => {
        const btnId = genId()
        global.ytCache.set(btnId, {
            videoId,
            type: 'audio',
            quality: q.value,
            title,
            createdAt: Date.now()
        })
        return {
            title: `${q.emoji} ${q.label}`,
            description: 'صوت MP3',
            id: `ytdl_${btnId}`
        }
    })

    const thumb = await getThumbBuffer(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`)

    await sendButtons(conn, m.chat, {
        title: '🎬 اختر الجودة',
        subtitle: title.slice(0, 60),
        text: `🎬 *${title.slice(0, 80)}*\n\n👤 *القناة:* ${author}\n\n🎚️ *اختر الجودة:*`,
        footer: '⛩️ SUKUNA BOT',
        image: thumb || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        buttons: [
            btn.list('🎬 جودات الفيديو', [{
                title: 'MP4',
                rows: videoRows
            }]),
            btn.list('🎵 جودات الصوت', [{
                title: 'MP3',
                rows: audioRows
            }])
        ]
    }, m)
}

// ✅ معالج التحميل بعد اختيار الجودة (مع واجهة تقدم بالنسبة المئوية)
async function handleQualitySelect(m, conn, data) {
    const isVideo = data.type === 'video'
    const quality = isVideo
        ? VIDEO_QUALITIES.find(q => q.value === data.quality)
        : AUDIO_QUALITIES.find(q => q.value === data.quality)

    if (!quality) return m.reply('❌ جودة غير معروفة')

    const emoji = quality.emoji
    const label = quality.label
    const title = (data.title || '').slice(0, 60)
    const ext = isVideo ? 'mp4' : 'mp3'
    const outFile = path.join(TMP, `cnv_${Date.now()}_${genId()}.${ext}`)
    let fixedPath = null

    await conn.sendMessage(m.chat, { react: { text: '⏳', key: m.key } })
    const statusMsg = await m.reply(`⏳ *جاري تحضير ${emoji} ${label}...*`)
    const edit = makeEditor(conn, m.chat, statusMsg.key)
    const head = `🎬 *${title}*\n${emoji} ${label}\n\n`

    // مؤقت أثناء التحويل عشان الرسالة متبانش واقفة
    const tConv = Date.now()
    const ticker = setInterval(() => {
        edit(`${head}⚙️ *جاري تجهيز الملف على السيرفر...*\n⏱️ ${Math.round((Date.now() - tConv) / 1000)} ثانية\n(الفيديوهات الكبيرة بتاخد وقت أطول)`)
    }, 4000)

    try {
        const options = isVideo
            ? { format: 'mp4', videoQuality: quality.value }
            : { format: 'mp3', audioBitrate: quality.value, videoQuality: '720' }

        const result = await convertVideo(data.videoId, options)
        clearInterval(ticker)

        await edit(`${head}⬇️ *بدأ التحميل...*\n${progressBar(0)} 0%`, true)

        const size = await downloadToFile(result.url, outFile, ({ done, total, speed }) => {
            if (total) {
                const pct = Math.min(100, (done / total) * 100)
                const eta = (total - done) / Math.max(speed, 1)
                edit(`${head}⬇️ *جاري التحميل...*\n${progressBar(pct)} *${pct.toFixed(0)}%*\n📦 ${formatSize(done)} / ${formatSize(total)}\n🚀 ${formatSize(speed)}/ث • ⏳ ${fmtEta(eta)}`)
            } else {
                edit(`${head}⬇️ *جاري التحميل...*\n📦 ${formatSize(done)}\n🚀 ${formatSize(speed)}/ث`)
            }
        })
        const sizeStr = formatSize(size)

        let sendPath = outFile
        if (isVideo) {
            await edit(`${head}🔧 *جاري تجهيز الفيديو...*\n${progressBar(100)} 100%\n📦 ${sizeStr}`, true)
            const fx = await fixVideoFile(outFile)
            sendPath = fx.path
            if (fx.fixed) fixedPath = fx.path
        }

        await edit(`${head}📤 *جاري الرفع على واتساب...*\n📦 ${sizeStr}${size > DOC_THRESHOLD ? '\n(ملف كبير — هيتبعت كملف)' : ''}`, true)

        const caption = `🎬 *${data.title.slice(0, 80)}*\n\n${emoji} *الجودة:* ${label}\n📦 *الحجم:* ${sizeStr}`
        const fileName = result.filename || `${data.title}.${ext}`

        if (isVideo) {
            const asDoc = size > DOC_THRESHOLD
            await conn.sendMessage(m.chat, asDoc
                ? { document: { url: sendPath }, mimetype: 'video/mp4', fileName, caption }
                : { video: { url: sendPath }, mimetype: 'video/mp4', fileName, caption },
                { quoted: m })
        } else {
            await conn.sendMessage(m.chat, {
                audio: { url: sendPath },
                mimetype: 'audio/mpeg',
                fileName,
                ptt: false
            }, { quoted: m })
        }

        await edit(`${head}✅ *تم التحميل والإرسال*\n${progressBar(100)} 100%\n📦 ${sizeStr}`, true)
        await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key } })
        setTimeout(() => { try { conn.sendMessage(m.chat, { delete: statusMsg.key }) } catch {} }, 8000)
    } catch (e) {
        clearInterval(ticker)
        console.error('[yt dl]', e.message)
        await edit(`${head}❌ *فشل التحميل*\n${e.message}\n\n💡 جرب جودة أقل`, true)
        await conn.sendMessage(m.chat, { react: { text: '❌', key: m.key } })
    } finally {
        clearInterval(ticker)
        try { fs.unlinkSync(outFile) } catch {}
        if (fixedPath) { try { fs.unlinkSync(fixedPath) } catch {} }
    }
}

// ✅ معالج الأزرار
let before = async (m, { conn }) => {
    try {
        const buttonId = getButtonId(m)
        if (!buttonId || !buttonId.startsWith('ytdl_')) return false

        const btnId = buttonId.replace('ytdl_', '')
        const data = global.ytCache.get(btnId)
        if (!data) return false

        // امسح فوراً — لمنع التكرار
        global.ytCache.delete(btnId)

        if (data.type === 'quality_menu') {
            await showQualityMenu(conn, m, data.videoId, data.title, data.author)
            return true
        }

        if (data.type === 'video' || data.type === 'audio') {
            await handleQualitySelect(m, conn, data)
            return true
        }

        return false
    } catch (e) {
        console.error('[before]', e.message)
        return false
    }
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
    const input = (text || '').trim()

    if (!input) {
        return m.reply(`🎬 *يوتيوب*\n\n🔍 *بحث:*\n${usedPrefix}${command} <كلمة>\n\n📥 *تحميل:*\n${usedPrefix}${command} <رابط>\n\n💡 *مثال:*\n${usedPrefix}${command} cats\n${usedPrefix}${command} https://youtu.be/dQw4w9WgXcQ`)
    }

    const videoId = extractVideoId(input)

    if (videoId) {
        await m.react('⏳')
        try {
            const info = await getVideoInfo(videoId)
            await showQualityMenu(conn, m, videoId, info.title, info.author)
            await m.react('✅')
        } catch (e) {
            await m.react('❌')
            m.reply('❌ ' + e.message)
        }
        return
    }

    await m.react('🔍')
    const wait = await m.reply(`🔍 *جاري البحث عن: ${input}*`)

    try {
        const results = await searchYouTube(input, MAX_VIDEOS)
        if (!results.length) {
            await m.react('❌')
            return conn.sendMessage(m.chat, { text: '❌ مفيش نتايج', edit: wait.key })
        }

        try { await conn.sendMessage(m.chat, { delete: wait.key }) } catch {}
        await sendSearchResults(conn, m, input, results)
        await m.react('✅')
    } catch (e) {
        console.error('[yt search]', e.message)
        await m.react('❌')
        await conn.sendMessage(m.chat, { text: '❌ ' + e.message, edit: wait.key })
    }
}

// كل 5 دقايق: نمسح الزراير القديمة
setInterval(() => {
    const now = Date.now()
    for (const [k, v] of global.ytCache.entries()) {
        if (now - v.createdAt > 30 * 60 * 1000) {
            global.ytCache.delete(k)
        }
    }
}, 5 * 60 * 1000)

handler.before = before
handler.help = ['يوتيوب <كلمة أو رابط>']
handler.tags = ['search', 'downloader']
handler.command = /^(يوتيوب|yt|cnv|cnvdown|يوتيوب_بحث)$/i

export default handler