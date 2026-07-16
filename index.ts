import { Bot, InlineKeyboard } from "grammy";
import * as fs from "node:fs";
import { serve } from "bun";
import Groq from "groq-sdk";
const token = process.env.TELEGRAM_BOT_TOKEN;
const groqApiKey = process.env.GROQ_API_KEY;

const groq = new Groq({
  apiKey: groqApiKey,
});

async function reqGroq(query: string): Promise<string> {
  try {
    const response = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        {
          role: "user",
          content: query,
        },
      ],
    });

    return response.choices[0]?.message?.content ?? "";
  } catch (error) {
    return `Xato: ${error}`;
  }
}

if (!token || token === "your_telegram_token_here") {
  console.error("Xato: .env faylida TELEGRAM_BOT_TOKEN to'ldirilmagan!");
  process.exit(1);
}

const ADMIN_IDS = (process.env.ADMIN_IDS ?? "")
  .split(",")
  .map((id) => Number(id.trim()))
  .filter((id) => !isNaN(id));

/* ---------------------------------- */
/*           CHATLARNI SAQLASH        */
/* ---------------------------------- */

const CHATS_FILE = "chats.json";

type ChatInfo = {
  id: number;
  title: string;
  type: string;
};

function loadChats(): ChatInfo[] {
  try {
    return JSON.parse(fs.readFileSync(CHATS_FILE, "utf-8"));
  } catch {
    return [];
  }
}

let chats: ChatInfo[] = loadChats();

function saveChats() {
  fs.writeFileSync(CHATS_FILE, JSON.stringify(chats, null, 2), "utf-8");
}

function addChat(info: ChatInfo) {
  if (!chats.some((chat) => chat.id === info.id)) {
    chats.push(info);
    saveChats();
  }
}

function removeChat(id: number) {
  const before = chats.length;

  chats = chats.filter((chat) => chat.id !== id);

  if (before !== chats.length) {
    saveChats();
  }
}

/* ---------------------------------- */
/*                BOT                 */
/* ---------------------------------- */

const bot = new Bot(token);

function isAdmin(userId?: number): boolean {
  if (!userId) return false;

  return ADMIN_IDS.includes(userId);
}

/* ---------------------------------- */
/*      BOT GURUHGA QO'SHILGANDA      */
/* ---------------------------------- */

bot.on("my_chat_member", (ctx) => {
  const chat = ctx.myChatMember.chat;

  if (chat.type === "private") return;

  const status = ctx.myChatMember.new_chat_member.status;

  if (status === "member" || status === "administrator") {
    addChat({
      id: chat.id,
      title: chat.title ?? "Noma'lum chat",
      type: chat.type,
    });
  }

  if (status === "left" || status === "kicked") {
    removeChat(chat.id);
  }
});

/* ---------------------------------- */
/*               START                */
/* ---------------------------------- */

bot.command("start", async (ctx) => {
  if (ctx.chat.type !== "private") return;

  if (ADMIN_IDS.length === 0) {
    await ctx.reply(
      `Salom!\n\n` +
        `Sizning Telegram ID raqamingiz: ${ctx.from?.id}\n\n` +
        `Botdan foydalanish uchun .env fayliga quyidagini qo'shing:\n\n` +
        `ADMIN_IDS=${ctx.from?.id}\n\n` +
        `So'ng botni qayta ishga tushiring.`,
    );

    return;
  }

  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("Siz ushbu botdan foydalanish huquqiga ega emassiz.");

    return;
  }

  await ctx.reply(
    "Salom, Admin! 👋\n\n" +
      "Menga istalgan xabar yuboring (matn, rasm, video va boshqalar) — men uni barcha ulangan guruh va kanallarga yuboraman.\n\n" +
      "Buyruqlar:\n" +
      "/chats — ulangan guruh va kanallar ro'yxati",
  );
});

/* ---------------------------------- */
/*             CHATLAR                */
/* ---------------------------------- */

bot.command("chats", async (ctx) => {
  if (ctx.chat.type !== "private" || !isAdmin(ctx.from?.id)) {
    return;
  }

  if (chats.length === 0) {
    await ctx.reply(
      "Hozircha hech qanday guruh yoki kanal ulanmagan.\n\n" +
        "Botni guruhga qo'shing yoki kanalga administrator qilib qo'ying.",
    );

    return;
  }

  const list = chats
    .map(
      (chat, index) =>
        `${index + 1}. ${chat.title} (${
          chat.type === "channel" ? "kanal" : "guruh"
        })`,
    )
    .join("\n");

  await ctx.reply(`Ulangan chatlar (${chats.length} ta):\n\n${list}`);
});

