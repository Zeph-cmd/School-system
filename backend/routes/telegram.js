const express = require('express');
const pool = require('../config/db');
const { sendTelegram } = require('../telegram');

const router = express.Router();
const SCHOOL_APP_REPLY = 'Please use the school app to chat.';
const LINK_CONFIRMATION = 'Telegram alerts are now linked.';

function getSafeErrorMessage(error) {
  const message = error && error.message ? error.message : 'Unknown error';
  const token = process.env.TELEGRAM_BOT_TOKEN;
  return token ? message.split(token).join('[redacted]') : message;
}

async function linkChat(code, chatId) {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const codeResult = await client.query(
      `SELECT user_id, role
       FROM telegram_link_codes
       WHERE code = $1 AND used = FALSE AND expires_at > clock_timestamp()
       FOR UPDATE`,
      [code]
    );
    const linkCode = codeResult.rows[0];

    if (!linkCode) {
      await client.query('ROLLBACK');
      transactionStarted = false;
      await sendTelegram(chatId, SCHOOL_APP_REPLY);
      return;
    }

    await client.query(
      `INSERT INTO telegram_links (user_id, role, chat_id, active)
       VALUES ($1, $2, $3, TRUE)`,
      [linkCode.user_id, linkCode.role, String(chatId)]
    );
    await client.query(
      'UPDATE telegram_link_codes SET used = TRUE WHERE code = $1',
      [code]
    );
    await client.query('COMMIT');
    transactionStarted = false;

    await sendTelegram(chatId, LINK_CONFIRMATION);
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Telegram link transaction rollback failed:', getSafeErrorMessage(rollbackError));
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function handleUpdate(update) {
  const message = update && update.message;
  const chatId = message && message.chat && message.chat.id;
  if (chatId === undefined || chatId === null) {
    return;
  }

  const match = typeof message.text === 'string'
    ? message.text.trim().match(/^\/start\s+(\S+)$/)
    : null;

  if (match) {
    await linkChat(match[1], chatId);
    return;
  }

  await sendTelegram(chatId, SCHOOL_APP_REPLY);
}

router.post('/webhook', (req, res) => {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!webhookSecret || req.get('X-Telegram-Bot-Api-Secret-Token') !== webhookSecret) {
    return res.sendStatus(200);
  }

  const update = req.body;
  res.sendStatus(200);

  setImmediate(() => {
    handleUpdate(update).catch((error) => {
      console.error('Telegram webhook processing failed:', getSafeErrorMessage(error));
    });
  });
});

module.exports = router;
