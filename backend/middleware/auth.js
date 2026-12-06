const jwt = require('jsonwebtoken');
const pool = require('../config/db');

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  if (!decoded.user_id) {
    return res.status(401).json({ error: 'Please sign in again' });
  }

  try {
    const result = await pool.query(
      `SELECT u.user_id, u.username, u.status,
              EXISTS (SELECT 1 FROM users other WHERE other.user_id <> u.user_id AND other.status = 'approved'
                      AND u.email IS NOT NULL AND LOWER(TRIM(other.email)) = LOWER(TRIM(u.email))) AS duplicate_email,
              (SELECT COUNT(*) FROM teachers t WHERE u.email IS NOT NULL AND LOWER(TRIM(t.email)) = LOWER(TRIM(u.email))) AS teacher_profiles,
              (SELECT COUNT(*) FROM parents p WHERE u.email IS NOT NULL AND LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))) AS parent_profiles,
              COALESCE(array_agg(r.role_name) FILTER (WHERE r.role_name IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.user_id
       LEFT JOIN roles r ON r.role_id = ur.role_id
       WHERE u.user_id = $1
       GROUP BY u.user_id`,
      [decoded.user_id]
    );
    const user = result.rows[0];
    if (!user || user.status !== 'approved') {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    if (!user.roles.includes('admin') && (user.duplicate_email ||
        (user.roles.includes('teacher') && Number(user.teacher_profiles) > 1) ||
        (user.roles.includes('parent') && Number(user.parent_profiles) > 1))) {
      return res.status(403).json({ error: 'Account details need verification. Contact the school administrator.' });
    }
    req.user = { user_id: user.user_id, username: user.username, roles: user.roles };
    next();
  } catch (err) {
    return res.status(503).json({ error: 'Authentication temporarily unavailable' });
  }
}

module.exports = authenticate;
