const { sendTelegram } = require('./telegram');

const chatId = process.argv[2];

if (!chatId) {
  console.error('Usage: node backend/test-telegram.js <chat_id>');
  process.exitCode = 1;
} else {
  sendTelegram(chatId, 'Test alert from the school management system.')
    .then(() => {
      console.log('Telegram test message sent successfully.');
    })
    .catch((error) => {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      const message = error && error.message ? error.message : 'Unknown error';
      const safeMessage = token ? message.split(token).join('[redacted]') : message;
      console.error(`Telegram test failed: ${safeMessage}`);
      process.exitCode = 1;
    });
}
