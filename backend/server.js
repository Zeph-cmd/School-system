require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const { auditMiddleware } = require('./middleware/audit');
const { apiLimiter } = require('./middleware/rateLimits');
const { corsOptionsForRequest } = require('./middleware/corsPolicy');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const teacherRoutes = require('./routes/teacher');
const parentRoutes = require('./routes/parent');
const assistantRoutes = require('./routes/assistant');
const telegramRoutes = require('./routes/telegram');

const app = express();
const trustedProxyHops = Number(process.env.TRUST_PROXY_HOPS || 1);
if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
}
app.set('trust proxy', trustedProxyHops);
const APP_USER_AGENT = (process.env.APP_USER_AGENT || 'FreeSchoolManagementApp/1.0').toLowerCase();

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

function isAllowedClient(req) {
  const userAgent = String(req.get('User-Agent') || '').toLowerCase();
  // Official Android WebView app
  if (userAgent.includes(APP_USER_AGENT)) {
    return true;
  }
  // Android Chrome is the supported browser-based PWA install path.
  if (userAgent.includes('android') && userAgent.includes('chrome/')) {
    return true;
  }
  // iOS Safari devices (PWA "Add to Home Screen" install path)
  if (userAgent.includes('iphone') || userAgent.includes('ipad')) {
    return true;
  }
  return false;
}

function sendRestrictedAccess(res) {
  return res.status(403).sendFile(path.join(__dirname, '..', 'frontend', 'access-restricted.html'));
}

// Middleware
app.use(cors(corsOptionsForRequest));
app.use('/api', apiLimiter);
app.use(express.json());
app.use(auditMiddleware);
app.use('/telegram', telegramRoutes);

app.use((req, res, next) => {
  if (req.path === '/access-restricted.html') {
    return next();
  }

  if (isAllowedClient(req)) {
    return next();
  }

  if (req.path.startsWith('/api/')) {
    return res.status(403).json({
      error: 'Access restricted. Please contact the school for the official mobile app.',
    });
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return sendRestrictedAccess(res);
  }

  return res.status(403).json({
    error: 'Access restricted. Please contact the school for the official mobile app.',
  });
});

// Serve static frontend files
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/teacher', teacherRoutes);
app.use('/api/parent', parentRoutes);
app.use('/api/assistant', assistantRoutes);

// Frontend route shortcuts
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'login.html'));
});
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'admin', 'index.html'));
});
app.get('/teacher', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'teacher', 'index.html'));
});
app.get('/parent', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'parent', 'index.html'));
});

// Health check
app.get('/api/health', async (req, res) => {
  try {
    const pool = require('./config/db');
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', database: 'disconnected' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Admin dashboard: http://localhost:${PORT}/admin`);
  console.log(`Teacher dashboard: http://localhost:${PORT}/teacher`);
  console.log(`Parent dashboard: http://localhost:${PORT}/parent`);
});
