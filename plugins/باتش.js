// plugins/دوما.js
// .دوما → يرسل الصورة المحددة

import fs from 'fs'
import path from 'path'

const IMAGE = path.join(process.cwd(), 'boobs.jpg')

const handler = async (m, { conn }) => {
    if (!fs.existsSync(IMAGE)) {
        return conn.sendMessage(m.chat, {
            text: '❌ الصورة مش موجودة، تأكد من وجود boobs.jpg في المجلد الرئيسي للبوت.'
        }, { quoted: m })
    }

    await conn.sendMessage(m.chat, {
        image: fs.readFileSync(IMAGE),
        caption: '❤️'
    }, { quoted: m })
}

handler.command = /^(دوما)$/i
handler.help = ['دوما']
handler.tags = ['fun']

export default handler