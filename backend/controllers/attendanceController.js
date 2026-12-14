const pool = require('../config/db');
const { scheduleAttendanceNotifications } = require('../utils/attendanceNotifications');

function parseAcademicYear(value) {
  const year = String(value || '').trim();
  const match = year.match(/^(\d{4})\/(\d{4})$/);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) return null;
  return year;
}

function normalizeTerm(value) {
  const term = String(value || '').trim().toLowerCase();
  if (term === 'term 1' || term === '1' || term === 't1') return 'Term 1';
  if (term === 'term 2' || term === '2' || term === 't2') return 'Term 2';
  if (term === 'term 3' || term === '3' || term === 't3') return 'Term 3';
  return null;
}

function isWeekday(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value && date.getUTCDay() >= 1 && date.getUTCDay() <= 5;
}

function sendError(res, error, fallback) {
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

async function requireTeacherAssignment(db, userId, classId, academicYear, term, lock = false) {
  const result = await db.query(
    `SELECT cta.teacher_id, cta.assignment_role, c.class_name, c.class_code
     FROM class_teacher_assignments cta
     JOIN teachers t ON t.teacher_id = cta.teacher_id
     JOIN users u ON u.email IS NOT NULL AND t.email IS NOT NULL
       AND LOWER(TRIM(t.email)) = LOWER(TRIM(u.email))
     JOIN classes c ON c.class_id = cta.class_id
     WHERE u.user_id = $1 AND cta.class_id = $2
       AND cta.academic_year = $3 AND cta.term = $4
     ${lock ? 'FOR SHARE OF cta' : ''}`,
    [userId, classId, academicYear, term]
  );
  return result.rows[0] || null;
}

async function getTeacherAttendanceClasses(req, res) {
  try {
    const requestedYear = String(req.query.academic_year || '').trim();
    const academicYear = parseAcademicYear(requestedYear);
    const term = normalizeTerm(req.query.term);
    if (!academicYear || (req.query.term && !term)) {
      return res.status(400).json({ error: 'A valid academic_year and optional term are required' });
    }

    const [result, settings] = await Promise.all([
      pool.query(
        `SELECT cta.class_id, c.class_name, c.class_code, c.level,
                cta.assignment_role, cta.teacher_id, cta.term
         FROM class_teacher_assignments cta
         JOIN classes c ON c.class_id = cta.class_id
         JOIN teachers t ON t.teacher_id = cta.teacher_id
         JOIN users u ON u.email IS NOT NULL AND t.email IS NOT NULL
           AND LOWER(TRIM(t.email)) = LOWER(TRIM(u.email))
         WHERE u.user_id = $1 AND cta.academic_year = $2
           AND ($3::text IS NULL OR cta.term = $3)
         ORDER BY c.class_name, c.class_id, cta.term`,
        [req.user.user_id, academicYear, term]
      ),
      pool.query(
        `SELECT
           MAX(setting_value) FILTER (WHERE setting_key = 'current_academic_year') AS current_academic_year,
           MAX(setting_value) FILTER (WHERE setting_key = 'current_term') AS current_term
         FROM system_settings
         WHERE setting_key IN ('current_academic_year', 'current_term')`
      ),
    ]);

    res.json({
      classes: result.rows,
      academic_year: academicYear,
      term,
      current_academic_year: parseAcademicYear(settings.rows[0]?.current_academic_year) || null,
      current_term: normalizeTerm(settings.rows[0]?.current_term) || 'Term 1',
    });
  } catch (error) {
    return sendError(res, error, 'Failed to fetch attendance class assignments');
  }
}

async function validateAttendanceDate(db, date) {
  if (!isWeekday(date)) return { error: 'Attendance can only be recorded for Monday to Friday dates' };
  const result = await db.query('SELECT CURRENT_DATE::text AS today');
  if (result.rows[0]?.today && date > String(result.rows[0].today).slice(0, 10)) {
    return { error: 'Attendance cannot be recorded for a future date' };
  }
  return {};
}

async function getTeacherAttendanceSession(req, res) {
  try {
    const classId = Number(req.query.class_id);
    const academicYear = parseAcademicYear(req.query.academic_year);
    const term = normalizeTerm(req.query.term);
    const date = String(req.query.date || '');
    if (!Number.isInteger(classId) || classId < 1 || !academicYear || !term || !date) {
      return res.status(400).json({ error: 'class_id, date, academic_year, and term are required' });
    }

    const dateError = await validateAttendanceDate(pool, date);
    if (dateError.error) return res.status(400).json(dateError);
    const assignment = await requireTeacherAssignment(pool, req.user.user_id, classId, academicYear, term);
    if (!assignment) return res.status(403).json({ error: 'You are not assigned as a class teacher for this class, year, and term' });

    const [sessionResult, rosterResult] = await Promise.all([
      pool.query(
        `SELECT s.*, owner.first_name || ' ' || owner.last_name AS editor_name
         FROM attendance_sessions s
         LEFT JOIN teachers owner ON owner.teacher_id = s.edit_owner_teacher_id
         WHERE s.class_id = $1 AND s.date_attended = $2`,
        [classId, date]
      ),
      pool.query(
        `SELECT e.enrollment_id, e.student_id,
                s.first_name, s.last_name, a.status AS attendance_status
         FROM enrollments e
         JOIN students s ON s.student_id = e.student_id
         LEFT JOIN LATERAL (
           SELECT attendance.status
           FROM attendance
           WHERE attendance.enrollment_id = e.enrollment_id
             AND attendance.date_attended = $4
           ORDER BY attendance.attendance_id DESC
           LIMIT 1
         ) a ON TRUE
         WHERE e.class_id = $1 AND e.academic_year = $2 AND COALESCE(e.term, 'Term 1') = $3
           AND (
             e.status = 'active'
             OR EXISTS (
               SELECT 1 FROM attendance existing
               WHERE existing.enrollment_id = e.enrollment_id AND existing.date_attended = $4
             )
           )
         ORDER BY s.last_name, s.first_name, e.enrollment_id`,
        [classId, academicYear, term, date]
      ),
    ]);

    const session = sessionResult.rows[0] || null;
    if (session && (session.academic_year !== academicYear || session.term !== term)) {
      return res.status(409).json({ error: `Attendance already exists for ${session.academic_year} ${session.term} on this date` });
    }
    res.json({
      class_name: assignment.class_name,
      class_code: assignment.class_code,
      assignment_role: assignment.assignment_role,
      current_teacher_id: assignment.teacher_id,
      session,
      students: rosterResult.rows,
    });
  } catch (error) {
    return sendError(res, error, 'Failed to fetch attendance session');
  }
}

async function saveTeacherAttendanceSession(req, res) {
  const body = req.body || {};
  const classId = Number(body.class_id);
  const academicYear = parseAcademicYear(body.academic_year);
  const term = normalizeTerm(body.term);
  const date = String(body.date_attended || '');
  const marks = body.marks;
  if (!Number.isInteger(classId) || classId < 1 || !academicYear || !term || !date) {
    return res.status(400).json({ error: 'class_id, date_attended, academic_year, and term are required' });
  }
  if (!Array.isArray(marks) || !marks.length || marks.some((mark) => (
    !mark || typeof mark !== 'object'
    || !Number.isInteger(Number(mark.enrollment_id))
    || Number(mark.enrollment_id) < 1
    || !['present', 'absent'].includes(String(mark.status || '').toLowerCase())
  ))) {
    return res.status(400).json({ error: 'Every student must be marked present or absent before saving' });
  }
  const markIds = marks.map((mark) => Number(mark.enrollment_id));
  if (new Set(markIds).size !== markIds.length) {
    return res.status(400).json({ error: 'The attendance list contains duplicate students' });
  }

  let client;
  let savedSession;
  let savedMarks = [];
  const changedEnrollmentIds = [];
  let wasCreated = false;
  try {
    const dateError = await validateAttendanceDate(pool, date);
    if (dateError.error) return res.status(400).json(dateError);

    client = await pool.connect();
    await client.query('BEGIN');
    const assignment = await requireTeacherAssignment(client, req.user.user_id, classId, academicYear, term, true);
    if (!assignment) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You are not assigned as a class teacher for this class, year, and term' });
    }
    const teacherId = assignment.teacher_id;

    const inserted = await client.query(
      `INSERT INTO attendance_sessions
         (class_id, academic_year, term, date_attended, edit_owner_teacher_id, last_saved_by)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (class_id, date_attended) DO NOTHING
       RETURNING *`,
      [classId, academicYear, term, date, teacherId]
    );
    wasCreated = inserted.rows.length > 0;
    const sessionResult = await client.query(
      `SELECT * FROM attendance_sessions
       WHERE class_id = $1 AND date_attended = $2
       FOR UPDATE`,
      [classId, date]
    );
    savedSession = sessionResult.rows[0];
    if (!savedSession || savedSession.academic_year !== academicYear || savedSession.term !== term) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Attendance already exists for another academic year or term on this date' });
    }
    if (savedSession.edit_owner_teacher_id !== teacherId) {
      await client.query('ROLLBACK');
      return res.status(423).json({
        error: savedSession.edit_owner_teacher_id
          ? 'The other class teacher saved this session first. Ask them to take over editing before you make changes.'
          : 'This saved session must be explicitly taken over before it can be edited.',
        editor_name: savedSession.edit_owner_teacher_id ? undefined : null,
      });
    }

    const rosterResult = await client.query(
      `SELECT e.enrollment_id, e.student_id
       FROM enrollments e
       JOIN students s ON s.student_id = e.student_id
       WHERE e.class_id = $1 AND e.academic_year = $2
         AND COALESCE(e.term, 'Term 1') = $3
         AND (
           e.status = 'active'
           OR EXISTS (
             SELECT 1 FROM attendance existing
             WHERE existing.enrollment_id = e.enrollment_id AND existing.date_attended = $4
           )
         )
       ORDER BY e.enrollment_id
       FOR UPDATE OF e, s`,
      [classId, academicYear, term, date]
    );
    const rosterIds = rosterResult.rows.map((row) => Number(row.enrollment_id));
    if (
      rosterIds.length !== markIds.length
      || rosterIds.some((id) => !markIds.includes(id))
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'The class roster changed or some students are unmarked. Reload the attendance list and mark every student.' });
    }

    for (const mark of marks) {
      const enrollmentId = Number(mark.enrollment_id);
      const status = String(mark.status).toLowerCase();
      const existing = await client.query(
        `SELECT attendance_id, status
         FROM attendance
         WHERE enrollment_id = $1 AND date_attended = $2
         ORDER BY attendance_id DESC
         LIMIT 1
         FOR UPDATE`,
        [enrollmentId, date]
      );
      if (existing.rows.length) {
        if (String(existing.rows[0].status).toLowerCase() !== status) {
          const updated = await client.query(
            `UPDATE attendance SET status = $1
             WHERE attendance_id = $2 RETURNING attendance_id, enrollment_id, status`,
            [status, existing.rows[0].attendance_id]
          );
          savedMarks.push(updated.rows[0]);
          changedEnrollmentIds.push(enrollmentId);
        } else {
          savedMarks.push({
            attendance_id: existing.rows[0].attendance_id,
            enrollment_id: enrollmentId,
            status,
          });
        }
      } else {
        const created = await client.query(
          `INSERT INTO attendance (enrollment_id, date_attended, status)
           VALUES ($1, $2, $3)
           RETURNING attendance_id, enrollment_id, status`,
          [enrollmentId, date, status]
        );
        savedMarks.push(created.rows[0]);
        changedEnrollmentIds.push(enrollmentId);
      }
    }

    const updatedSession = await client.query(
      `UPDATE attendance_sessions
       SET last_saved_by = $1, updated_at = CURRENT_TIMESTAMP
       WHERE attendance_session_id = $2
       RETURNING *`,
      [teacherId, savedSession.attendance_session_id]
    );
    savedSession = updatedSession.rows[0];
    await client.query('COMMIT');

    await req.audit(wasCreated ? 'CREATE' : 'UPDATE', 'attendance_sessions', savedSession.attendance_session_id, null, {
      class_id: classId,
      class_name: assignment.class_name,
      class_code: assignment.class_code,
      academic_year: academicYear,
      term,
      date_attended: date,
      saved_by_teacher_id: teacherId,
      marks: savedMarks.map((mark) => ({
        attendance_id: mark.attendance_id,
        enrollment_id: mark.enrollment_id,
        status: mark.status,
      })),
    });
    scheduleAttendanceNotifications(savedSession.attendance_session_id, changedEnrollmentIds);
    return res.status(wasCreated ? 201 : 200).json({
      message: wasCreated ? 'Attendance saved and published to parents' : 'Attendance changes saved',
      session: savedSession,
      saved_count: savedMarks.length,
    });
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Attendance rollback failed:', rollbackError);
      }
    }
    return sendError(res, error, 'Failed to save attendance');
  } finally {
    if (client) client.release();
  }
}

