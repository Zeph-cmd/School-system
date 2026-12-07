const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const {
	register,
	login,
	me,
	adminForgotPassword,
	forgotCredentials,
	parentForgotPassword,
	getAcademicYear,
} = require('../controllers/authController');
const {
	loginLimiter,
	registrationLimiter,
	authRecoveryLimiter,
} = require('../middleware/rateLimits');

router.post('/register', registrationLimiter, register);
router.post('/login', loginLimiter, login);
router.get('/me', authenticate, me);
router.get('/academic-year', authenticate, getAcademicYear);
router.post('/admin/forgot-password', authRecoveryLimiter, adminForgotPassword);
router.post('/forgot-credentials', authRecoveryLimiter, forgotCredentials);
router.post('/parent/forgot-password', authRecoveryLimiter, parentForgotPassword);

module.exports = router;
