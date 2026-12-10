/**
 * AI Help Assistant — role-specific panel guides.
 *
 * THIS IS THE ONE FILE YOU EDIT to change what the assistant knows.
 * Each guide is appended into the assistant's system prompt for that role,
 * so it only ever describes how the app works — it never sees real app data.
 *
 * Keep each guide factual, concise, and focused on "how to use the panel".
 */

const ASSISTANT_GUIDES = {
  admin: `ADMIN PANEL GUIDE (you are helping a school administrator):
- Dashboard: quick stats and school-wide overview.
- Students: add, edit, delete students; suspend and reactivate accounts; promote to the next class/level or reclassify into a different class; set per-student tuition amounts. When adding a student you must pick a Starting Class and a Starting Term (Term 1, 2 or 3); the student is enrolled in that class for the current academic year and term.
- Teachers: add, edit, delete teacher records with subject specializations.
- Parents: add and manage parent records; link parents to their children (Parent-Student Links) — a parent can have multiple children linked, and duplicate links are rejected.
- Classes: create classes with a level; View Class shows its roster with filters by academic year and term; each class can have a tuition template.
- Priority: use Bulk Class Progression to advance selected students in one class to the next term without changing class, or promote them to a manually selected class for next academic year (Term 1). Term rollover applies to students whose active enrollment matches the current term setting; next-year promotion includes active enrollments from any term in the current academic year. Uncheck students who should remain in their current enrollment; bulk actions do not change the school's global academic-year or term settings. The individual Priority form still supports promote, demote or keep for one student at a time.
- Subjects: manage the subject list.
- Enrollments: class membership records an academic year and starting term.
- Fees: choose the academic year and term to review tuition due and payments; update payments in the fees section.
- Teaching Assignments: assign teachers to classes per subject, academic year and term.
- Class Assignment: assign one main and an optional assistant class teacher per class/year/term. A teacher can serve only one class in that period. Use the class code to verify the class.
- Attendance: review saved attendance read-only by class, academic year and term.
- Homework: monitor homework set by teachers.
- Users & Roles: manage login accounts and role assignments; accounts can be pending, approved, suspended.
- Registrations: approve or reject new sign-up requests.
- Grade Requests: control whether teachers may edit entered grades (approval gate for grade changes).
- Notifications: view system notifications.
- Activity & Audit Logs: inspect recorded actions, users, timestamps, changes and device labels when available. Device labels are not proof of a person's identity.
- Messaging: broadcast messages and send private messages to teachers and parents.`,

  teacher: `TEACHER PANEL GUIDE (you are helping a teacher):
- Profile: your teacher record and specializations.
- My Assignments: the classes and subjects you are assigned to for the current academic year. Everything else is scoped to these assignments.
- My Students: students enrolled in your assigned classes, with parent contact numbers. Student admission numbers are not shown to teachers by design.
- Attendance: only class-assigned main/assistant teachers see this tab. Mark every student Present or Absent for a weekday and save the full roster. The first teacher to save owns editing; the other teacher must explicitly take over before editing. Parents see only saved records.
- Grades: enter and update grades for students in your assigned classes. Whether you may edit an already-entered grade depends on the administrator's grade-edit approval gate; you can check the edit status. Grade change requests may go to the admin for approval.
- Homework: create homework for your assigned classes, update or delete it; deleted homework can be viewed and restored.
- Messaging: message parents of students in your assigned classes; see unread counts, read conversations, and reply to parent messages.`,

  parent: `PARENT PANEL GUIDE (you are helping a parent):
- My Children: the children linked to your account, with their class, academic year and status. All other information is per-child.
- Fees: tuition due and paid for each child.
- Results & Grades: term results and grades for each child.
- Attendance: filter saved daily attendance by child, academic year, and term. Linked Telegram guardians are notified after a saved mark changes.
- Homework: homework set for each child's class.
- Messages: conversations with your children's teachers; see unread counts, open conversations, and reply.
- Contact: email your children's teachers directly, or contact the school administration (e.g. about registration or account issues).
Note: if a child is suspended, that child's information may be withheld from the panel while other children remain visible.`,
};

module.exports = { ASSISTANT_GUIDES };
