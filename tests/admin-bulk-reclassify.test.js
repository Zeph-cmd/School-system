const assert = require('assert');
const path = require('path');

process.env.JWT_SECRET = 'test-secret-for-bulk-reclassification';

let state;
const poolPath = path.resolve(__dirname, '../backend/config/db.js');
const poolMock = {
  query: async (sql, params = []) => {
    if (sql.includes("setting_key = 'current_academic_year'")) {
      return { rows: [{ setting_value: '2026/2027' }] };
    }
    if (sql.includes("setting_key = 'current_term'")) {
      return { rows: [{ setting_value: state.currentTerm }] };
    }
    return { rows: [] };
  },
  connect: async () => ({
    query: async (sql, params = []) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        state.transactions.push(sql);
        return { rows: [] };
      }
      if (sql.includes('FROM classes') && sql.includes('ANY($1::int[])')) {
        return {
          rows: state.classes.filter((item) => params[0].includes(item.class_id)),
        };
      }
      if (sql.includes('FROM enrollments e') && sql.includes('FOR UPDATE OF s')) {
        return {
          rows: state.enrollments.filter((item) =>
            item.class_id === params[0]
            && item.academic_year === params[1]
            && (params[2] === undefined || (item.term || 'Term 1') === params[2])
            && item.status === 'active'
          ),
        };
      }
      if (sql.includes('FROM enrollments') && sql.includes('ORDER BY student_id')) {
        return {
          rows: state.enrollments
            .filter((item) =>
              item.class_id === params[0]
              && item.academic_year === params[1]
              && (params[2] === undefined || (item.term || 'Term 1') === params[2])
              && item.status === 'active'
            )
            .map((item) => ({ student_id: item.student_id })),
        };
      }
      if (sql.includes('SELECT student_id FROM students')) return { rows: [{ student_id: params[0] }] };
      if (sql.includes('SELECT enrollment_id FROM enrollments WHERE student_id')) {
        return {
          rows: state.enrollments
            .filter((item) => item.student_id === params[0] && item.status === 'active')
            .map((item) => ({ enrollment_id: item.enrollment_id })),
        };
      }
      if (sql.includes("UPDATE enrollments SET status = 'completed'")) {
        const enrollment = state.enrollments.find((item) => item.enrollment_id === params[0]);
        if (enrollment) enrollment.status = 'completed';
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO enrollments')) {
        const enrollment = {
          enrollment_id: state.nextEnrollmentId++,
          student_id: params[0],
          class_id: params[1],
          academic_year: params[2],
          term: params[3],
          status: 'active',
        };
        state.enrollments.push(enrollment);
        return { rows: [enrollment] };
      }
      if (sql.includes('SELECT term, billing_cycle, billing_period, amount_due')) return { rows: [] };
      return { rows: [] };
    },
    release() {},
  }),
};

require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: poolMock,
};

const { bulkReclassifyClass } = require('../backend/controllers/adminController');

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

function resetState(currentTerm) {
  state = {
    currentTerm,
    classes: [
      { class_id: 2, class_name: 'Primary 4', status: 'active' },
      { class_id: 5, class_name: 'Primary 5', status: 'active' },
    ],
    enrollments: [
      { enrollment_id: 41, student_id: 1, class_id: 2, academic_year: '2026/2027', term: currentTerm, status: 'active' },
      { enrollment_id: 42, student_id: 2, class_id: 2, academic_year: '2026/2027', term: currentTerm, status: 'active' },
    ],
    nextEnrollmentId: 50,
    transactions: [],
    auditEntries: [],
  };
}

async function testClassAdvancesToNextTerm() {
  resetState('Term 1');
  const res = createResponse();
  await bulkReclassifyClass({
    body: {
      action: 'next_term',
      source_class_id: 2,
      destination_class_id: 2,
      student_ids: [1, 2],
      expected_student_ids: [1, 2],
    },
    audit: async (...entry) => state.auditEntries.push(entry),
  }, res);

  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.term, 'Term 2');
  assert.strictEqual(state.enrollments.filter((item) => item.status === 'active').length, 2);
  assert.ok(state.enrollments.filter((item) => item.status === 'active').every((item) => item.class_id === 2 && item.term === 'Term 2'));
  assert.deepStrictEqual(state.transactions, ['BEGIN', 'COMMIT']);
}

async function testYearPromotionAllowsExcludingStudents() {
  resetState('Term 3');
  state.enrollments.forEach((item) => { item.term = 'Term 2'; });
  const res = createResponse();
  await bulkReclassifyClass({
    body: {
      action: 'next_year',
      source_class_id: 2,
      destination_class_id: 5,
      student_ids: [1],
      expected_student_ids: [1, 2],
    },
    audit: async (...entry) => state.auditEntries.push(entry),
  }, res);

  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.academic_year, '2027/2028');
  assert.strictEqual(res.body.term, 'Term 1');
  assert.strictEqual(res.body.excluded_count, 1);
  const moved = state.enrollments.find((item) => item.student_id === 1 && item.status === 'active');
  const unchanged = state.enrollments.find((item) => item.student_id === 2 && item.status === 'active');
  assert.strictEqual(moved.class_id, 5);
  assert.strictEqual(moved.academic_year, '2027/2028');
  assert.strictEqual(unchanged.academic_year, '2026/2027');
  assert.deepStrictEqual(state.transactions, ['BEGIN', 'COMMIT']);
}

async function testTermThreeCannotAdvanceWithinSameYear() {
  resetState('Term 3');
  const res = createResponse();
  await bulkReclassifyClass({
    body: {
      action: 'next_term',
      source_class_id: 2,
      student_ids: [1, 2],
      expected_student_ids: [1, 2],
    },
    audit: async (...entry) => state.auditEntries.push(entry),
  }, res);

  assert.strictEqual(res.statusCode, 400);
  assert.match(res.body.error, /final term/i);
  assert.deepStrictEqual(state.transactions, []);
}

async function run() {
  await testClassAdvancesToNextTerm();
  await testYearPromotionAllowsExcludingStudents();
  await testTermThreeCannotAdvanceWithinSameYear();
  console.log('Admin bulk reclassification tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
