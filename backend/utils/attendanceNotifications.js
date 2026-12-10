const pool = require('../config/db');
const { notifyUser } = require('../telegram');

async function dispatchAttendanceNotifications(sessionId, enrollmentIds) {
  if (!Array.isArray(enrollmentIds) || enrollmentIds.length === 0) return;
  const result = await pool.query(
    `SELECT DISTINCT tl.user_id, s.first_name || ' ' || s.last_name AS student_name,
            a.status, ats.date_attended, c.class_name
     FROM attendance_sessions ats
     JOIN enrollments e ON e.class_id = ats.class_id
       AND e.academic_year = ats.academic_year
       AND COALESCE(e.term, 'Term 1') = ats.term
     JOIN LATERAL (
       SELECT attendance.status
       FROM attendance
       WHERE attendance.enrollment_id = e.enrollment_id
         AND attendance.date_attended = ats.date_attended
       ORDER BY attendance.attendance_id DESC
       LIMIT 1
     ) a ON TRUE
     JOIN students s ON s.student_id = e.student_id
     JOIN parent_student ps ON ps.student_id = e.student_id
     JOIN parents p ON p.parent_id = ps.parent_id
     JOIN users pu ON pu.email IS NOT NULL AND p.email IS NOT NULL
       AND LOWER(TRIM(pu.email)) = LOWER(TRIM(p.email))
     JOIN user_roles pur ON pur.user_id = pu.user_id
     JOIN roles pr ON pr.role_id = pur.role_id AND pr.role_name = 'parent'
     JOIN telegram_links tl ON tl.user_id = pu.user_id
       AND tl.role = 'parent' AND tl.active = TRUE
     JOIN classes c ON c.class_id = ats.class_id
     WHERE ats.attendance_session_id = $1 AND e.enrollment_id = ANY($2::int[])
     ORDER BY tl.user_id, student_name`,
    [sessionId, enrollmentIds]
  );
  const messages = new Map();
  for (const row of result.rows) {
    if (!messages.has(row.user_id)) messages.set(row.user_id, []);
    messages.get(row.user_id).push(
      `${row.student_name}: ${String(row.status).toLowerCase() === 'present' ? 'Present' : 'Absent'}`
    );
  }

  const date = result.rows[0]?.date_attended
    ? new Date(result.rows[0].date_attended).toISOString().slice(0, 10)
    : '';
  const className = result.rows[0]?.class_name || 'class';
  for (const [userId, entries] of messages) {
    try {
      await notifyUser(userId, `Attendance for ${className} on ${date}:\n${[...new Set(entries)].join('\n')}\n\nPlease check the school app for details.`);
    } catch (error) {
      console.error(`Attendance Telegram notification failed for parent user ${userId}:`, error.message);
    }
  }
}

function scheduleAttendanceNotifications(sessionId, enrollmentIds) {
  if (!sessionId || !Array.isArray(enrollmentIds) || enrollmentIds.length === 0) return;
  setImmediate(() => {
    dispatchAttendanceNotifications(sessionId, enrollmentIds).catch((error) => {
      console.error('Attendance Telegram recipient lookup failed:', error);
    });
  });
}

module.exports = { dispatchAttendanceNotifications, scheduleAttendanceNotifications };
