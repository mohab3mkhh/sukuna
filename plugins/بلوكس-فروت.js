// roblox-power-guess-full.js
import axios from 'axios';
import { sendButtons, btn, getButtonId } from '../lib/buttons.js';

const gameDuration = 60000;
const poin = 2000;
const botname = 'Roblox';
const FOOTER = '⛩️ SUKUNA BOT ⛩️';
const poster = 'https://qu.ax/qlqve.jpg';

const robloxQuestions = [
  { name: 'سبايدر', img: 'https://files.catbox.moe/qn76xq.jpg' },
  { name: 'زلزال', img: 'https://files.catbox.moe/l9ljoj.jpg' },
  { name: 'ساوند', img: 'https://files.catbox.moe/dovz80.jpg' },
  { name: 'ربر', img: 'https://files.catbox.moe/e7dmcj.jpg' },
  { name: 'روكيت', img: 'https://files.catbox.moe/wmttr9.jpg' },
  { name: 'جوست', img: 'https://files.catbox.moe/fi8zk0.jpg' },
  { name: 'بورتال', img: 'https://files.catbox.moe/xcguq8.jpg' },
  { name: 'غاز', img: 'https://files.catbox.moe/a07dg3.jpg' },
  { name: 'كيتسوني', img: 'https://files.catbox.moe/p2xzc5.jpg' },
  { name: 'دراجون', img: 'https://files.catbox.moe/4o604s.jpg' },
  { name: 'بومب', img: 'https://files.catbox.moe/sqbqu5.jpg' },
  { name: 'سموك', img: 'https://files.catbox.moe/wi37po.jpg' },
  { name: 'يتي', img: 'https://files.catbox.moe/9zalee.jpg' },
  { name: 'دايموند', img: 'https://files.catbox.moe/0e36mi.jpg' },
  { name: 'لايت', img: 'https://files.catbox.moe/juwiw4.jpg' },
  { name: 'بودا', img: 'https://files.catbox.moe/neburw.jpg' },
  { name: 'ساند', img: 'https://files.catbox.moe/1t4sku.jpg' },
  { name: 'ماجما', img: 'https://files.catbox.moe/gvau80.jpg' },
  { name: 'فونيكس', img: 'https://files.catbox.moe/k31bio.jpg' },
  { name: 'جرافتي', img: 'https://files.catbox.moe/k2afi7.jpg' },
  { name: 'ماموث', img: 'https://files.catbox.moe/nkh9lf.jpg' },
  { name: 'ايجيل', img: 'https://files.catbox.moe/egfj1u.jpg' },
  { name: 'موتشي', img: 'https://files.catbox.moe/1zmoiw.jpg' },
  { name: 'سيبريت', img: 'https://files.catbox.moe/f4bcp4.jpg' },
  { name: 'ايس', img: 'https://files.catbox.moe/rv7q9r.jpg' },
  { name: 'سبن', img: 'https://files.catbox.moe/do4q0e.jpg' },
  { name: 'كونترول', img: 'https://files.catbox.moe/d2h0ik.jpg' },
  { name: 'بليزرد', img: 'https://files.catbox.moe/bp9c0x.jpg' },
  { name: 'سبرينج', img: 'https://files.catbox.moe/hmsrxx.jpg' },
  { name: 'شوب', img: 'https://files.catbox.moe/grazes.jpg' },
  { name: 'تايجر', img: 'https://files.catbox.moe/64mvwy.jpg' },
  { name: 'شادو', img: 'https://files.catbox.moe/z3fjzg.jpg' },
  { name: 'سبايك', img: 'https://files.catbox.moe/m1yiv8.jpg' },
  { name: 'برق', img: 'https://files.catbox.moe/xtcw5o.jpg' },
  { name: 'فليم', img: 'https://files.catbox.moe/k2n7f5.jpg' },
  { name: 'دارك', img: 'https://files.catbox.moe/dcpwte.jpg' },
  { name: 'لوف', img: 'https://files.catbox.moe/5ybt5j.jpg' },
  { name: 'تيركس', img: 'https://files.catbox.moe/nwmhsd.jpg' },
  { name: 'تيركس', img: 'https://files.catbox.moe/dbv99s.jpg' },
  { name: 'كريتون', img: 'https://files.catbox.moe/b0fvis.jpg' },
  { name: 'باين', img: 'https://files.catbox.moe/fholnb.jpg' }
];

const normAnswer = s => String(s || '').trim().toLowerCase();