async function takeOverTeacherAttendanceSession(req, res) {
  const body = req.body || {};
  const classId = Number(body.class_id);
  const academicYear = parseAcademicYear(body.academic_year);
  const term = normalizeTerm(body.term);
  const date = String(body.date_attended || '');
  if (!Number.isInteger(classId) || classId < 1 || !academicYear || !term || !date) {
    return res.status(400).json({ error: 'class_id, date_attended, academic_year, and term are required' });
  }
  let client;
  try {
    const dateError = await validateAttendanceDate(pool, date);
    if (dateError.error) return res.status(400).json(dateError);

    client = await pool.connect();
    await client.query('BEGIN');
    const assignment = await requireTeacherAssignment(client, req.user.user_id, classId, academicYear, term, true);
    if (!assignment) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You are not assigned as a class teacher for this class, year, and term' });
    }
    const sessionResult = await client.query(
      `SELECT * FROM attendance_sessions
       WHERE class_id = $1 AND date_attended = $2
       FOR UPDATE`,
      [classId, date]
    );
    const session = sessionResult.rows[0];
    if (!session || session.academic_year !== academicYear || session.term !== term) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No saved attendance session exists for this class and date' });
    }
    const result = await client.query(
      `UPDATE attendance_sessions
       SET edit_owner_teacher_id = $1, updated_at = CURRENT_TIMESTAMP
       WHERE attendance_session_id = $2
       RETURNING *`,
      [assignment.teacher_id, session.attendance_session_id]
    );
    await client.query('COMMIT');
    await req.audit('UPDATE', 'attendance_sessions', session.attendance_session_id, {
      edit_owner_teacher_id: session.edit_owner_teacher_id,
    }, {
      edit_owner_teacher_id: assignment.teacher_id,
      action: 'teacher_takeover',
    });
    res.json({ message: 'You can now edit this saved attendance session', session: result.rows[0] });
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Attendance takeover rollback failed:', rollbackError);
      }
    }
    return sendError(res, error, 'Failed to take over attendance session');
  } finally {
    if (client) client.release();
  }
}

