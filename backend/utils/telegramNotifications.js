const pool = require('../config/db');
const { notifyUser } = require('../telegram');

const linkedParentAccount = `
  JOIN users pu ON pu.email IS NOT NULL AND p.email IS NOT NULL
    AND LOWER(TRIM(pu.email)) = LOWER(TRIM(p.email))
  JOIN user_roles pur ON pur.user_id = pu.user_id
  JOIN roles pr ON pr.role_id = pur.role_id AND pr.role_name = 'parent'
  JOIN telegram_links ptl ON ptl.user_id = pu.user_id
    AND ptl.role = 'parent' AND ptl.active = TRUE
`;

const linkedTeacherAccount = `
  JOIN users tu ON tu.email IS NOT NULL AND t.email IS NOT NULL
    AND LOWER(TRIM(tu.email)) = LOWER(TRIM(t.email))
  JOIN user_roles tur ON tur.user_id = tu.user_id
  JOIN roles tr ON tr.role_id = tur.role_id AND tr.role_name = 'teacher'
  JOIN telegram_links ttl ON ttl.user_id = tu.user_id
    AND ttl.role = 'teacher' AND ttl.active = TRUE
`;

const parentsByStudent = `
  SELECT DISTINCT ptl.user_id
  FROM parent_student ps
  JOIN parents p ON p.parent_id = ps.parent_id
  ${linkedParentAccount}
  WHERE ps.student_id = $1
`;

const parentsByClass = `
  SELECT DISTINCT ptl.user_id
  FROM enrollments e
  JOIN parent_student ps ON ps.student_id = e.student_id
  JOIN parents p ON p.parent_id = ps.parent_id
  ${linkedParentAccount}
  WHERE e.class_id = $1 AND e.status = 'active'
`;

const teachersByClass = `
  SELECT DISTINCT ttl.user_id
  FROM teaching_assignments ta
  JOIN teachers t ON t.teacher_id = ta.teacher_id
  ${linkedTeacherAccount}
  WHERE ta.class_id = $1
`;

