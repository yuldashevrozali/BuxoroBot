require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const mongoose = require('mongoose');

// Environment variables
const BOT_TOKEN = process.env.BOT_TOKEN;
const MONGO_URI = process.env.MONGO_URI;
const GROUP_ID = process.env.GROUP_ID;
const ADMIN_IDS = [Number(process.env.ADMIN_ID)];
const bot = new TelegramBot(BOT_TOKEN);


// Telegram bot instance
const express = require('express');
const app = express();

app.use(express.json());

app.post(`/bot${BOT_TOKEN}`, (req, res) => {
  bot.processUpdate(req.body);
  res.sendStatus(200);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🌐 Server running on port ${PORT}`);
});

if (process.env.RENDER_EXTERNAL_URL) {
  bot.setWebHook(`${process.env.RENDER_EXTERNAL_URL}/bot${BOT_TOKEN}`);
}



// Connect to MongoDB
mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ Connected to MongoDB'))
  .catch(err => console.error('❌ MongoDB connection error:', err));

// User schema
const userSchema = new mongoose.Schema({
  telegramId: { type: Number, required: true, unique: true },
  username: String,
  phone: { type: String, required: true },
  balance: { type: Number, default: 0 }
});

// Order schema
const orderSchema = new mongoose.Schema({
  from: { type: String, required: true },
  to: { type: String, required: true },
  passengers: String,
  time: String,
  phone: String,
  clientIdentifier: String,
  taken: { type: Boolean, default: false }
});

const User = mongoose.model('User', userSchema);
const Order = mongoose.model('Order', orderSchema);

// In-memory state to track user steps
const state = new Map(); // { telegramId => { step: '...', data: {} } }

// Regions for inline keyboard
const REGIONS = [
  'Buxoro', 'Nukus', 'Xorazm',
];

const regionKeyboard = () => {
  const buttons = REGIONS.map(region => [{ text: region, callback_data: `region_${region}` }]);
  return { inline_keyboard: buttons };
};

const startKeyboard = () => ({
  reply_markup: {
    keyboard: [
      [{ text: "🚕 Buyurtma berish" }],
      [{ text: "👤 Haydovchi bo‘limi" }]
    ],
    resize_keyboard: true,
    one_time_keyboard: true
  }
});

const backButton = () => ({
  reply_markup: {
    inline_keyboard: [[{ text: "🔙 Orqaga", callback_data: "back" }]]
  }
});

// Utility: Delete previous message
async function deleteMessage(chatId, messageId) {
  if (!messageId) return;
  try {
    await bot.deleteMessage(chatId, messageId);
  } catch (e) {
    // Ignore if message doesn't exist or can't be deleted
  }
}

// === BOT HANDLERS ===

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;

  // ❗ ENG MUHIM QATOR
  if (msg.chat.type !== 'private') {
    return bot.sendMessage(
      chatId,
      "📞 Ro‘yxatdan o‘tish uchun botga shaxsiy yozing 👉 @Buxoro_Nukus_Bot"
    );
  }

  await bot.sendMessage(chatId, "Iltimos, telefon raqamingizni ulashing:", {
    reply_markup: {
      keyboard: [[{ text: "📞 Raqamni yuborish", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  });
});


bot.on('contact', async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const contact = msg.contact;
  const username = msg.from.username || `user_${userId}`;

  if (contact.user_id !== userId) {
    return bot.sendMessage(chatId, "⚠️ Faqat o'zingizning raqamingizni yuboring.");
  }

  // Save or update user
  await User.findOneAndUpdate(
    { telegramId: userId },
    {
      telegramId: userId,
      username,
      phone: contact.phone_number
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  await bot.sendMessage(chatId, "✅ Siz muvaffaqiyatli ro'yxatdan o'tdingiz!", startKeyboard());
});

// Main menu handler (text buttons)
bot.on('message', async (msg) => {
  if (!msg.text || (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup')) return;

  const textLower = msg.text.toLowerCase();
  const keywords = [
    'taksi kerak', 'pochta bor', 'bormoqchiman',
    'taksi chaqir', 'yuk tashish', 'yuk bor',
    'taksi bormi', 'kishi bor', 'odam bor'
  ];

  if (!keywords.some(k => textLower.includes(k))) return;

  const userId = msg.from.id;
  const username = msg.from.username;
  const chatTitle = msg.chat.title || 'Nomaʼlum guruh';

  // ⏰ Sana
  const date = new Date(msg.date * 1000).toLocaleString('uz-UZ');

  // 🔗 User lichkasi
  const userLink = `tg://openmessage?user_id=${userId}`;

  // 🔗 Username
  const usernameText = username ? `@${username}` : '⭕️ username yo‘q';

  // 🔗 Xabarga o‘tish
  let messageLink = '❌ mavjud emas';
  if (msg.chat.username) {
    messageLink = `https://t.me/${msg.chat.username}/${msg.message_id}`;
  }

  const finalMessage = `
💬Text: ${msg.text}

👤ID: ${userId}
⏰Sana: ${date}

🔗Foydalanuvchi lichkasi:
meni bos (${userLink})

🔗Username: ${usernameText}
📞Foydalanuvchi raqami: ❕ruxsat yo‘q

🔗Guruh nomi: ${chatTitle}
✉️Xabarga o'tish:
meni bos (${messageLink})

🚕Klentni olgan bo‘lsangiz reaksiya ❤️ bosib keting!
  `;

  await bot.sendMessage(GROUP_ID, finalMessage, {
    disable_web_page_preview: true
  });

});


