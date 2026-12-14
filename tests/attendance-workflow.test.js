const assert = require('assert');
const path = require('path');

const poolPath = path.resolve(__dirname, '../backend/config/db.js');
let state;
const attendanceReadQueries = [];
const attendanceReadParams = [];
const pool = {
  query: async (sql, params = []) => {
    attendanceReadQueries.push(sql);
    attendanceReadParams.push(params);
    if (sql.includes('CURRENT_DATE::text')) return { rows: [{ today: '2026-12-10' }] };
    if (sql.includes('FROM class_teacher_assignments cta')) {
      return { rows: [{ teacher_id: 9, assignment_role: 'main', class_name: 'Primary 1', class_code: 'P1' }] };
    }
    if (sql.includes('SELECT s.*, owner.first_name')) return { rows: [] };
    if (sql.includes('SELECT e.enrollment_id, e.student_id,') && sql.includes('attendance_status')) {
      return { rows: [{
        enrollment_id: 101,
        student_id: 1,
        first_name: 'Demo',
        last_name: 'Student',
        attendance_status: null,
      }] };
    }
    return { rows: [] };
  },
  connect: async () => ({
    query: async (sql, params = []) => {
      state.calls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        state.transactions.push(sql);
        return { rows: [] };
      }
      if (sql.includes('FROM class_teacher_assignments cta')) {
        return { rows: [{ teacher_id: 9, assignment_role: 'main', class_name: 'Primary 1', class_code: 'P1' }] };
      }
      if (sql.includes('INSERT INTO attendance_sessions')) {
        return { rows: state.insertSession ? [state.session] : [] };
      }
      if (sql.includes('SELECT * FROM attendance_sessions')) return { rows: [state.session] };
      if (sql.includes('FROM enrollments e') && sql.includes('FOR UPDATE OF e, s')) {
        return { rows: state.roster };
      }
      if (sql.includes('SELECT attendance_id, status')) {
        const existing = state.existingAttendance[params[0]];
        return { rows: existing ? [existing] : [] };
      }
      if (sql.includes('UPDATE attendance SET status')) {
        const existing = Object.values(state.existingAttendance)
          .find((attendance) => attendance.attendance_id === params[1]);
        return {
          rows: [{
            attendance_id: existing.attendance_id,
            enrollment_id: existing.enrollment_id,
            status: params[0],
          }],
        };
      }
      if (sql.includes('FROM attendance') && sql.includes('FOR UPDATE')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO attendance (enrollment_id')) {
        return {
          rows: [{
            attendance_id: state.nextAttendanceId++,
            enrollment_id: params[0],
            status: params[2],
          }],
        };
      }
      if (sql.includes('UPDATE attendance_sessions')) {
        state.session.last_saved_by = params[0];
        return { rows: [state.session] };
      }
      return { rows: [] };
    },
    release() {},
  }),
};

require.cache[poolPath] = {
  id: poolPath,
  filename: poolPath,
  loaded: true,
  exports: pool,
};

const notificationsPath = path.resolve(__dirname, '../backend/utils/attendanceNotifications.js');
const notificationCalls = [];
require.cache[notificationsPath] = {
  id: notificationsPath,
  filename: notificationsPath,
  loaded: true,
  exports: {
    scheduleAttendanceNotifications: (...args) => notificationCalls.push(args),
  },
};

const {
  getTeacherAttendanceSession,
  saveTeacherAttendanceSession,
  getAdminAttendance,
} = require('../backend/controllers/attendanceController');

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

function resetState({ owner = 9, insertSession = true, roster = [101, 102], existingAttendance = {} } = {}) {
  state = {
    calls: [],
    transactions: [],
    nextAttendanceId: 1,
    insertSession,
    existingAttendance,
    roster: roster.map((enrollment_id, index) => ({ enrollment_id, student_id: index + 1 })),
    session: {
      attendance_session_id: 70,
      class_id: 3,
      academic_year: '2026/2027',
      term: 'Term 1',
      date_attended: '2026-12-10',
      status: 'saved',
      edit_owner_teacher_id: owner,
      last_saved_by: owner,
    },
  };
  notificationCalls.length = 0;
}

function request(marks = [{ enrollment_id: 101, status: 'present' }, { enrollment_id: 102, status: 'absent' }]) {
  return {
    user: { user_id: 20 },
    body: {
      class_id: 3,
      academic_year: '2026/2027',
      term: 'Term 1',
      date_attended: '2026-12-10',
      marks,
    },
    audit: async (...args) => { state.audit = args; },
  };
}

