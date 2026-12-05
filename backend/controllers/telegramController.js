const crypto = require('crypto');
const pool = require('../config/db');

const TELEGRAM_LINK_CODE_TTL = '7 days';

async function getTelegramAccounts(req, res) {
  try {
    const result = await pool.query(
      `SELECT DISTINCT u.user_id, u.email, r.role_name AS role,
              EXISTS (
                SELECT 1
                FROM telegram_links tl
                WHERE tl.user_id = u.user_id
                  AND tl.role = r.role_name
                  AND tl.active = TRUE
              ) AS linked
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.user_id
       JOIN roles r ON r.role_id = ur.role_id
       WHERE r.role_name IN ('teacher', 'parent')
         AND NULLIF(TRIM(u.email), '') IS NOT NULL
       ORDER BY r.role_name, u.user_id`
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('getTelegramAccounts error:', error.message);
    return res.status(500).json({ error: 'Failed to fetch Telegram account status' });
  }
}

async function createTelegramLink(req, res) {
  const userId = Number(req.params.userId);
  if (!Number.isSafeInteger(userId) || userId < 1 || userId > 2147483647) {
    return res.status(400).json({ error: 'A valid user ID is required' });
  }

  const role = String((req.body && req.body.role) || '').trim().toLowerCase();
  if (!role) {
    return res.status(400).json({ error: 'A role is required' });
  }

  const botUsername = String(process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) {
    return res.status(503).json({ error: 'Telegram bot username is not configured correctly' });
  }

  try {
    const userResult = await pool.query(
      `SELECT u.user_id,
              EXISTS (
                SELECT 1
                FROM user_roles ur
                JOIN roles r ON r.role_id = ur.role_id
                WHERE ur.user_id = u.user_id AND r.role_name = $2
              ) AS has_role
       FROM users u
       WHERE u.user_id = $1`,
      [userId, role]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (!userResult.rows[0].has_role) {
      return res.status(400).json({ error: 'The user does not have the requested role' });
    }

    const code = crypto.randomBytes(32).toString('base64url');
    const codeResult = await pool.query(
      `INSERT INTO telegram_link_codes (code, user_id, role, expires_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP + $4::interval)
       RETURNING expires_at`,
      [code, userId, role, TELEGRAM_LINK_CODE_TTL]
    );

    return res.status(201).json({
      deepLink: `https://t.me/${botUsername}?start=${code}`,
      expiresAt: codeResult.rows[0].expires_at,
    });
  } catch (error) {
    console.error('createTelegramLink error:', error.message);
    return res.status(500).json({ error: 'Failed to create Telegram link' });
  }
}

module.exports = { getTelegramAccounts, createTelegramLink };