// Inline callback handler
bot.on('callback_query', async (callbackQuery) => {
  const msg = callbackQuery.message;
  const chatId = msg.chat.id;
  const userId = callbackQuery.from.id;
  const data = callbackQuery.data;

  if (data === 'back') {
    state.delete(userId);
    return bot.sendMessage(chatId, "Bosh menyu:", startKeyboard());
  }

  const userState = state.get(userId);

  // Handle region selection
  if (data.startsWith('region_')) {
    const region = data.replace('region_', '');
    if (!userState) return;

    if (userState.step === 'from') {
      userState.data.from = region;
      userState.step = 'to';
      await deleteMessage(chatId, msg.message_id);
      await bot.sendMessage(chatId, "📍 Qayerga borasiz?", {
        reply_markup: regionKeyboard()
      });
    } else if (userState.step === 'to') {
      userState.data.to = region;
      userState.step = 'passengers';
      await deleteMessage(chatId, msg.message_id);
      await bot.sendMessage(chatId, "👥 Necha kishi?", { reply_markup: backButton() });
    }
    return;
  }

  // Handle contact client button
  if (data.startsWith('contact_client_')) {
    const clientId = data.replace('contact_client_', '');
    const client = await User.findOne({ telegramId: Number(clientId) });
    const phone = client?.phone || 'Noma’lum';
    bot.answerCallbackQuery(callbackQuery.id, { text: `📞 Telefon: ${phone}`, show_alert: true });
    return;
  }

  // Handle contact order client button
  if (data.startsWith('contact_order_client_')) {
    const orderId = data.replace('contact_order_client_', '');
    const order = await Order.findById(orderId);
    const phone = order?.phone || 'Noma’lum';
    bot.answerCallbackQuery(callbackQuery.id, { text: `📞 Telefon: ${phone}`, show_alert: true });
    return;
  }

  // Handle "Take Order" button
  if (data.startsWith('takeorder_')) {
    const orderId = data.replace('takeorder_', '');
    const order = await Order.findById(orderId);
    if (!order) {
      return bot.answerCallbackQuery(callbackQuery.id, { text: "❌ Buyurtma topilmadi.", show_alert: true });
    }

    const driver = await User.findOne({ telegramId: userId });
    if (!driver) {
      return bot.answerCallbackQuery(callbackQuery.id, { text: "⚠️ Siz haydovchi emassiz. Avval /start bosib ro'yxatdan o'ting.", show_alert: true });
    }

    if (driver.balance < 5000) {
      return bot.answerCallbackQuery(callbackQuery.id, { text: "❌ Balansingiz yetarli emas. Minimum: 5000 so'm.", show_alert: true });
    }

    // Deduct balance
    driver.balance -= 5000;
    await driver.save();

    // Notify driver with full info in modal
    const fullInfo = `
✅ Buyurtma qabul qilindi!

📍 Qayerdan: ${order.from}
📍 Qayerga: ${order.to}
👥 Yo'lovchilar: ${order.passengers}
⏰ Vaqt: ${order.time}
📞 Telefon: ${order.phone}
👤 Mijoz: ${order.clientIdentifier.startsWith('user_') ? `tg://user?id=${order.clientIdentifier.replace('user_', '')}` : `https://t.me/${order.clientIdentifier}`}

💰 Sizning balansingiz: ${driver.balance} so'm
    `;

    bot.answerCallbackQuery(callbackQuery.id, { text: fullInfo, show_alert: true });

    // Add client contact button below accept button in group
    let mijozButton;
    if (order.clientUsername) {
      mijozButton = { text: "👤 Mijoz", url: `https://t.me/${order.clientUsername}` };
    } else {
      mijozButton = { text: "👤 Mijoz", callback_data: `contact_order_client_${order._id}` };
    }
    try {
      await bot.editMessageReplyMarkup({
        inline_keyboard: [
          [{ text: "✅ Qabul qilish (5000)", callback_data: `takeorder_${order._id}` }],
          [mijozButton]
        ]
      }, {
        chat_id: GROUP_ID,
        message_id: msg.message_id
      });
    } catch (e) {
      // Ignore if edit fails
    }
  }
});

