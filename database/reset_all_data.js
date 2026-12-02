require('dotenv').config();
const pool = require('../backend/config/db');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');
const { FRESH_CREDENTIALS } = require('./seed');

// Explicit School-OS table allowlist (mirror of database/init.sql).
// ONLY these tables are ever truncated. This project shares the Supabase
// database with another app (Smart Jotter) whose tables live in the same
// 'public' schema -- dynamic discovery ("SELECT * FROM pg_tables") is what
// wiped them once. Never replace this allowlist with dynamic discovery.
// If init.sql gains a new table, add it here too.
const SCHOOL_OS_TABLES = [
  'roles',
  'users',
  'user_roles',
  'registration_requests',
  'system_settings',
  'students',
  'teachers',
  'parents',
  'classes',
  'subjects',
  'enrollments',
  'attendance',
  'fees',
  'class_tuition_templates',
  'grades',
  'grade_change_requests',
  'results',
  'parent_student',
  'teaching_assignments',
  'messages',
  'homework',
  'deleted_homework',
  'admin_ip_registry',
  'admin_device_registry',
  'ai_usage',
  'audit_logs',
  'email_logs',
];

async function resetAll() {
  const client = await pool.connect();
  try {
    const existingRes = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    const existing = new Set(existingRes.rows.map((r) => r.tablename));

    const toTruncate = SCHOOL_OS_TABLES.filter((table) => existing.has(table));
    if (toTruncate.length === 0) throw new Error('No School-OS tables found in public');
    await client.query('BEGIN');
    try {
      const tables = toTruncate.map((table) => `"public"."${table}"`).join(', ');
      await client.query(`LOCK TABLE ${tables} IN ACCESS EXCLUSIVE MODE`);
      const snapshot = { created_at: new Date().toISOString(), tables: {} };
      for (const table of toTruncate) {
        const rows = await client.query(`SELECT * FROM "public"."${table}"`);
        snapshot.tables[table] = rows.rows;
      }
      const backupDirectory = path.join(__dirname, 'backups');
      fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
      const backupFile = path.join(backupDirectory, `school-os-${Date.now()}.json`);
      fs.writeFileSync(backupFile, JSON.stringify(snapshot), { flag: 'wx', mode: 0o600, flush: true });
      const verifiedBackup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      for (const table of toTruncate) {
        if (!Array.isArray(verifiedBackup.tables[table]) || verifiedBackup.tables[table].length !== snapshot.tables[table].length) {
          throw new Error(`Backup verification failed for ${table}`);
        }
      }
      await client.query(`TRUNCATE TABLE ${tables} RESTART IDENTITY RESTRICT`);
      await client.query(`INSERT INTO public.roles (role_name, description) VALUES
        ('admin', 'Full system access'),
        ('teacher', 'Teaching and grading access'),
        ('parent', 'Read-only access to children data'),
        ('student', 'Student account')`);
      const passwordHash = await bcrypt.hash(FRESH_CREDENTIALS.adminPassword, 10);
      const admin = await client.query(
        `INSERT INTO public.users (username, password_hash, email, phone, status)
         VALUES ('admin', $1, 'admin@school.com', '0700000001', 'approved') RETURNING user_id`,
        [passwordHash]
      );
      await client.query(
        `INSERT INTO public.user_roles (user_id, role_id)
         SELECT $1, role_id FROM public.roles WHERE role_name = 'admin'`,
        [admin.rows[0].user_id]
      );
      await client.query(`INSERT INTO public.system_settings (setting_key, setting_value)
        VALUES ('admin_recovery_email', 'admin@school.com'), ('grade_edit_enabled', 'false')`);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
    console.log(`School-OS tables truncated: ${toTruncate.length}/${SCHOOL_OS_TABLES.length}`);

    // Visibility (never destructive): report foreign tables so drift is obvious
    const foreign = [...existing].filter((t) => !SCHOOL_OS_TABLES.includes(t));
    if (foreign.length > 0) {
      console.log(`Foreign tables left untouched (not School-OS): ${foreign.join(', ')}`);
    }

    // Visibility: allowlist entries missing from the database
    const missing = SCHOOL_OS_TABLES.filter((t) => !existing.has(t));
    if (missing.length > 0) {
      console.log(`Allowlist entries not present in database: ${missing.join(', ')}`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

resetAll().catch((err) => {
  console.error('Reset failed:', err);
  process.exit(1);
});
