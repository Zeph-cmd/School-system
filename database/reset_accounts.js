require('dotenv').config();
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pool = require('../backend/config/db');

const CONFIRMATION_FLAG = '--confirm-all-account-reset';
const CREDENTIAL_FILE_PREFIX = 'test-account-credentials';

function generatePassword() {
  return crypto.randomBytes(18).toString('base64url');
}

async function tableExists(client, tableName) {
  const result = await client.query('SELECT to_regclass($1) IS NOT NULL AS exists', [`public.${tableName}`]);
  return result.rows[0].exists;
}

async function updateIfTableExists(client, tableName, sql) {
  if (await tableExists(client, tableName)) {
    await client.query(sql);
  }
}

async function insertApprovedUser(client, { username, passwordHash, email, phone, roleId }) {
  const inserted = await client.query(
    `INSERT INTO users (username, password_hash, email, phone, status)
     VALUES ($1, $2, $3, $4, 'approved')
     RETURNING user_id`,
    [username, passwordHash, email || null, phone || null]
  );
  await client.query(
    'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
    [inserted.rows[0].user_id, roleId]
  );
  return inserted.rows[0].user_id;
}

async function resetAccounts({ dryRun = false } = {}) {
  if (!dryRun && !process.argv.includes(CONFIRMATION_FLAG)) {
    throw new Error(`Refusing to reset accounts without ${CONFIRMATION_FLAG}`);
  }

  const credentials = {
    admin: { username: 'admin', password: generatePassword() },
    teacher: { username: 'teacher1', password: generatePassword() },
    parent: { username: 'parent1', password: generatePassword() },
  };
  const passwordHashes = {};
  for (const [role, account] of Object.entries(credentials)) {
    passwordHashes[role] = await bcrypt.hash(account.password, 12);
  }
  const archivedPasswordHash = await bcrypt.hash(generatePassword(), 12);

  const client = await pool.connect();
  let transactionStarted = false;
  let credentialFile = null;
  let credentialFileCreated = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('LOCK TABLE users, user_roles, registration_requests IN ACCESS EXCLUSIVE MODE');

    const requiredTables = [
      'users', 'user_roles', 'roles', 'registration_requests',
      'teachers', 'parents', 'parent_student', 'students', 'system_settings',
    ];
    for (const tableName of requiredTables) {
      if (!(await tableExists(client, tableName))) {
        throw new Error(`Required School-OS table is missing: ${tableName}`);
      }
    }

    const teacherProfile = await client.query(
      `SELECT email, phone
       FROM teachers
       WHERE status = 'active' AND NULLIF(TRIM(email), '') IS NOT NULL
       ORDER BY teacher_id
       LIMIT 1`
    );
    if (teacherProfile.rows.length === 0) {
      throw new Error('Cannot seed the teacher test account: no active teacher profile has an email address');
    }

    const parentProfile = await client.query(
      `SELECT p.email, p.phone
       FROM parents p
       JOIN parent_student ps ON ps.parent_id = p.parent_id
       JOIN students s ON s.student_id = ps.student_id
       WHERE p.status = 'active'
         AND s.status = 'active'
         AND NULLIF(TRIM(p.email), '') IS NOT NULL
       ORDER BY p.parent_id
       LIMIT 1`
    );
    if (parentProfile.rows.length === 0) {
      throw new Error('Cannot seed the parent test account: no active parent with an active linked student has an email address');
    }

    const adminProfile = await client.query(
      `SELECT email, phone
       FROM users
       WHERE LOWER(username) = 'admin'
       ORDER BY user_id
       LIMIT 1`
    );
    const recoveryEmail = await client.query(
      `SELECT setting_value
       FROM system_settings
       WHERE setting_key = 'admin_recovery_email'
       LIMIT 1`
    );
    const adminEmail = adminProfile.rows[0]?.email || recoveryEmail.rows[0]?.setting_value || null;
    const adminPhone = adminProfile.rows[0]?.phone || null;

    const emailLogUserIds = await tableExists(client, 'email_logs')
      ? await client.query('SELECT DISTINCT sent_by_admin AS user_id FROM email_logs')
      : { rows: [] };
    const archivedUserIds = emailLogUserIds.rows.map((row) => row.user_id);

    await updateIfTableExists(client, 'system_settings', 'UPDATE system_settings SET updated_by = NULL');
    await updateIfTableExists(client, 'class_tuition_templates', 'UPDATE class_tuition_templates SET created_by = NULL');
    await updateIfTableExists(client, 'grade_change_requests', 'UPDATE grade_change_requests SET requested_by = NULL, reviewed_by = NULL');
    await updateIfTableExists(client, 'messages', 'UPDATE messages SET sender_id = NULL, recipient_id = NULL');
    await updateIfTableExists(client, 'deleted_homework', 'UPDATE deleted_homework SET deleted_by_user_id = NULL');
    await updateIfTableExists(client, 'admin_ip_registry', 'UPDATE admin_ip_registry SET created_by_user_id = NULL');
    await updateIfTableExists(client, 'admin_device_registry', 'UPDATE admin_device_registry SET created_by_user_id = NULL');
    await updateIfTableExists(client, 'audit_logs', 'UPDATE audit_logs SET user_id = NULL');
    await updateIfTableExists(client, 'ai_usage', 'DELETE FROM ai_usage');
    await updateIfTableExists(client, 'telegram_links', 'DELETE FROM telegram_links');
    await updateIfTableExists(client, 'telegram_link_codes', 'DELETE FROM telegram_link_codes');
    await updateIfTableExists(client, 'telegram_alerts_log', 'DELETE FROM telegram_alerts_log');

    await client.query('DELETE FROM registration_requests');
    await client.query('DELETE FROM user_roles');

    if (archivedUserIds.length > 0) {
      await client.query(
        `UPDATE users
         SET username = 'archived-account-' || user_id::text || '-' || SUBSTRING(MD5(RANDOM()::text), 1, 8),
             password_hash = $1,
             email = NULL,
             phone = NULL,
             status = 'terminated'
         WHERE user_id = ANY($2::int[])`,
        [archivedPasswordHash, archivedUserIds]
      );
      await client.query('DELETE FROM users WHERE NOT (user_id = ANY($1::int[]))', [archivedUserIds]);
    } else {
      await client.query('DELETE FROM users');
    }

    await client.query(
      `INSERT INTO roles (role_name, description) VALUES
        ('admin', 'Full system access'),
        ('teacher', 'Teaching and grading access'),
        ('parent', 'Read-only access to children data')
       ON CONFLICT (role_name) DO NOTHING`
    );
    const roleResult = await client.query(
      `SELECT role_name, role_id
       FROM roles
       WHERE role_name = ANY($1::text[])`,
      [['admin', 'teacher', 'parent']]
    );
    const roleIds = Object.fromEntries(roleResult.rows.map((row) => [row.role_name, row.role_id]));
    for (const role of ['admin', 'teacher', 'parent']) {
      if (!roleIds[role]) {
        throw new Error(`Required role is missing: ${role}`);
      }
    }

    await insertApprovedUser(client, {
      ...credentials.admin,
      passwordHash: passwordHashes.admin,
      email: adminEmail,
      phone: adminPhone,
      roleId: roleIds.admin,
    });
    await insertApprovedUser(client, {
      ...credentials.teacher,
      passwordHash: passwordHashes.teacher,
      email: teacherProfile.rows[0].email,
      phone: teacherProfile.rows[0].phone,
      roleId: roleIds.teacher,
    });
    await insertApprovedUser(client, {
      ...credentials.parent,
      passwordHash: passwordHashes.parent,
      email: parentProfile.rows[0].email,
      phone: parentProfile.rows[0].phone,
      roleId: roleIds.parent,
    });

    const verification = await client.query(
      `SELECT u.username, u.status, r.role_name
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.user_id
       JOIN roles r ON r.role_id = ur.role_id
       WHERE u.username = ANY($1::text[])
       ORDER BY u.username`,
      [['admin', 'teacher1', 'parent1']]
    );
    if (verification.rows.length !== 3 || verification.rows.some((row) => row.status !== 'approved')) {
      throw new Error('Account verification failed; expected approved admin, teacher, and parent test accounts');
    }
    for (const role of ['admin', 'teacher', 'parent']) {
      const verifiedHash = await client.query('SELECT password_hash FROM users WHERE username = $1', [credentials[role].username]);
      if (!(await bcrypt.compare(credentials[role].password, verifiedHash.rows[0].password_hash))) {
        throw new Error(`Password verification failed for the ${role} test account`);
      }
    }

    if (dryRun) {
      await client.query('ROLLBACK');
      transactionStarted = false;
      return { dryRun: true, accounts: verification.rows };
    }

    const timestamp = new Date().toISOString().replace(/[-:.]/g, '').replace('T', '-').replace('Z', '');
    credentialFile = path.join(__dirname, `${CREDENTIAL_FILE_PREFIX}-${timestamp}.txt`);
    const credentialLines = [
      'School-OS test login credentials',
      'Keep this file private and do not commit it.',
      ...Object.entries(credentials).flatMap(([role, account]) => [
        `${role}: username=${account.username}`,
        `${role}: password=${account.password}`,
      ]),
      '',
    ];
    fs.writeFileSync(credentialFile, credentialLines.join('\n'), { flag: 'wx', mode: 0o600 });
    credentialFileCreated = true;

    await client.query('COMMIT');
    transactionStarted = false;
    return { dryRun: false, credentialFile, credentials };
  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }
    if (credentialFileCreated && credentialFile && fs.existsSync(credentialFile)) {
      fs.unlinkSync(credentialFile);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  try {
    const result = await resetAccounts({ dryRun });
    if (result.dryRun) {
      console.log('Dry run passed. No database changes were committed.');
      console.log(`Verified accounts: ${result.accounts.map((account) => `${account.role_name}:${account.username}`).join(', ')}`);
      return;
    }

    console.log('Account reset completed; school records were preserved.');
    console.log(`Credentials saved to ${result.credentialFile}`);
    for (const [role, account] of Object.entries(result.credentials)) {
      console.log(`${role}: username=${account.username} password=${account.password}`);
    }
  } catch (error) {
    console.error(`Account reset failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main();
}

module.exports = { generatePassword, resetAccounts };
