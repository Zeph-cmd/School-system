const assert = require('assert');
const bcrypt = require('bcrypt');
const path = require('path');

process.env.JWT_SECRET = 'test-secret-for-auth-password-tests';

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
const calls = [];
let currentUser = null;
let createdPasswordHash = null;
let registrationTest = false;
require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: {
    query: async (sql, params = []) => {
      calls.push({ sql, params });
      if (sql.includes('SELECT user_id, username, email, password_hash, status FROM users')) {
        if (registrationTest) return { rows: [] };
        return { rows: currentUser ? [currentUser] : [] };
      }
      if (sql.includes('SELECT r.role_name FROM roles')) {
        return { rows: [{ role_name: 'teacher' }] };
      }
      if (sql.includes('SELECT user_id, username, email, password_hash, status FROM users WHERE username')) {
        return { rows: [] };
      }
      if (sql.includes('FROM teachers') && sql.includes('employee_number')) {
        return { rows: [{ teacher_id: 8 }] };
      }
      return { rows: [] };
    },
    connect: async () => ({
      query: async (sql, params = []) => {
        calls.push({ sql, params });
        if (sql.includes('INSERT INTO users')) {
          createdPasswordHash = params[1];
          return { rows: [{ user_id: 17 }] };
        }
        if (sql.includes('SELECT role_id FROM roles')) {
          return { rows: [{ role_id: 2 }] };
        }
        if (sql.includes('INSERT INTO registration_requests')) {
          return { rows: [{ request_id: 21, status: 'pending' }] };
        }
        return { rows: [] };
      },
      release() {},
    }),
  },
};

const { adminForgotPassword, login, register } = require('../backend/controllers/authController');

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function testPasswordLogin() {
  currentUser = {
    user_id: 7,
    username: 'teacher.test',
    email: 'teacher@example.test',
    password_hash: await bcrypt.hash('correct horse battery staple', 4),
    status: 'approved',
  };
  calls.length = 0;

  let res = createResponse();
  await login({ body: { username: 'teacher.test', role: 'teacher', password: 'correct horse battery staple' } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.token);
  assert.ok(!calls.some(({ sql }) => /email\s*=\s*\$/.test(sql)));

  res = createResponse();
  await login({ body: { username: 'teacher.test', role: 'teacher', password: 'incorrect password' } }, res);
  assert.strictEqual(res.statusCode, 401);

  res = createResponse();
  await login({ body: { username: 'teacher.test', role: 'teacher', email: 'teacher@example.test' } }, res);
  assert.strictEqual(res.statusCode, 400);
}

async function testRegistrationRequiresAndHashesPassword() {
  calls.length = 0;
  registrationTest = true;
  let res = createResponse();
  await register({ body: { username: 'teacher.test', role: 'teacher' } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.ok(!calls.some(({ sql }) => sql.includes('INSERT INTO users')));

  res = createResponse();
  await register({
    body: {
      username: 'teacher.test',
      role: 'teacher',
      password: 'a long test password',
      email: 'teacher@example.test',
      phone: '5550100',
      first_name: 'Test',
      last_name: 'Teacher',
      employee_number: 'T-8',
    },
  }, res);
  assert.strictEqual(res.statusCode, 201);
  assert.notStrictEqual(createdPasswordHash, 'a long test password');
  assert.ok(await bcrypt.compare('a long test password', createdPasswordHash));
  registrationTest = false;
}

async function testAdminPasswordResetRequiresTwelveCharacters() {
  let res = createResponse();
  calls.length = 0;
  await adminForgotPassword({ body: { email: 'admin@example.test', new_password: 'short!' } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(calls.length, 0);

  res = createResponse();
  await adminForgotPassword({ body: { email: 'admin@example.test', new_password: 'Abcdefgh12!x' } }, res);
  assert.strictEqual(res.statusCode, 403);
}

async function run() {
  await testPasswordLogin();
  await testRegistrationRequiresAndHashesPassword();
  await testAdminPasswordResetRequiresTwelveCharacters();
  console.log('Auth password tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