function makeBtn(label, id) {
  if (typeof btn?.quickReply === 'function') return btn.quickReply(label, id);
  if (typeof btn?.reply === 'function') return btn.reply(label, id);
  if (typeof btn?.button === 'function') return btn.button(label, id);
  return { type: 'quick_reply', label, displayText: label, id };
}

function clearGame(conn, id) {
  const g = conn.robloxGame?.[id];
  if (g?.timer) clearTimeout(g.timer);
  if (conn.robloxGame) delete conn.robloxGame[id];
}

async function fetchImageBuffer(url) {
  if (!url) return null;
  try {
    const res = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 15000,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const buf = Buffer.from(res.data);
    return buf.length > 1000 ? buf : null;
  } catch {
    return null;
  }
}

async function sendGameCard(conn, chatId, m, { text, image, buttons }) {
  const imgBuf = await fetchImageBuffer(image);
  const mediaInput = imgBuf || (image ? { url: image } : undefined);

  if (typeof sendButtons === 'function') {
    try {
      return await sendButtons(conn, chatId, {
        title: `⚡ ${botname}`,
        text,
        footer: FOOTER,
        ...(mediaInput ? { image: mediaInput } : {}),
        buttons
      }, m);
    } catch (e) {
      console.error('[روبلوكس] sendButtons فشل:', e?.message || e);
    }

    try {
      return await sendButtons(conn, chatId, {
        title: `⚡ ${botname}`,
        text,
        footer: FOOTER,
        buttons
      }, m);
    } catch (e2) {
      console.error('[روبلوكس] sendButtons بدون صورة فشل:', e2?.message || e2);
    }
  }

  if (imgBuf) {
    return await conn.sendMessage(chatId, {
      image: imgBuf,
      caption: `${text}\n\n> ${FOOTER}`
    }, { quoted: m });
  }

  return await conn.sendMessage(chatId, {
    text: `${text}\n\n> ${FOOTER}`
  }, { quoted: m });
}

function buildReplayButtons() {
  return [
    makeBtn('↬⌯الـمــ↪️ـزيـد‹◝', 'rbx_replay')
  ];
}

function buildChoiceButtons(options) {
  return [
    ...options.map((opt, idx) => makeBtn(`✦┇${opt}┇✦`, `rbx_ans_${idx}`)),
    makeBtn('◞انـسـحـاب🏃‍♂️◜', 'rbx_surrender')
  ];
}

async function processGuess(m, conn, rawInput, fromButton = false) {
  const id = m.chat;
  conn.robloxGame = conn.robloxGame || {};
  const currentGame = conn.robloxGame[id];
  const input = String(rawInput || '').trim();

  if (!currentGame) {
    if (fromButton) {
      await startNewGame(m, conn);
      return true;
    }
    return false;
  }

  const targetName = currentGame.question.name;

  if (!input) {
    await conn.reply(id, '> *◞❕◜ هـنـاك لـعـبـة قـيـد الـتـشـغـيـل.*', m);
    return true;
  }

  if (normAnswer(input) === 'انسحب' || normAnswer(input) === 'انسحاب') {
    clearGame(conn, id);
    await sendGameCard(conn, id, m, {
      text: `> *◞😅◜ انسحبت! كانت الإجابة الصحيحة: ${targetName}*`,
      image: poster,
      buttons: buildReplayButtons()
    });
    return true;
  }

  const numIdx = parseInt(input, 10) - 1;
  const resolvedInput = (!fromButton && !isNaN(numIdx) && currentGame.options?.[numIdx])
    ? currentGame.options[numIdx]
    : input;

  if (normAnswer(resolvedInput) === normAnswer(targetName)) {
    try { await m.react('✅'); } catch {}
    try {
      if (global.db?.data?.users?.[m.sender]) {
        global.db.data.users[m.sender].exp = (global.db.data.users[m.sender].exp || 0) + poin;
      }
    } catch {}
    clearGame(conn, id);
    await sendGameCard(conn, id, m, {
      text: `> *◞🎊◜ أحسنت! ربحت ${poin} نقطة.*`,
      image: poster,
      buttons: buildReplayButtons()
    });
    return true;
  }

  try { await m.react('❌'); } catch {}
  clearGame(conn, id);
  await sendGameCard(conn, id, m, {
    text: `> *◞❌◜ خطأ! الإجابة كانت: ${targetName}*`,
    image: poster,
    buttons: buildReplayButtons()
  });
  return true;
}