const eventAlerts = {
  attendance: {
    message: 'Attendance was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT ptl.user_id
      FROM attendance a
      JOIN enrollments e ON e.enrollment_id = a.enrollment_id
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE a.attendance_id = $1
    `,
  },
  homework: {
    message: 'Homework was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT ptl.user_id
      FROM homework h
      JOIN enrollments e ON e.class_id = h.class_id AND e.status = 'active'
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE h.homework_id = $1
    `,
  },
  messages: {
    message: 'You have a new message in the school app.',
    query: `
      SELECT DISTINCT tl.user_id
      FROM messages m
      JOIN users u ON u.user_id = m.recipient_id
      JOIN user_roles ur ON ur.user_id = u.user_id
      JOIN roles r ON r.role_id = ur.role_id AND r.role_name IN ('parent', 'teacher')
      JOIN telegram_links tl ON tl.user_id = u.user_id
        AND tl.role = r.role_name AND tl.active = TRUE
      WHERE m.message_id = $1 AND m.message_type = 'private'
      UNION
      SELECT DISTINCT ptl.user_id
      FROM messages m
      JOIN enrollments e ON e.class_id = m.class_id AND e.status = 'active'
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE m.message_id = $1 AND m.message_type = 'broadcast'
    `,
  },
  students: {
    message: 'A student record was updated. Please check the school app for details.',
    query: parentsByStudent,
  },
  parents: {
    message: 'Your parent profile was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT ptl.user_id
      FROM parents p
      ${linkedParentAccount}
      WHERE p.parent_id = $1
    `,
  },
  teachers: {
    message: 'Your teacher profile was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT ttl.user_id
      FROM teachers t
      ${linkedTeacherAccount}
      WHERE t.teacher_id = $1
    `,
  },
  classes: {
    message: 'A class update is available. Please check the school app for details.',
    query: `${parentsByClass} UNION ${teachersByClass}`,
  },
  enrollments: {
    message: 'An enrollment update is available. Please check the school app for details.',
    query: `
      SELECT DISTINCT ptl.user_id
      FROM enrollments e
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE e.enrollment_id = $1
      UNION
      SELECT DISTINCT ttl.user_id
      FROM enrollments e
      JOIN teaching_assignments ta ON ta.class_id = e.class_id
      JOIN teachers t ON t.teacher_id = ta.teacher_id
      ${linkedTeacherAccount}
      WHERE e.enrollment_id = $1
    `,
  },
  subjects: {
    message: 'A subject or timetable update is available. Please check the school app for details.',
    query: `
      SELECT DISTINCT ttl.user_id
      FROM teaching_assignments ta
      JOIN teachers t ON t.teacher_id = ta.teacher_id
      ${linkedTeacherAccount}
      WHERE ta.subject_id = $1
      UNION
      SELECT DISTINCT ptl.user_id
      FROM teaching_assignments ta
      JOIN enrollments e ON e.class_id = ta.class_id AND e.status = 'active'
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE ta.subject_id = $1
    `,
  },
  teaching_assignments: {
    message: 'A teaching assignment update is available. Please check the school app for details.',
    query: `
      SELECT DISTINCT ttl.user_id
      FROM teaching_assignments ta
      JOIN teachers t ON t.teacher_id = ta.teacher_id
      ${linkedTeacherAccount}
      WHERE ta.assignment_id = $1
      UNION
      SELECT DISTINCT ptl.user_id
      FROM teaching_assignments ta
      JOIN enrollments e ON e.class_id = ta.class_id AND e.status = 'active'
      JOIN parent_student ps ON ps.student_id = e.student_id
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE ta.assignment_id = $1
    `,
  },
  parent_student: {
    message: 'A student-parent link was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT ptl.user_id
      FROM parent_student ps
      JOIN parents p ON p.parent_id = ps.parent_id
      ${linkedParentAccount}
      WHERE ps.parent_student_id = $1
    `,
  },
  registration_requests: {
    message: 'Your school account status was updated. Please check the school app for details.',
    query: `
      SELECT DISTINCT tl.user_id
      FROM registration_requests rr
      JOIN users u ON u.email IS NOT NULL AND rr.email IS NOT NULL
        AND LOWER(TRIM(u.email)) = LOWER(TRIM(rr.email))
      JOIN user_roles ur ON ur.user_id = u.user_id
      JOIN roles r ON r.role_id = ur.role_id AND r.role_name = rr.role
      JOIN telegram_links tl ON tl.user_id = u.user_id
        AND tl.role = r.role_name AND tl.active = TRUE
      WHERE rr.request_id = $1 AND r.role_name IN ('parent', 'teacher')
    `,
  },
};

function getSystemSettingsAlert(requestPath) {
  const settingLabel = {
    '/api/admin/academic-year-settings': 'Academic year',
    '/api/admin/current-term-settings': 'Current term',
  }[requestPath];
  if (!settingLabel) return null;

  return {
    message: `${settingLabel} settings were updated. Please check the school app for details.`,
    query: `
      SELECT DISTINCT user_id
      FROM telegram_links
      WHERE active = TRUE AND role IN ('parent', 'teacher')
    `,
    params: [],
  };
}

function getSafeErrorMessage(error) {
  const message = error && error.message ? error.message : 'Unknown error';
  const token = process.env.TELEGRAM_BOT_TOKEN;
  return token ? message.split(token).join('[redacted]') : message;
}

async function dispatchTelegramAuditAlert({ action, tableName, recordId, requestPath }) {
  if (!['CREATE', 'UPDATE', 'DELETE'].includes(action)) return;
  if (tableName === 'students' && String(requestPath || '').includes('/tuition')) return;

  const alert = tableName === 'system_settings'
    ? getSystemSettingsAlert(requestPath)
    : eventAlerts[tableName];
  if (!alert) return;

  const params = alert.params || [recordId];
  const result = await pool.query(alert.query, params);
  const userIds = [...new Set(result.rows.map((row) => row.user_id))];

  for (const userId of userIds) {
    try {
      await notifyUser(userId, alert.message);
    } catch (error) {
      console.error(
        `Telegram alert dispatch failed for ${tableName} ${action} (user ${userId}):`,
        getSafeErrorMessage(error)
      );
    }
  }
}

function scheduleTelegramAuditAlert(event) {
  if (!event || !['CREATE', 'UPDATE', 'DELETE'].includes(event.action)) return;
  if (event.tableName !== 'system_settings' && !eventAlerts[event.tableName]) return;

  setImmediate(() => {
    dispatchTelegramAuditAlert(event).catch((error) => {
      console.error('Telegram alert recipient lookup failed:', getSafeErrorMessage(error));
    });
  });
}

module.exports = { dispatchTelegramAuditAlert, scheduleTelegramAuditAlert };
