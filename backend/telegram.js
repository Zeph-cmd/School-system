const pool = require('./config/db');

function getSafeErrorMessage(error) {
  const message = error && error.message ? error.message : 'Unknown error';
  const token = process.env.TELEGRAM_BOT_TOKEN;
  return token ? message.split(token).join('[redacted]') : message;
}

async function sendTelegram(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  }

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const result = await response.json();

  if (result.ok === false) {
    const description = String(result.description || 'Unknown Telegram API error');
    const safeDescription = description.split(token).join('[redacted]');
    const error = new Error(`Telegram sendMessage failed: ${safeDescription}`);
    error.telegramErrorCode = result.error_code;
    error.telegramDescription = safeDescription;
    throw error;
  }

  return result;
}

async function notifyUser(userId, text) {
  if (userId === undefined || userId === null) {
    throw new Error('A user ID is required to send a Telegram alert');
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Telegram alert text must not be empty');
  }

  const linkResult = await pool.query(
    `SELECT DISTINCT chat_id
     FROM telegram_links
     WHERE user_id = $1 AND active = TRUE
     ORDER BY chat_id`,
    [userId]
  );
  if (linkResult.rows.length === 0) {
    throw new Error('No active Telegram link found for this user');
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const link of linkResult.rows) {
    const chatId = String(link.chat_id);
    let sendError = null;

    try {
      await sendTelegram(chatId, text);
    } catch (error) {
      sendError = error;
    }

    const status = sendError ? 'failed' : 'sent';
    const errorMessage = sendError ? getSafeErrorMessage(sendError) : null;
    await pool.query(
      `INSERT INTO telegram_alerts_log (user_id, chat_id, message, status, error)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, chatId, text, status, errorMessage]
    );

    if (!sendError) {
      sentCount += 1;
      continue;
    }

    failedCount += 1;
    const telegramDescription = String(sendError.telegramDescription || sendError.message || '');
    if (Number(sendError.telegramErrorCode) === 403 && /bot was blocked by the user/i.test(telegramDescription)) {
      await pool.query(
        `UPDATE telegram_links
         SET active = FALSE
         WHERE user_id = $1 AND chat_id = $2 AND active = TRUE`,
        [userId, chatId]
      );
    }
  }

  if (failedCount > 0) {
    throw new Error(`Telegram alert failed for ${failedCount} active chat${failedCount === 1 ? '' : 's'}`);
  }

  return { sent: sentCount };
}

module.exports = { sendTelegram, notifyUser };