async function getAdminAttendance(req, res) {
  const academicYear = parseAcademicYear(req.query.academic_year);
  const term = normalizeTerm(req.query.term);
  const classId = Number(req.query.class_id);
  const date = String(req.query.date || '');
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsedDate = dateParts
    ? new Date(Date.UTC(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])))
    : null;
  const validDate = Boolean(parsedDate && parsedDate.toISOString().slice(0, 10) === date);
  if (!academicYear || !term || !Number.isInteger(classId) || classId < 1 || !validDate) {
    return res.status(400).json({ error: 'A valid class_id, academic_year, term, and date are required' });
  }
  try {
    const result = await pool.query(
      `SELECT s.attendance_session_id, s.class_id, c.class_name, c.class_code,
              s.academic_year, s.term, s.date_attended, s.updated_at,
              student.student_id, student.admission_number,
              student.first_name, student.last_name,
              mark.status AS attendance_status
       FROM attendance_sessions s
       JOIN classes c ON c.class_id = s.class_id
       JOIN enrollments e ON e.class_id = s.class_id
         AND e.academic_year = s.academic_year
         AND COALESCE(e.term, 'Term 1') = s.term
       JOIN students student ON student.student_id = e.student_id
       LEFT JOIN LATERAL (
         SELECT a.status
         FROM attendance a
         WHERE a.enrollment_id = e.enrollment_id AND a.date_attended = s.date_attended
         ORDER BY a.attendance_id DESC
         LIMIT 1
       ) mark ON TRUE
       WHERE s.status = 'saved' AND s.academic_year = $1 AND s.term = $2
         AND s.class_id = $3 AND s.date_attended = $4::date
       ORDER BY s.date_attended DESC, c.class_name, student.last_name, student.first_name`,
      [academicYear, term, classId, date]
    );
    res.json(result.rows);
  } catch (error) {
    return sendError(res, error, 'Failed to fetch attendance records');
  }
}

