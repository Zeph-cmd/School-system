const rateLimit = require('express-rate-limit');

function createRateLimiter({ windowMs, limit, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    message: { error: 'Too many requests. Please try again later.' },
  });
}

const apiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 300,
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
});

const registrationLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
});

const authRecoveryLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
});

module.exports = {
  apiLimiter,
  loginLimiter,
  registrationLimiter,
  authRecoveryLimiter,
  createRateLimiter,
};