// Handle free-text inputs (passengers, time, phone)
bot.on('message', async (msg) => {
  if (msg.text?.startsWith('/') || msg.contact || !msg.text) return;

  const userId = msg.from.id;
  const chatId = msg.chat.id;
  const userState = state.get(userId);

  if (!userState) return;

  const step = userState.step;
  const text = msg.text.trim();

  if (step === 'passengers') {
    userState.data.passengers = text;
    userState.step = 'time';
    await bot.sendMessage(chatId, "⏰ Qaysi vaqtda?", { reply_markup: backButton() });
    return;
  }

  if (step === 'time') {
    userState.data.time = text;
    userState.step = 'phone';
    await bot.sendMessage(chatId, "📞 Telefon raqam kiriting:", { reply_markup: backButton() });
    return;
  }

  if (step === 'phone') {
    userState.data.phone = text;
    const userData = await User.findOne({ telegramId: userId });

    // Create order
    const order = new Order({
      from: userState.data.from,
      to: userState.data.to,
      passengers: userState.data.passengers,
      time: userState.data.time,
      phone: userState.data.phone,
      clientIdentifier: userData?.username || `user_${userId}`
    });
    await order.save();

    // Send minimal info to group
    const minimalInfo = `
🚕 Yangi buyurtma!

📍 ${order.from} → ${order.to}
⏰ ${order.time}
    `;

    const groupMsg = await bot.sendMessage(GROUP_ID, minimalInfo, {
      reply_markup: {
        inline_keyboard: [[
          { text: "✅ Qabul qilish (5000)", callback_data: `takeorder_${order._id}` }
        ]]
      }
    });

    // Clean up
    state.delete(userId);
    await bot.sendMessage(chatId, "✅ Buyurtmangiz yuborildi! Haydovchilar tez orada aloqaga chiqadi.");
  }
});

// === ADMIN PANEL ===

bot.onText(/\/adminman/, async (msg) => {
  const userId = msg.from.id;
  if (!ADMIN_IDS.includes(userId)) {
    return bot.sendMessage(msg.chat.id, "🚫 Sizga ruxsat berilmagan.");
  }

  await bot.sendMessage(msg.chat.id, "🛠 Admin paneli:", {
    reply_markup: {
      inline_keyboard: [
        [{ text: "➕ Balans qo‘shish", callback_data: "admin_add" }],
        [{ text: "➖ Balans ayirish", callback_data: "admin_sub" }]
      ]
    }
  });
});

// Listen for admin balance commands in any message
bot.on('message', async (msg) => {
  const userId = msg.from.id;
  const text = msg.text?.trim();

  if (!text || !ADMIN_IDS.includes(userId)) return;

  // Format: @username amount
  const match = text.match(/^@(\S+)\s+(\d+)$/);
  if (!match) return;

  const targetUsername = match[1];
  const amount = parseInt(match[2], 10);

  if (isNaN(amount) || amount <= 0) return;

  // Find user by username
  const user = await User.findOne({ username: targetUsername });
  if (!user) {
    return bot.sendMessage(msg.chat.id, `❌ Foydalanuvchi @${targetUsername} topilmadi.`);
  }

  // Determine if it's add or subtract (based on last admin action or infer via context?)
  // Since we don't store admin action state, we infer from message content pattern
  // But per requirement: admin just sends "@user 10000" — we need a way to know add/sub
  // Workaround: admin must send exact format including + or -? But spec says no extra steps.
  // ⚠️ So we assume: ALL such messages are **ADD** unless prefaced with minus in amount? Not possible.
  // ✅ Clarification: per your spec → "Admin enters `@username amount`", and there are two buttons.
  // So we must store admin intent in state.

  // Let's fix: store admin mode in state
  const adminState = state.get(userId);
  if (!adminState || !['admin_add', 'admin_sub'].includes(adminState.step)) {
    return bot.sendMessage(msg.chat.id, "⚠️ Avval \"➕ Balans qo‘shish\" yoki \"➖ Balans ayirish\" tugmasini bosing.");
  }

  let newBalance;
  if (adminState.step === 'admin_add') {
    user.balance += amount;
    newBalance = user.balance;
  } else {
    user.balance = Math.max(0, user.balance - amount); // No negative balance
    newBalance = user.balance;
  }

  await user.save();
  state.delete(userId);

  bot.sendMessage(msg.chat.id, `✅ @${targetUsername} balansi yangilandi: ${newBalance} so'm`);
});