async function startNewGame(m, conn) {
  const id = m.chat;
  conn.robloxGame = conn.robloxGame || {};

  if (conn.robloxGame[id]) {
    return conn.reply(id, '> *◞❕◜ هـنـاك لـعـبـة قـيـد الـتـشـغـيـل.*\nاكتب *.روبلوكس اعادة* لبدء جولة جديدة.', m);
  }

  const question = robloxQuestions[Math.floor(Math.random() * robloxQuestions.length)];
  const options = [question.name];

  while (options.length < 4) {
    const opt = robloxQuestions[Math.floor(Math.random() * robloxQuestions.length)].name;
    if (!options.includes(opt)) options.push(opt);
  }

  options.sort(() => Math.random() - 0.5);

  const timer = setTimeout(() => {
    clearGame(conn, id);
    sendGameCard(conn, id, m, {
      text: `> *◞⏰◜ انتهى الوقت! الإجابة كانت: ${question.name}*`,
      image: poster,
      buttons: buildReplayButtons()
    }).catch(() => {});
  }, gameDuration);

  conn.robloxGame[id] = {
    starter: m,
    question,
    options,
    timer
  };

  const choicesText = options.map((o, i) => `${i + 1} - ${o}`).join('\n');
  const message = `
> ‹◝ احـزر قـدرة روبـلـوكـس↬

${choicesText}

*┐┈─๋︩︪──๋︩︪─═⊐‹⚡›⊏═─๋︩︪──๋︩︪─┈┌*
> *↬⌯وقـت الاجـابـة: ${(gameDuration / 1000).toFixed(2)} ثـواني*
> *↬⌯الـجـائـزة: ${poin} نـقـاط*
> *انسـحـب؟ اكتب انسحب أو اضـغـط ◞انـسـحـاب◜*
*┘┈─๋︩︪──๋︩︪─═⊐‹⚡›⊏═─๋︩︪──๋︩︪─┈└*
`.trim();

  try {
    await sendGameCard(conn, id, m, {
      text: message,
      image: question.img,
      buttons: buildChoiceButtons(options)
    });
  } catch (err) {
    clearGame(conn, id);
    console.error('[روبلوكس] فشل بدء اللعبة:', err?.message || err);
    await conn.reply(id, `❌ تعذر إرسال سؤال اللعبة (${err?.message || 'خطأ غير معروف'})، جرّب مرة أخرى.`, m);
  }
}

export async function handler(m, { text, conn }) {
  const id = m.chat;
  conn.robloxGame = conn.robloxGame || {};
  const cleanText = String(text || '').trim();

  if (/^(اعادة|إعادة|الغاء|إلغاء|reset|cancel)$/i.test(cleanText)) {
    clearGame(conn, id);
    await startNewGame(m, conn);
    return;
  }

  if (conn.robloxGame[id]) {
    if (!cleanText) {
      return conn.reply(id, '> *◞❕◜ هـنـاك لـعـبـة قـيـد الـتـشـغـيـل.*\nاكتب *.روبلوكس اعادة* لبدء جولة جديدة.', m);
    }
    await processGuess(m, conn, cleanText, false);
    return;
  }

  if (!cleanText) {
    await startNewGame(m, conn);
  } else {
    try { await m.react('👇🏻'); } catch {}
    await sendGameCard(conn, id, m, {
      text: '> *اللعبة غير فعالة حالياً.*',
      image: poster,
      buttons: buildReplayButtons()
    });
  }
}

handler.before = async function (m, { conn }) {
  const id = m.chat;
  conn.robloxGame = conn.robloxGame || {};
  const buttonId = getButtonId ? getButtonId(m) : '';
  if (!buttonId) return false;

  if (buttonId === 'rbx_replay') {
    if (conn.robloxGame[id]) {
      await conn.reply(id, '> *◞❕◜ هـنـاك لـعـبـة قـيـد الـتـشـغـيـل.*', m);
      return true;
    }
    await startNewGame(m, conn);
    return true;
  }

  if (buttonId === 'rbx_surrender') {
    return await processGuess(m, conn, 'انسحب', true);
  }

  const ansMatch = buttonId.match(/^rbx_ans_(\d+)$/);
  if (ansMatch) {
    const idx = parseInt(ansMatch[1], 10);
    const currentGame = conn.robloxGame[id];
    const chosen = currentGame?.options?.[idx];
    if (chosen) {
      return await processGuess(m, conn, chosen, true);
    }
  }

  return false;
};

handler.help = ['روبلوكس'];
handler.tags = ['العاب'];
handler.command = ['روبلوكس'];

export default handler;