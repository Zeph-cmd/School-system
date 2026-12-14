const assert = require('assert');
const path = require('path');

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
let queryCalls;
const pool = {
  query: async (sql, params = []) => {
    queryCalls.push({ sql, params });
    if (sql.includes('CREATE TABLE IF NOT EXISTS class_tuition_templates')) return { rows: [] };
    if (sql.includes('ALTER TABLE fees ADD COLUMN IF NOT EXISTS')) return { rows: [] };
    if (sql.includes("UPDATE fees SET fee_type = 'general'")) return { rows: [] };
    if (sql.includes('FROM students WHERE 1=1')) {
      return { rows: [{
        student_id: 17,
        admission_number: 'ADM-17',
        first_name: 'Student',
        last_name: 'Example',
        status: 'active',
      }] };
    }
    if (sql.includes('FROM parents p')) return { rows: [] };
    if (sql.includes('FROM enrollments e') && sql.includes('enrollment_date')) {
      return { rows: [{
        enrollment_id: 4,
        academic_year: '2026/2027',
        term: 'Term 2',
        status: 'active',
        enrollment_date: '2026-09-01',
        class_name: 'Primary 2',
      }] };
    }
    if (sql.includes('FROM fees f')) {
      return { rows: [{ fee_id: 12, amount_due: '100', amount_paid: '50', term: 'Term 2' }] };
    }
    if (sql.includes('FROM grades g')) {
      return { rows: [{ grade_id: 24, subject_name: 'Mathematics', term: 'Term 2', marks: '83' }] };
    }
    if (sql.includes('FROM teachers WHERE 1=1')) {
      return { rows: [{
        teacher_id: 9,
        employee_number: 'EMP-9',
        first_name: 'Teacher',
        last_name: 'Example',
        email: null,
      }] };
    }
    if (sql.includes('FROM teaching_assignments ta')) {
      return { rows: [{ assignment_id: 2, class_name: 'Primary 2', subject_name: 'Mathematics' }] };
    }
    if (sql.includes('FROM class_teacher_assignments cta')) {
      return { rows: [{
        class_teacher_assignment_id: 5,
        class_name: 'Primary 2',
        assignment_role: 'main',
        academic_year: '2026/2027',
        term: 'Term 2',
      }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  },
};

require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: pool,
};

const { getStudentRecord, getTeacherRecord } = require('../backend/controllers/adminController');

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

async function testStudentRecordIncludesFeesAndGrades() {
  queryCalls = [];
  const res = createResponse();
  await getStudentRecord({ query: { student_id: '17' } }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.fees[0].fee_id, 12);
  assert.strictEqual(res.body.grades[0].grade_id, 24);
  assert.ok(queryCalls.some(({ sql }) => sql.includes('FROM fees f')));
  assert.ok(queryCalls.some(({ sql }) => sql.includes('FROM grades g')));
}

async function testTeacherRecordIncludesAttendanceAssignments() {
  queryCalls = [];
  const res = createResponse();
  await getTeacherRecord({ query: { employee_number: 'EMP-9' } }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.attendance_assignments[0].assignment_role, 'main');
  assert.strictEqual(res.body.attendance_assignments[0].academic_year, '2026/2027');
  assert.strictEqual(res.body.attendance_assignments[0].term, 'Term 2');
  assert.ok(queryCalls.some(({ sql }) => sql.includes('FROM class_teacher_assignments cta')));
}

async function run() {
  await testStudentRecordIncludesFeesAndGrades();
  await testTeacherRecordIncludesAttendanceAssignments();
  console.log('Admin record detail tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
