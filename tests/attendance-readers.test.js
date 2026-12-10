const assert = require('assert');
const path = require('path');

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
let queryCalls;
let authorized = true;
const pool = {
  query: async (sql, params) => {
    queryCalls.push({ sql, params });
    if (sql.includes('SELECT 1 FROM parent_student')) {
      return { rows: authorized ? [{ '?column?': 1 }] : [] };
    }
    return { rows: [{ attendance_id: 7, status: 'present' }] };
  },
};

require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: pool,
};

const { getChildAttendance } = require('../backend/controllers/parentController');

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

async function testFiltersOnlyAuthorizedSavedAttendance() {
  queryCalls = [];
  authorized = true;
  const res = createResponse();
  await getChildAttendance({
    user: { user_id: 30 },
    query: { student_id: '12', academic_year: '2026/2027', term: 'Term 1' },
  }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(queryCalls.length, 2);
  assert.deepStrictEqual(queryCalls[1].params, ['12', '2026/2027', 'Term 1']);
  assert.match(queryCalls[1].sql, /JOIN attendance_sessions ats/);
  assert.match(queryCalls[1].sql, /ats\.status = 'saved'/);
  assert.match(queryCalls[1].sql, /COALESCE\(e\.term, 'Term 1'\) = \$3/);
}

async function testRejectsUnlinkedStudent() {
  queryCalls = [];
  authorized = false;
  const res = createResponse();
  await getChildAttendance({
    user: { user_id: 30 },
    query: { student_id: '12' },
  }, res);

  assert.strictEqual(res.statusCode, 403);
  assert.strictEqual(queryCalls.length, 1);
}

async function run() {
  await testFiltersOnlyAuthorizedSavedAttendance();
  await testRejectsUnlinkedStudent();
  console.log('Attendance reader tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
