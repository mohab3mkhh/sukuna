/**
 * plugins/spam.js
 * بعت ملصق (عادي أو ملصق بصوت) كل X دقيقة مع حفظ الحالة
 */

import { writeFileSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import * as baileys from '@whiskeysockets/baileys';

const { proto } = baileys;

console.log('[سبام] الملف اتحمّل - وقت:', new Date().toISOString());

const SPAM_FILE = join(process.cwd(), 'spam_data.json');
const OWNER = process.env.OWNER_NUMBER || '201036547166';

if (!global._spamIntervals) global._spamIntervals = {};
if (!global._spamReady) global._spamReady = false;

// ══════════════════════════════════════════════════
//  دعم "ستيكر بصوت" (فورمات واتساب الخاص بالملصقات الموسيقية)
//  بنمسك البايتات الخام لحقل 134 وقت فك التشفير، وبنرجّعها تاني وقت الإرسال
// ══════════════════════════════════════════════════

function rv(b, i) {
  let r = 0, s = 0;
  while (i < b.length) {
    const c = b[i++];
    r += (c & 0x7f) * 2 ** s; s += 7;
    if (c < 0x80) return [r, i];
    if (s > 63) break;
  }
  return [0, -1];
}

// بيدوّر على حقل 134 (ستيكر بصوت) في أعلى مستوى من رسالة واتساب الخام ويرجّع البايتات بتاعته زي ما هي
function extractField134(buf) {
  let i = 0;
  while (i < buf.length) {
    let tag; [tag, i] = rv(buf, i); if (i < 0) return null;
    const f = Math.floor(tag / 8), w = tag % 8;
    if (w === 0) { let v; [v, i] = rv(buf, i); if (i < 0) return null; }
    else if (w === 2) {
      let l; [l, i] = rv(buf, i); if (i < 0 || i + l > buf.length) return null;
      if (f === 134) return buf.subarray(i, i + l);
      i += l;
    } else if (w === 1) { i += 8; }
    else if (w === 5) { i += 4; }
    else return null;
  }
  return null;
}

const varint = (n) => {
  const o = [];
  while (n > 127) { o.push((n % 128) | 128); n = Math.floor(n / 128); }
  o.push(n);
  return Buffer.from(o);
};
const lenField = (num, buf) => Buffer.concat([varint(num * 8 + 2), varint(buf.length), buf]);

// وقت فك تشفير أي رسالة فيها ستيكر: لو لاقينا حقل 134 (صوت) نخزّنه مرفق بالرسالة نفسها
//
// ملحوظة مهمة: الرسالة اللي جوه quotedMessage (يعني اللي بترد عليها) بتتفك تشفيرها بشكل
// متداخل (recursive) جوه نفس عملية فك تشفير الرسالة الأم، مش Buffer مستقل. فبنتعامل مع
// الحالتين: Buffer كامل (أول استدعاء)، أو Reader بروتوبوف متابع لنفس الـ Buffer (الاستدعاءات
// المتداخلة زي quotedMessage) — وفي الحالة التانية بنلتقط البايتات المستهلكة فعليًا بمقارنة
// موضع القراءة قبل وبعد فك التشفير.
if (!global._spamDecodeHook) {
  global._spamDecodeHook = true;
  const origDecode = proto.Message.decode;
  proto.Message.decode = function (input, length) {
    const isBuf = Buffer.isBuffer(input) || input instanceof Uint8Array;
    const readerBuf = !isBuf && input && typeof input === 'object' && input.buf ? input.buf : null;
    const startPos = readerBuf ? input.pos : null;

    const decoded = origDecode.call(this, input, length);

    try {
      if (decoded && decoded.stickerMessage) {
        let raw = null;
        if (isBuf) raw = input;
        else if (readerBuf && typeof startPos === 'number') raw = readerBuf.subarray(startPos, input.pos);

        console.log(
          '[سبام:hook] stickerMessage decoded | isBuf=%s | hasReaderBuf=%s | rawLen=%s',
          isBuf, Boolean(readerBuf), raw ? raw.length : 'null'
        );

        if (raw) {
          const f134 = extractField134(Buffer.isBuffer(raw) ? raw : Buffer.from(raw));
          console.log('[سبام:hook] extractField134 result length:', f134 ? f134.length : 'null (مفيش حقل 134 في البايتات دي)');
          if (f134) Object.defineProperty(decoded, '__raw134', { value: Buffer.from(f134), enumerable: false });
        }
      }
    } catch (e) {
      console.log('[سبام:hook] exception:', e?.message || e);
    }
    return decoded;
  };
}

// وقت تشفير أي رسالة عليها __stkSong: نزوّد حقل 134 (ستيكر بصوت) زي ما واتساب بيعمل بالظبط
if (!global.__stkSongEncHook) {
  global.__stkSongEncHook = true;
  const origEncode = proto.Message.encode;
  proto.Message.encode = function (msg, writer) {
    const w = origEncode.call(this, msg, writer);
    if (msg && msg.__stkSong) w.uint32(134 * 8 + 2).bytes(msg.__stkSong);
    return w;
  };
}

async function sendSticker(conn, chatId, entry) {
  if (entry.raw134) {
    // ستيكر بصوت: نعيد بعت نفس البايتات الخام اللي جت من الرسالة الأصلية
    const msg = proto.Message.create({ messageContextInfo: { messageSecret: randomBytes(32) } });
    msg.__stkSong = Buffer.from(entry.raw134, 'base64');
    const messageId = baileys.generateMessageIDV2?.(conn.user?.id) || baileys.generateMessageID();
    await conn.relayMessage(chatId, msg, { messageId });
  } else {
    await conn.sendMessage(chatId, { sticker: Buffer.from(entry.stickerB64, 'base64') });
  }
}

// ══════════════════════════════════════════════════
//  حفظ وقراءة البيانات
// ══════════════════════════════════════════════════
function saveSpamData(data) {
  try { writeFileSync(SPAM_FILE, JSON.stringify(data, null, 2)); } catch (e) {}
}

function loadSpamData() {
  try {
    if (existsSync(SPAM_FILE)) return JSON.parse(readFileSync(SPAM_FILE, 'utf8'));
  } catch (e) {}
  return {};
}

function startInterval(conn, chatId, entry) {
  if (global._spamIntervals[chatId]) clearInterval(global._spamIntervals[chatId]);
  global._spamIntervals[chatId] = setInterval(async () => {
    try {
      await sendSticker(conn, chatId, entry);
    } catch (e) {
      console.error('[Spam interval]', e.message);
      const d = loadSpamData();
      if (d[chatId]) {
        d[chatId].errors = (d[chatId].errors || 0) + 1;
        if (d[chatId].errors >= 3) {
          clearInterval(global._spamIntervals[chatId]);
          delete global._spamIntervals[chatId];
          delete d[chatId];
        }
        saveSpamData(d);
      }
    }
  }, entry.minutes * 60 * 1000);
}

// ══════════════════════════════════════════════════
//  استرجاع السبام بعد restart
// ══════════════════════════════════════════════════
async function restoreSpam(conn) {
  if (global._spamReady) return;
  global._spamReady = true;

  const data = loadSpamData();
  for (const [chatId, info] of Object.entries(data)) {
    if (!info.active || (!info.stickerB64 && !info.raw134)) continue;
    console.log('[Spam] Restoring for:', chatId, 'every', info.minutes, 'min');
    startInterval(conn, chatId, info);
  }
}

// ══════════════════════════════════════════════════
//  Handler
// ══════════════════════════════════════════════════
const handler = async (m, { conn, text, usedPrefix, command }) => {
  // استرجاع السبام بعد restart
  await restoreSpam(conn);

  // تحقق من الأونر
  const sender = m.sender?.replace('@s.whatsapp.net', '').replace(/[^0-9]/g, '');
  if (sender !== OWNER) {
    return m.reply('❌ الأمر ده ليا بس 😅');
  }

  const input = (text || '').trim().toLowerCase();

  // إيقاف
  if (input === 'stop' || input === 'وقف') {
    if (global._spamIntervals[m.chat]) {
      clearInterval(global._spamIntervals[m.chat]);
      delete global._spamIntervals[m.chat];

      // احذف من الملف
      const data = loadSpamData();
      delete data[m.chat];
      saveSpamData(data);

      await m.react('✅');
      return m.reply('🛑 *تم إيقاف السبام*');
    }
    return m.reply('مفيش سبام شغال دلوقتي');
  }

  // جيب عدد الدقائق
  const minutes = parseInt(input);
  if (isNaN(minutes) || minutes < 1) {
    return m.reply(
      `📌 *استخدام أمر السبام:*\n\n` +
      `رد على ملصق (عادي أو ملصق بصوت) واكتب:\n` +
      `\`${usedPrefix}${command} 30\` — كل 30 دقيقة\n` +
      `\`${usedPrefix}${command} 5\` — كل 5 دقايق\n\n` +
      `\`${usedPrefix}${command} stop\` — إيقاف`
    );
  }

  // لازم رد على ملصق
  const quoted = m.quoted;
  if (!quoted) {
    return m.reply('❌ لازم ترد على الملصق اللي عايز تبعته');
  }

  // بندوّر على الكائن الحقيقي اللي اتفك تشفيره والصق عليه حقل الصوت، من كل الأماكن المحتملة
  // لأن مكتبات البوتات المختلفة بتغلّف الرد (quoted) بأشكال مختلفة
  function findQuotedMessageObj(m, quoted) {
    const candidates = [
      quoted,
      quoted?.message,
      quoted?.msg,
      quoted?.fakeObj?.message,
      m.message?.extendedTextMessage?.contextInfo?.quotedMessage,
      m.message?.imageMessage?.contextInfo?.quotedMessage,
      m.message?.videoMessage?.contextInfo?.quotedMessage,
      m.message?.stickerMessage?.contextInfo?.quotedMessage,
      m.message?.conversation ? null : null,
    ].filter(Boolean);
    return candidates.find(c => c && (c.__raw134 || c.stickerMessage?.__raw134));
  }

  const qObj = findQuotedMessageObj(m, quoted);
  const raw134 = qObj?.__raw134 || qObj?.stickerMessage?.__raw134 || null;

  // تشخيص مؤقت: لو برضو مالقيناش صوت، نطبع في الكونسول شكل الكائن عشان نعرف نظبطه
  if (!raw134) {
    try {
      console.log('[سبام:تشخيص] quoted keys:', Object.keys(quoted || {}));
      console.log('[سبام:تشخيص] quoted.message keys:', Object.keys(quoted?.message || {}));
      console.log('[سبام:تشخيص] m.message keys:', Object.keys(m.message || {}));
    } catch {}
  }

  let entry;
  if (raw134) {
    // ملصق بصوت: مانحتاجش نحمّل حاجة، البايتات الخام كافية
    entry = { active: true, minutes, chatId: m.chat, raw134: raw134.toString('base64') };
  } else {
    // ملصق عادي: حمّله وارفعه كـ base64 عشان نقدر نبعته تاني ونحفظه
    let stickerBuffer;
    try {
      stickerBuffer = await quoted.download();
      if (!stickerBuffer || stickerBuffer.length < 100) throw new Error('فشل تحميل الملصق');
    } catch (e) {
      return m.reply(`❌ مش قادر أحمل الملصق: ${e.message}`);
    }
    entry = { active: true, minutes, chatId: m.chat, stickerB64: stickerBuffer.toString('base64') };
  }

  // بعت الملصق دلوقتي
  await sendSticker(conn, m.chat, entry);

  // احفظ البيانات وابدأ الـ interval
  const data = loadSpamData();
  data[m.chat] = entry;
  saveSpamData(data);
  startInterval(conn, m.chat, entry);

  await m.react('✅');
  await m.reply(
    `✅ *السبام شغال!*\n\n` +
    `🎵 النوع: ${raw134 ? 'ملصق بصوت' : 'ملصق عادي'}\n` +
    `⏱ هيبعت الملصق كل *${minutes} دقيقة*\n\n` +
    `عشان توقفه: \`${usedPrefix}${command} stop\``
  );
};

handler.help = ['سبام <دقايق>'];
handler.tags = ['owner'];
handler.command = /^(سبام|spam)$/i;
export default handler;