async function testRejectsWeekendAndInvalidStatuses() {
  resetState();
  let res = createResponse();
  const invalid = request([{ enrollment_id: 101, status: 'late' }]);
  await saveTeacherAttendanceSession(invalid, res);
  assert.strictEqual(res.statusCode, 400);
  assert.ok(!state.calls.some(({ sql }) => sql.includes('INSERT INTO attendance_sessions')));

  res = createResponse();
  await saveTeacherAttendanceSession(request([null]), res);
  assert.strictEqual(res.statusCode, 400);

  res = createResponse();
  const weekend = request();
  weekend.body.date_attended = '2026-12-12';
  await saveTeacherAttendanceSession(weekend, res);
  assert.strictEqual(res.statusCode, 400);
  assert.match(res.body.error, /Monday to Friday/);

  res = createResponse();
  const futureDate = request();
  futureDate.body.date_attended = '2026-12-11';
  await saveTeacherAttendanceSession(futureDate, res);
  assert.strictEqual(res.statusCode, 400);
  assert.match(res.body.error, /future date/);
}

async function testTeacherAttendanceDoesNotExposeAdmissionNumber() {
  attendanceReadQueries.length = 0;
  const res = createResponse();
  await getTeacherAttendanceSession({
    user: { user_id: 20 },
    query: {
      class_id: '3',
      academic_year: '2026/2027',
      term: 'Term 1',
      date: '2026-12-10',
    },
  }, res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(res.body.students[0], 'admission_number'), false);
  const rosterQuery = attendanceReadQueries.find((sql) => sql.includes('attendance_status'));
  assert.ok(rosterQuery);
  assert.ok(!/admission_number/i.test(rosterQuery));
}

async function testAdminAttendanceRequiresClassYearTermAndDate() {
  attendanceReadQueries.length = 0;
  attendanceReadParams.length = 0;
  const invalidRes = createResponse();
  await getAdminAttendance({
    query: { class_id: '3', academic_year: '2026/2027', term: 'Term 1' },
  }, invalidRes);
  assert.strictEqual(invalidRes.statusCode, 400);
  assert.strictEqual(attendanceReadQueries.length, 0);

  const invalidDateRes = createResponse();
  await getAdminAttendance({
    query: { class_id: '3', academic_year: '2026/2027', term: 'Term 1', date: 'not-a-date' },
  }, invalidDateRes);
  assert.strictEqual(invalidDateRes.statusCode, 400);
  assert.strictEqual(attendanceReadQueries.length, 0);

  const res = createResponse();
  await getAdminAttendance({
    query: { class_id: '3', academic_year: '2026/2027', term: 'Term 1', date: '2026-12-10' },
  }, res);
  assert.strictEqual(res.statusCode, 200);
  const adminQuery = attendanceReadQueries.find((sql) => sql.includes('FROM attendance_sessions s'));
  assert.ok(adminQuery);
  assert.match(adminQuery, /s\.class_id = \$3 AND s\.date_attended = \$4::date/);
  assert.deepStrictEqual(attendanceReadParams[0], ['2026/2027', 'Term 1', 3, '2026-12-10']);
}

async function testFirstTeacherSaveOwnsSessionAndNotifiesAfterCommit() {
  resetState();
  const res = createResponse();
  await saveTeacherAttendanceSession(request(), res);
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.body.saved_count, 2);
  assert.deepStrictEqual(state.transactions, ['BEGIN', 'COMMIT']);
  assert.strictEqual(state.audit[0], 'CREATE');
  assert.deepStrictEqual(notificationCalls, [[70, [101, 102]]]);
}

async function testOtherTeacherMustTakeOverExplicitly() {
  resetState({ owner: 55, insertSession: false });
  const res = createResponse();
  await saveTeacherAttendanceSession(request(), res);
  assert.strictEqual(res.statusCode, 423);
  assert.match(res.body.error, /saved this session first/);
  assert.deepStrictEqual(state.transactions, ['BEGIN', 'ROLLBACK']);
  assert.strictEqual(notificationCalls.length, 0);
}

async function testEditsPreserveExistingRemarks() {
  resetState({
    insertSession: false,
    existingAttendance: {
      101: { attendance_id: 501, enrollment_id: 101, status: 'absent' },
    },
  });
  const res = createResponse();
  await saveTeacherAttendanceSession(request(), res);
  assert.strictEqual(res.statusCode, 200);
  const update = state.calls.find(({ sql }) => sql.includes('UPDATE attendance SET status'));
  assert.ok(update);
  assert.ok(!update.sql.includes('remarks'));
  assert.deepStrictEqual(notificationCalls, [[70, [101, 102]]]);
}

async function testIncompleteRosterRollsBackWithoutPublishing() {
  resetState({ roster: [101, 102, 103] });
  const res = createResponse();
  await saveTeacherAttendanceSession(request(), res);
  assert.strictEqual(res.statusCode, 409);
  assert.deepStrictEqual(state.transactions, ['BEGIN', 'ROLLBACK']);
  assert.strictEqual(notificationCalls.length, 0);
}

async function run() {
  await testRejectsWeekendAndInvalidStatuses();
  await testTeacherAttendanceDoesNotExposeAdmissionNumber();
  await testAdminAttendanceRequiresClassYearTermAndDate();
  await testFirstTeacherSaveOwnsSessionAndNotifiesAfterCommit();
  await testOtherTeacherMustTakeOverExplicitly();
  await testEditsPreserveExistingRemarks();
  await testIncompleteRosterRollsBackWithoutPublishing();
  console.log('Attendance workflow tests passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