/* ---------------------------------- */
/*        TASDIQLASH UCHUN MAP        */
/* ---------------------------------- */

type PendingMessage = {
  chatId: number;
  messageId: number;
};

const pendingMessages = new Map<number, PendingMessage>();

/* ---------------------------------- */
/*            XABARLAR                */
/* ---------------------------------- */

bot.on("message", async (ctx) => {
  // Guruh yoki kanal bo'lsa avtomatik saqlab qo'yamiz
  if (ctx.chat.type !== "private") {
    addChat({
      id: ctx.chat.id,
      title: ctx.chat.title ?? "Noma'lum chat",
      type: ctx.chat.type,
    });

    return;
  }

  // Admin yo'q bo'lsa
  if (ADMIN_IDS.length === 0) {
    await ctx.reply(
      `Sizning Telegram ID raqamingiz: ${ctx.from?.id}\n\n` +
        `.env fayliga quyidagini qo'shing:\n\n` +
        `ADMIN_IDS=${ctx.from?.id}\n\n` +
        `Botni qayta ishga tushiring.`,
    );

    return;
  }

  // Admin emas
  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("Siz ushbu botdan foydalanish huquqiga ega emassiz.");

    return;
  }

  // Guruh yo'q
  if (chats.length === 0) {
    await ctx.reply(
      "Hech qanday guruh yoki kanal ulanmagan.\n\n" +
        "Avval botni guruh yoki kanalga qo'shing.",
    );

    return;
  }

  pendingMessages.set(ctx.from.id, {
    chatId: ctx.chat.id,
    messageId: ctx.message.message_id,
  });

  const keyboard = new InlineKeyboard()
    .text("✅ Yuborish", "broadcast:send")
    .text("❌ Bekor qilish", "broadcast:cancel");

  await ctx.reply(
    `Bu xabar ${chats.length} ta chatga yuboriladi.\n\nTasdiqlaysizmi?`,
    {
      reply_markup: keyboard,
      reply_parameters: {
        message_id: ctx.message.message_id,
      },
    },
  );
});

/* ---------------------------------- */
/*             CANCEL                 */
/* ---------------------------------- */

bot.callbackQuery("broadcast:cancel", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;

  pendingMessages.delete(ctx.from.id);

  await ctx.answerCallbackQuery("Bekor qilindi");

  await ctx.editMessageText("❌ Yuborish bekor qilindi.");
});

/* ---------------------------------- */
/*               SEND                 */
/* ---------------------------------- */

bot.callbackQuery("broadcast:send", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;

  const pending = pendingMessages.get(ctx.from.id);

  if (!pending) {
    await ctx.answerCallbackQuery("Xabar topilmadi. Qaytadan yuboring.");

    return;
  }

  pendingMessages.delete(ctx.from.id);

  await ctx.answerCallbackQuery();

  await ctx.editMessageText("⏳ Xabar yuborilmoqda...");

  const { chatId, messageId } = pending;

  let success = 0;
  const failed: string[] = [];

  for (const chat of [...chats]) {
    try {
      await ctx.api.copyMessage(chat.id, chatId, messageId);

      success++;
    } catch (err: any) {
      failed.push(chat.title);

      // Bot guruhdan chiqarilgan bo'lsa
      if (
        err?.error_code === 403 ||
        err?.description?.includes("bot was kicked")
      ) {
        removeChat(chat.id);
      }

      console.error(`Yuborilmadi (${chat.title}):`, err?.description ?? err);
    }

    // Flood limitdan saqlanish
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  let report = `✅ Yuborildi: ${success} ta chatga`;

  if (failed.length > 0) {
    report += `\n\n⚠️ Yuborilmadi (${failed.length}):\n${failed.join("\n")}`;
  }

  await ctx.editMessageText(report);
});

/* ---------------------------------- */
/*             ERRORLAR               */
/* ---------------------------------- */

bot.catch((err) => {
  console.error("Bot xatosi:", err.message);
});

/* ---------------------------------- */
/*             WEB SERVER             */
/* ---------------------------------- */

serve({
  port: Number(process.env.PORT || 3000),
  fetch() {
    return new Response("Bot ishlayapti!");
  },
});

/* ---------------------------------- */
/*              START BOT             */
/* ---------------------------------- */

bot.start({});