async function getClassTeacherAssignments(req, res) {
  const academicYear = parseAcademicYear(req.query.academic_year);
  const term = normalizeTerm(req.query.term);
  if (!academicYear || !term) return res.status(400).json({ error: 'A valid academic_year and term are required' });
  try {
    const result = await pool.query(
      `SELECT c.class_id, c.class_name, c.class_code, c.level,
              main.teacher_id AS main_teacher_id,
              main.first_name || ' ' || main.last_name AS main_teacher_name,
              main.employee_number AS main_employee_number,
              assistant.teacher_id AS assistant_teacher_id,
              assistant.first_name || ' ' || assistant.last_name AS assistant_teacher_name,
              assistant.employee_number AS assistant_employee_number
       FROM classes c
       LEFT JOIN class_teacher_assignments main_assignment
         ON main_assignment.class_id = c.class_id
         AND main_assignment.academic_year = $1 AND main_assignment.term = $2
         AND main_assignment.assignment_role = 'main'
       LEFT JOIN teachers main ON main.teacher_id = main_assignment.teacher_id
       LEFT JOIN class_teacher_assignments assistant_assignment
         ON assistant_assignment.class_id = c.class_id
         AND assistant_assignment.academic_year = $1 AND assistant_assignment.term = $2
         AND assistant_assignment.assignment_role = 'assistant'
       LEFT JOIN teachers assistant ON assistant.teacher_id = assistant_assignment.teacher_id
       ORDER BY c.class_name, c.class_id`,
      [academicYear, term]
    );
    res.json(result.rows);
  } catch (error) {
    return sendError(res, error, 'Failed to fetch class teacher assignments');
  }
}

