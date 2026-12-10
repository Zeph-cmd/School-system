CREATE TABLE IF NOT EXISTS class_teacher_assignments (
  class_teacher_assignment_id SERIAL PRIMARY KEY,
  class_id INT NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
  teacher_id INT NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  assignment_role VARCHAR(20) NOT NULL CHECK (assignment_role IN ('main', 'assistant')),
  academic_year VARCHAR(20) NOT NULL,
  term VARCHAR(20) NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
  assigned_by INT REFERENCES users(user_id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (class_id, academic_year, term, assignment_role),
  UNIQUE (teacher_id, academic_year, term)
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
  attendance_session_id SERIAL PRIMARY KEY,
  class_id INT NOT NULL REFERENCES classes(class_id),
  academic_year VARCHAR(20) NOT NULL,
  term VARCHAR(20) NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
  date_attended DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'saved' CHECK (status = 'saved'),
  edit_owner_teacher_id INT REFERENCES teachers(teacher_id),
  last_saved_by INT REFERENCES teachers(teacher_id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (class_id, date_attended)
);

CREATE INDEX IF NOT EXISTS idx_class_teacher_assignments_teacher_period
  ON class_teacher_assignments (teacher_id, academic_year, term);

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_period
  ON attendance_sessions (academic_year, term, class_id, date_attended DESC);

INSERT INTO attendance_sessions (
  class_id, academic_year, term, date_attended, status, created_at, updated_at
)
SELECT
  e.class_id,
  MIN(e.academic_year),
  MIN(COALESCE(e.term, 'Term 1')),
  a.date_attended,
  'saved',
  COALESCE(MIN(a.created_at), CURRENT_TIMESTAMP),
  COALESCE(MAX(a.created_at), CURRENT_TIMESTAMP)
FROM attendance a
JOIN enrollments e ON e.enrollment_id = a.enrollment_id
GROUP BY e.class_id, a.date_attended
ON CONFLICT (class_id, date_attended) DO NOTHING;