// Handle admin inline buttons
bot.on('callback_query', async (callbackQuery) => {
  const data = callbackQuery.data;
  const userId = callbackQuery.from.id;

  if (data === 'admin_add') {
    state.set(userId, { step: 'admin_add' });
    await bot.answerCallbackQuery(callbackQuery.id);
    await bot.sendMessage(callbackQuery.message.chat.id, "📤 `@username miqdor` ko'rinishida yuboring.\n(Misol: @ali123 10000)");
  } else if (data === 'admin_sub') {
    state.set(userId, { step: 'admin_sub' });
    await bot.answerCallbackQuery(callbackQuery.id);
    await bot.sendMessage(callbackQuery.message.chat.id, "📤 `@username miqdor` ko'rinishida yuboring.\n(Misol: @vali456 5000)");
  }
});

// Handle new members in groups where bot is admin
bot.on('new_chat_members', async (msg) => {
  const chatId = msg.chat.id;
  const newMembers = msg.new_chat_members;

  for (const member of newMembers) {
    if (member.is_bot) continue; // Skip bots

    const username = member.username || member.first_name || 'Foydalanuvchi';
    const welcomeMessage = `Assalomu alaykum @${username}! Guruhimizga xush kelibsiz. Test taksi chaqirish uchun botimizga o'ting.`;

    await bot.sendMessage(chatId, welcomeMessage, {
      reply_markup: {
        inline_keyboard: [[
          { text: "Botimizga o'tish", url: `https://t.me/${process.env.BOT_USERNAME}` }
        ]]
      }
    });
  }
});

// Forward messages with keywords from any group to main group
bot.on('message', async (msg) => {
  if (!msg.text || msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') return;

  const text = msg.text.toLowerCase();
  const keywords = ['taksi kerak', 'pochta bor',  'bormoqchiman', 'taksi chaqir', 'yuk tashish', 'yuk bor', 'pochta bor', 'taksi bormi', ' kishi bor', 'odam bor'];

  const hasKeyword = keywords.some(keyword => text.includes(keyword));
  if (!hasKeyword) return;

  const userId = msg.from.id;
  const displayName = msg.from.username ? `@${msg.from.username}` : `ID: ${userId}`;

  const forwardedMessage = `Klent Tushdi Shafyorlar 📨 Forwarded from ${displayName}:\n\n${msg.text}`;

  const buttonText = "Xabarga o'tish";
  const buttonUrl = `https://t.me/${msg.chat.username}/${msg.message_id}`;
  const replyMarkup = {
    inline_keyboard: [[
      { text: buttonText, url: buttonUrl }
    ]]
  };

  await bot.sendMessage(GROUP_ID, forwardedMessage, { reply_markup: replyMarkup });

  // Delete the original message from the group and send promotional message if bot is admin
  try {
    const botInfo = await bot.getMe();
    const member = await bot.getChatMember(msg.chat.id, botInfo.id);
    if (member.status === 'administrator') {
      await bot.deleteMessage(msg.chat.id, msg.message_id);
      // Send promotional message in the same group
      const promotionalMessage = `Yo‘lovchilar uchun taxi zakaz qilish👇👇👇`;
      const promoReplyMarkup = {
        inline_keyboard: [[
          { text: "Taksi zakaz qilish✅", url: `https://t.me/Buxoro_nukus_bot` }
        ]]
      };
      await bot.sendMessage(msg.chat.id, promotionalMessage, { reply_markup: promoReplyMarkup });
    }
  } catch (e) {
    // Ignore if can't check or delete
  }
});

console.log('🚀 Bot ishga tushdi...');