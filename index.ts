import { Bot, InlineKeyboard } from "grammy";
import * as fs from "node:fs";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token || token === "your_telegram_token_here") {
  console.error("Xato: .env faylida TELEGRAM_BOT_TOKEN to'ldirilmagan!");
  process.exit(1);
}

const ADMIN_ID = Number(process.env.ADMIN_ID ?? 0);

// ---------- Chatlar ro'yxati (dinamik saqlash) ----------
const CHATS_FILE = "chats.json";

type ChatInfo = {
  id: number;
  title: string;
  type: string; // group | supergroup | channel
};

function loadChats(): ChatInfo[] {
  try {
    return JSON.parse(fs.readFileSync(CHATS_FILE, "utf-8"));
  } catch {
    return [];
  }
}

function saveChats() {
  fs.writeFileSync(CHATS_FILE, JSON.stringify(chats, null, 2), "utf-8");
}

let chats: ChatInfo[] = loadChats();

function addChat(info: ChatInfo) {
  if (!chats.some((c) => c.id === info.id)) {
    chats.push(info);
    saveChats();
    console.log(`+ Qo'shildi: ${info.title} (${info.id})`);
  }
}

function removeChat(id: number) {
  const before = chats.length;
  chats = chats.filter((c) => c.id !== id);
  if (chats.length !== before) {
    saveChats();
    console.log(`- O'chirildi: ${id}`);
  }
}

// ---------- Bot ----------
const bot = new Bot(token);

// Bot guruh/kanalga qo'shilganda yoki chiqarilganda avtomatik ishlaydi
bot.on("my_chat_member", (ctx) => {
  const chat = ctx.myChatMember.chat;
  if (chat.type === "private") return;

  const status = ctx.myChatMember.new_chat_member.status;
  if (status === "member" || status === "administrator") {
    addChat({ id: chat.id, title: chat.title, type: chat.type });
  } else if (status === "left" || status === "kicked") {
    removeChat(chat.id);
  }
});

function isAdmin(userId?: number): boolean {
  return ADMIN_ID !== 0 && userId === ADMIN_ID;
}

bot.command("start", async (ctx) => {
  if (ctx.chat.type !== "private") return;

  if (ADMIN_ID === 0) {
    await ctx.reply(
      `Salom! Sizning Telegram ID raqamingiz: ${ctx.from?.id}\n\n` +
        `Botdan foydalanish uchun .env fayliga quyidagini qo'shing:\n` +
        `ADMIN_ID=${ctx.from?.id}\n\n` +
        `So'ng botni qayta ishga tushiring.`
    );
    return;
  }

  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("Kechirasiz, bu bot faqat admin uchun.");
    return;
  }

  await ctx.reply(
    "Salom, Admin! 👋\n\n" +
      "Menga istalgan xabar yuboring (matn, rasm, video...) — men uni barcha ulangan guruh va kanallarga tarqataman.\n\n" +
      "Buyruqlar:\n" +
      "/chats — ulangan guruh va kanallar ro'yxati"
  );
});

bot.command("chats", async (ctx) => {
  if (ctx.chat.type !== "private" || !isAdmin(ctx.from?.id)) return;

  if (chats.length === 0) {
    await ctx.reply(
      "Hozircha hech qanday guruh yoki kanal ulanmagan.\n" +
        "Botni guruhga qo'shing yoki kanalga admin qilib qo'ying — u avtomatik ro'yxatga tushadi."
    );
    return;
  }

  const list = chats
    .map((c, i) => `${i + 1}. ${c.title} (${c.type === "channel" ? "kanal" : "guruh"})`)
    .join("\n");
  await ctx.reply(`Ulangan chatlar (${chats.length} ta):\n\n${list}`);
});

// Tasdiqlashni kutayotgan xabar (admin yuborgan oxirgi xabar)
let pending: { chatId: number; messageId: number } | null = null;

bot.on("message", async (ctx) => {
  if (ctx.chat.type !== "private") return;
  if (!isAdmin(ctx.from?.id)) {
    if (ADMIN_ID === 0) {
      await ctx.reply(
        `Sizning ID: ${ctx.from?.id}\n.env fayliga ADMIN_ID=${ctx.from?.id} deb qo'shing va botni qayta ishga tushiring.`
      );
    }
    return;
  }

  if (chats.length === 0) {
    await ctx.reply(
      "Hech qanday guruh yoki kanal ulanmagan. Avval botni guruh/kanalga qo'shing."
    );
    return;
  }

  pending = { chatId: ctx.chat.id, messageId: ctx.message.message_id };

  const keyboard = new InlineKeyboard()
    .text("✅ Yuborish", "broadcast:send")
    .text("❌ Bekor qilish", "broadcast:cancel");

  await ctx.reply(
    `Bu xabar ${chats.length} ta guruh/kanalga yuboriladi. Tasdiqlaysizmi?`,
    { reply_markup: keyboard, reply_parameters: { message_id: ctx.message.message_id } }
  );
});

bot.callbackQuery("broadcast:cancel", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  pending = null;
  await ctx.answerCallbackQuery("Bekor qilindi");
  await ctx.editMessageText("❌ Yuborish bekor qilindi.");
});

bot.callbackQuery("broadcast:send", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;

  if (!pending) {
    await ctx.answerCallbackQuery("Xabar topilmadi, qaytadan yuboring.");
    return;
  }

  const { chatId, messageId } = pending;
  pending = null;

  await ctx.answerCallbackQuery();
  await ctx.editMessageText("⏳ Yuborilmoqda...");

  let ok = 0;
  const failed: string[] = [];

  for (const chat of [...chats]) {
    try {
      await ctx.api.copyMessage(chat.id, chatId, messageId);
      ok++;
    } catch (err: any) {
      failed.push(chat.title);
      // Bot chiqarib yuborilgan bo'lsa, ro'yxatdan o'chiramiz
      if (err?.error_code === 403) removeChat(chat.id);
      console.error(`Yuborilmadi (${chat.title}):`, err?.description ?? err);
    }
    // Telegram limitiga tushmaslik uchun kichik pauza
    await new Promise((r) => setTimeout(r, 50));
  }

  let report = `✅ Yuborildi: ${ok} ta chatga`;
  if (failed.length > 0) {
    report += `\n⚠️ Yuborilmadi (${failed.length}): ${failed.join(", ")}`;
  }
  await ctx.editMessageText(report);
});

bot.catch((err) => {
  console.error("Bot xatosi:", err.message);
});

console.log("Bot ishga tushmoqda...");
bot.start({
  onStart: (me) => console.log(`Bot ishlayapti: @${me.username}`),
});
