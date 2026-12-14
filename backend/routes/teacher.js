const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const authorize = require('../middleware/role');
const teacher = require('../controllers/teacherController');
const attendance = require('../controllers/attendanceController');
const textOnlyMessage = require('../middleware/textOnlyMessage');

// All teacher routes require authentication + teacher role
router.use(authenticate, authorize('teacher'));

router.get('/profile', teacher.getProfile);
router.get('/assignments', teacher.getMyAssignments);
router.get('/students', teacher.getMyStudents);

// Attendance is restricted to the assigned main/assistant class teachers.
router.get('/attendance/classes', attendance.getTeacherAttendanceClasses);
router.get('/attendance/session', attendance.getTeacherAttendanceSession);
router.post('/attendance/session', attendance.saveTeacherAttendanceSession);
router.post('/attendance/session/takeover', attendance.takeOverTeacherAttendanceSession);

// Grades
router.get('/grades', teacher.getGrades);
router.get('/grades/edit-status', teacher.getGradeEditStatus);
router.post('/grades', teacher.enterGrade);

// Homework
router.get('/homework', teacher.getHomework);
router.get('/homework/deleted', teacher.getDeletedHomework);
router.post('/homework', teacher.createHomework);
router.put('/homework/:id', teacher.updateHomework);
router.delete('/homework/:id', teacher.deleteHomework);
router.post('/homework/deleted/:id/restore', teacher.restoreDeletedHomework);

// Messages (teacher <-> parents in assigned classes only)
router.get('/messages/parents', teacher.getMessageParents);
router.get('/messages/unread-count', teacher.getUnreadCount);
router.get('/messages', teacher.getMyMessages);
router.post('/messages/private', textOnlyMessage(['class_id', 'recipient_id', 'subject', 'body', 'message']), teacher.sendParentMessage);
router.get('/messages/:id/conversation', teacher.getMessageConversation);
router.post('/messages/:id/reply', textOnlyMessage(['body']), teacher.replyMessage);

module.exports = router;
