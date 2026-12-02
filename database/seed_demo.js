require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { FRESH_CREDENTIALS } = require('./seed');

const baseUrl = process.env.DEMO_API_URL || 'http://127.0.0.1:3000/api';
const year = '2026/2027';
const credentialFile = process.env.DEMO_CREDENTIALS_FILE || path.join(__dirname, 'demo_credentials.txt');
const demoPassword = `Demo@${crypto.randomBytes(9).toString('hex')}`;
let adminToken;

async function request(route, method = 'GET', body, token = adminToken) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'FreeSchoolManagementApp/1.0 Demo Seed',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${route}: ${data.error || response.status}`);
  return data;
}

async function login(username, role, email, password) {
  const result = await request('/auth/login', 'POST', { username, role, email, password }, null);
  return result.token;
}

async function main() {
  adminToken = await login('admin', 'admin', null, FRESH_CREDENTIALS.adminPassword);
  const [existingClasses, existingSubjects, existingTeachers, existingParents, existingUsers, pendingRegistrations, academicSettings, termSettings] = await Promise.all([
    request('/admin/classes'), request('/admin/subjects'), request('/admin/teachers'),
    request('/admin/parents'), request('/admin/users'), request('/admin/pending-registrations'),
    request('/admin/academic-year-settings'), request('/admin/current-term-settings'),
  ]);
  if (academicSettings.current_academic_year !== year || termSettings.current_term !== 'Term 1') {
    throw new Error(`Set the current academic year to ${year} and term to Term 1 before seeding; existing settings were not changed`);
  }
  const classCodes = ['DM-B5A', 'DM-B6A', 'DM-J1A', 'DM-J2A'];
  if (existingClasses.some((row) => classCodes.includes(String(row.class_code).toUpperCase())) ||
      [...existingUsers, ...pendingRegistrations].some((row) => /^demo\.(teacher|parent)[1-9]$/i.test(row.username)) ||
      [...existingTeachers, ...existingParents].some((row) => /^demo\.(teacher|parent)[1-9]@example\.invalid$/i.test(row.email || ''))) {
    throw new Error('Demo records already exist; refusing to create duplicates');
  }
  if (fs.existsSync(credentialFile)) throw new Error('Refusing to overwrite existing demo credentials');

  const credentials = ['School-OS demo accounts', `Admin: admin / ${FRESH_CREDENTIALS.adminPassword}`, `Demo registration password: ${demoPassword}`];
  fs.writeFileSync(credentialFile, `${credentials.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  const addCredential = (line) => fs.appendFileSync(credentialFile, `${line}\n`);

  const classSpecs = [
    ['Basic 5A', 'DM-B5A', 'Basic 5'], ['Basic 6A', 'DM-B6A', 'Basic 6'],
    ['JHS 1A', 'DM-J1A', 'JHS 1'], ['JHS 2A', 'DM-J2A', 'JHS 2'],
  ];
  const classes = [];
  for (const [name, class_code, level] of classSpecs) {
    const class_name = existingClasses.some((row) => row.class_name.toLowerCase() === name.toLowerCase()) ? `${name} (Demo)` : name;
    classes.push(await request('/admin/classes', 'POST', { class_name, class_code, level, capacity: 35 }));
  }
  const subjects = [];
  for (const subject_name of ['English', 'Mathematics', 'Integrated Science', 'Social Studies', 'ICT', 'French']) {
    const existing = existingSubjects.find((row) => row.subject_name.toLowerCase() === subject_name.toLowerCase());
    subjects.push(existing || await request('/admin/subjects', 'POST', { subject_name }));
  }
  for (let classIndex = 0; classIndex < classes.length; classIndex += 1) {
    for (const term of ['Term 1', 'Term 2', 'Term 3']) {
      await request(`/admin/classes/${classes[classIndex].class_id}/tuition`, 'POST', {
        academic_year: year, term, amount_due: 450 + classIndex * 50,
      });
    }
  }

  const teacherSpecs = [
    ['Abena', 'Boateng'], ['Kwame', 'Owusu'], ['Akosua', 'Asante'], ['Kojo', 'Addo'], ['Esi', 'Adu'],
  ];
  const teachers = [];
  for (let index = 0; index < teacherSpecs.length; index += 1) {
    const [first_name, last_name] = teacherSpecs[index];
    const username = `demo.teacher${index + 1}`;
    const email = `${username}@example.invalid`;
    const phone = `02055501${String(index + 10).padStart(2, '0')}`;
    const teacher = await request('/admin/teachers', 'POST', {
      first_name, last_name, gender: index === 1 || index === 3 ? 'Male' : 'Female', phone, email,
    });
    const registration = await request('/auth/register', 'POST', {
      username, role: 'teacher', password: demoPassword, email, phone, first_name, last_name,
      employee_number: teacher.employee_number,
    }, null);
    if (index < 3) await request(`/admin/pending-registrations/${registration.request_id}/approve`, 'PUT', {});
    addCredential(`Teacher ${index + 1} (${index < 3 ? 'approved' : 'pending'}): ${username} / ${email}`);
    teachers.push({ ...teacher, username, email });
  }
  const assignmentSpecs = [
    [0, 0, 0], [0, 2, 0], [1, 1, 1], [1, 1, 2], [2, 2, 2], [2, 3, 3], [3, 4, 1],
  ];
  for (const [teacherIndex, subjectIndex, classIndex] of assignmentSpecs) {
    await request('/admin/assignments', 'POST', {
      teacher_id: teachers[teacherIndex].teacher_id, subject_id: subjects[subjectIndex].subject_id,
      class_id: classes[classIndex].class_id, academic_year: year, term: 'Term 1',
    });
  }

  const studentSpecs = [
    ['Ama', 'Mensah', 'Female', 0], ['Kofi', 'Mensah', 'Male', 0],
    ['Akua', 'Owusu', 'Female', 1], ['Yaw', 'Owusu', 'Male', 1],
    ['Abigail', 'Addo', 'Female', 1], ['Nana', 'Asare', 'Male', 2],
    ['Adjoa', 'Ofori', 'Female', 2], ['Kojo', 'Appiah', 'Male', 2],
    ['Efua', 'Agyeman', 'Female', 3], ['Kwesi', 'Arthur', 'Male', 3],
  ];
  const students = [];
  for (let index = 0; index < studentSpecs.length; index += 1) {
    const [first_name, last_name, gender, classIndex] = studentSpecs[index];
    students.push(await request('/admin/students', 'POST', {
      first_name, last_name, gender, date_of_birth: `201${index % 4}-05-15`,
      starting_class_id: classes[classIndex].class_id, starting_term: index >= 8 ? 'Term 2' : 'Term 1',
    }));
  }
  const parentSpecs = [
    ['Akosua', 'Mensah', [0, 1]], ['Yaw', 'Owusu', [2, 3]], ['Evelyn', 'Addo', [4]],
    ['Daniel', 'Asare', [5]], ['Patience', 'Ofori', [6]], ['Kwaku', 'Appiah', [7]],
    ['Martha', 'Agyeman', [8]], ['Felix', 'Arthur', [9]],
  ];
  for (let index = 0; index < parentSpecs.length; index += 1) {
    const [first_name, last_name, childIndexes] = parentSpecs[index];
    const username = `demo.parent${index + 1}`;
    const email = `${username}@example.invalid`;
    const phone = `02455501${String(index + 10).padStart(2, '0')}`;
    const relationship = 'Guardian';
    const parent = await request('/admin/parents', 'POST', {
      first_name, last_name, email, phone, relationship, gender: index % 2 ? 'Male' : 'Female',
    });
    for (const childIndex of childIndexes) {
      await request('/admin/parent-student', 'POST', {
        parent_id: parent.parent_id, student_id: students[childIndex].student_id, relationship,
      });
    }
    const student = students[childIndexes[0]];
    const registration = await request('/auth/register', 'POST', {
      username, role: 'parent', password: demoPassword, email, phone, first_name, last_name,
      student_first_name: student.first_name, student_last_name: student.last_name,
      student_admission_number: student.admission_number, parent_relationship: relationship,
    }, null);
    if (index < 5) await request(`/admin/pending-registrations/${registration.request_id}/approve`, 'PUT', {});
    addCredential(`Parent ${index + 1} (${index < 5 ? 'approved' : 'pending'}): ${username} / ${email}`);
  }

  for (const [studentIndex, classIndex, action, term] of [[3, 2, 'promote', 'Term 1'], [5, 3, 'promote', 'Term 1'], [0, 0, 'keep', 'Term 1']]) {
    await request(`/admin/students/${students[studentIndex].student_id}/reclassify`, 'POST', {
      action, to_class_id: action === 'keep' ? null : classes[classIndex].class_id, academic_year: year, term,
    });
  }
  const enrollments = await request('/admin/enrollments');
  const fees = await request('/admin/fees?fee_type=tuition');
  for (let index = 0; index < students.length; index += 1) {
    const studentEnrollments = enrollments.filter((row) => row.student_id === students[index].student_id);
    const fee = fees.find((row) => studentEnrollments.some((enrollment) => enrollment.enrollment_id === row.enrollment_id) && row.term === (index >= 8 ? 'Term 2' : 'Term 1'));
    if (!fee) throw new Error(`No starting-term tuition found for demo student ${index + 1}`);
    const due = Number(fee.amount_due);
    const amount_paid = index < 4 ? due : index < 8 ? Math.round(due / 2) : 0;
    if (amount_paid) await request(`/admin/fees/${fee.fee_id}`, 'PUT', {
      amount_paid, status: amount_paid === due ? 'paid' : 'partial',
    });
  }

  const teacherTokens = [];
  for (let index = 0; index < 3; index += 1) {
    teacherTokens.push(await login(teachers[index].username, 'teacher', teachers[index].email, demoPassword));
  }
  const homeworkSpecs = [
    [0, 0, 0, 'Reading comprehension'], [0, 2, 0, 'Plants and their environment'],
    [1, 1, 1, 'Fractions practice'], [1, 1, 2, 'Algebra foundations'],
    [2, 2, 2, 'The water cycle'], [2, 3, 3, 'Ghana and its communities'],
  ];
  for (const [teacherIndex, subjectIndex, classIndex, title] of homeworkSpecs) {
    await request('/teacher/homework', 'POST', {
      class_id: classes[classIndex].class_id, subject_id: subjects[subjectIndex].subject_id,
      title, description: 'Complete the exercise and bring your work to class.', due_date: '2026-12-18',
    }, teacherTokens[teacherIndex]);
  }
  const activeEnrollments = enrollments.filter((row) => row.status === 'active');
  for (const [teacherIndex, classIndex] of [[0, 0], [1, 1], [2, 2]]) {
    const enrollment = activeEnrollments.find((row) => row.class_id === classes[classIndex].class_id);
    if (enrollment) await request('/teacher/attendance', 'POST', {
      enrollment_id: enrollment.enrollment_id, date_attended: '2026-11-30', status: 'present',
    }, teacherTokens[teacherIndex]);
  }
  const gradeSettings = await request('/admin/grade-edit-status');
  if (!gradeSettings.grade_edit_enabled) await request('/admin/grade-edit-status', 'PUT', { enabled: true });
  try {
    for (const [teacherIndex, subjectIndex, classIndex, marks] of [[0, 0, 0, 82], [1, 1, 1, 74], [2, 2, 2, 88]]) {
      const enrollment = activeEnrollments.find((row) => row.class_id === classes[classIndex].class_id);
      if (!enrollment) continue;
      const grade = await request('/teacher/grades', 'POST', {
        enrollment_id: enrollment.enrollment_id, subject_id: subjects[subjectIndex].subject_id,
        term: enrollment.term, marks, grade_letter: marks >= 80 ? 'A' : 'B', remarks: 'Good progress',
      }, teacherTokens[teacherIndex]);
      await request(`/admin/pending-grade-changes/${grade.request_id}/approve`, 'PUT', {});
    }
  } finally {
    if (!gradeSettings.grade_edit_enabled) await request('/admin/grade-edit-status', 'PUT', { enabled: false });
  }
  for (const [teacherIndex, classIndex] of [[0, 0], [1, 1], [2, 2]]) {
    const contacts = await request(`/teacher/messages/parents?class_id=${classes[classIndex].class_id}`, 'GET', null, teacherTokens[teacherIndex]);
    const contact = contacts.find((row) => /^demo\.parent[1-5]$/.test(row.username));
    if (!contact) continue;
    const message = await request('/teacher/messages/private', 'POST', {
      class_id: classes[classIndex].class_id, recipient_id: contact.user_id,
      subject: 'Class update', body: 'Your child is making good progress. Thank you for your support.',
    }, teacherTokens[teacherIndex]);
    const parentToken = await login(contact.username, 'parent', contact.email, demoPassword);
    await request(`/parent/messages/${message.message_id}/reply`, 'POST', {
      body: 'Thank you for the update, teacher.',
    }, parentToken);
  }
  console.log('Demo seed finished. Credentials were saved locally in database/demo_credentials.txt.');
}

main().catch((error) => {
  console.error(`Demo seed stopped: ${error.message}`);
  console.error('Partial records may exist; review them before retrying.');
  process.exitCode = 1;
});