async function setClassTeacherAssignments(req, res) {
  const body = req.body || {};
  const classId = Number(body.class_id);
  const academicYear = parseAcademicYear(body.academic_year);
  const term = normalizeTerm(body.term);
  const mainTeacherId = body.main_teacher_id === null || body.main_teacher_id === undefined || body.main_teacher_id === ''
    ? null
    : Number(body.main_teacher_id);
  const assistantTeacherId = body.assistant_teacher_id === null || body.assistant_teacher_id === undefined || body.assistant_teacher_id === ''
    ? null
    : Number(body.assistant_teacher_id);
  if (!Number.isInteger(classId) || classId < 1 || !academicYear || !term) {
    return res.status(400).json({ error: 'A valid class_id, academic_year, and term are required' });
  }
  if (!mainTeacherId && assistantTeacherId) {
    return res.status(400).json({ error: 'An assistant class teacher cannot be assigned without a main class teacher' });
  }
  if (
    (mainTeacherId !== null && (!Number.isInteger(mainTeacherId) || mainTeacherId < 1))
    || (assistantTeacherId !== null && (!Number.isInteger(assistantTeacherId) || assistantTeacherId < 1))
    || (mainTeacherId && mainTeacherId === assistantTeacherId)
  ) {
    return res.status(400).json({ error: 'Main and assistant must be different valid teachers' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const classResult = await client.query(
      'SELECT class_id, class_name, class_code FROM classes WHERE class_id = $1 FOR UPDATE',
      [classId]
    );
    if (!classResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Class not found' });
    }
    const teacherIds = [mainTeacherId, assistantTeacherId].filter(Boolean);
    const teacherResult = await client.query(
      'SELECT teacher_id, first_name, last_name FROM teachers WHERE teacher_id = ANY($1::int[])',
      [teacherIds]
    );
    if (teacherResult.rows.length !== teacherIds.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'One or more selected teachers do not exist' });
    }
    const conflict = await client.query(
      `SELECT t.first_name || ' ' || t.last_name AS teacher_name, c.class_name
       FROM class_teacher_assignments cta
       JOIN teachers t ON t.teacher_id = cta.teacher_id
       JOIN classes c ON c.class_id = cta.class_id
       WHERE cta.teacher_id = ANY($1::int[])
         AND cta.academic_year = $2 AND cta.term = $3 AND cta.class_id <> $4
       LIMIT 1`,
      [teacherIds, academicYear, term, classId]
    );
    if (conflict.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `${conflict.rows[0].teacher_name} is already assigned as a class teacher to ${conflict.rows[0].class_name} for ${academicYear} ${term}`,
      });
    }

    await client.query(
      `DELETE FROM class_teacher_assignments
       WHERE class_id = $1 AND academic_year = $2 AND term = $3`,
      [classId, academicYear, term]
    );
    const created = [];
    for (const [role, teacherId] of [['main', mainTeacherId], ['assistant', assistantTeacherId]]) {
      if (!teacherId) continue;
      const result = await client.query(
        `INSERT INTO class_teacher_assignments
           (class_id, teacher_id, assignment_role, academic_year, term, assigned_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [classId, teacherId, role, academicYear, term, req.user.user_id]
      );
      created.push(result.rows[0]);
    }
    await client.query('COMMIT');
    await req.audit('UPDATE', 'class_teacher_assignments', classId, null, {
      class_id: classId,
      class_name: classResult.rows[0].class_name,
      class_code: classResult.rows[0].class_code,
      academic_year: academicYear,
      term,
      assignments: created,
    });
    res.json({ message: `Class teachers saved for ${classResult.rows[0].class_name}`, assignments: created });
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Class teacher assignment rollback failed:', rollbackError);
      }
    }
    if (error.code === '23505') {
      return res.status(409).json({ error: 'A selected teacher or class role is already assigned for this academic year and term' });
    }
    return sendError(res, error, 'Failed to save class teacher assignments');
  } finally {
    if (client) client.release();
  }
}

module.exports = {
  getTeacherAttendanceClasses,
  getTeacherAttendanceSession,
  saveTeacherAttendanceSession,
  takeOverTeacherAttendanceSession,
  getAdminAttendance,
  getClassTeacherAssignments,
  setClassTeacherAssignments,
};
