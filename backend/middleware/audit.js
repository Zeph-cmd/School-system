const pool = require('../config/db');
const { scheduleTelegramAuditAlert } = require('../utils/telegramNotifications');

/**
 * Log an action to the audit_logs table.
 * Call this from controllers after any CREATE, UPDATE, or DELETE.
 */
async function logAction({ userId, username, action, tableName, recordId, oldData, newData, ip, requestPath }) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (user_id, username, action, table_name, record_id, old_data, new_data, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        userId || null,
        username || null,
        action,
        tableName,
        recordId || null,
        oldData ? JSON.stringify(oldData) : null,
        newData ? JSON.stringify(newData) : null,
        ip || null,
      ]
    );
  } catch (err) {
    // Don't let audit logging failures break the app
    console.error('Audit log error:', err.message);
  }
  scheduleTelegramAuditAlert({ action, tableName, recordId, requestPath });
}

/**
 * Express middleware that attaches an audit helper to req.
 * Usage in controller: await req.audit('CREATE', 'students', newStudent.student_id, null, newStudent);
 */
function auditMiddleware(req, res, next) {
  req.audit = (action, tableName, recordId, oldData, newData) => {
    const device = req.adminDevice || null;
    const meta = device
      ? {
          admin_access: {
            access_number: device.accessNumber,
            tag: `Device ${device.accessNumber}`,
            device_label: device.deviceLabel || null,
            device_hash: device.deviceHash ? device.deviceHash.slice(0, 16) : null,
            ip_address: req.ip || null,
            route: req.originalUrl || req.path,
            method: req.method,
          },
        }
      : req.adminAccessNumber
        ? {
            admin_access: {
              access_number: req.adminAccessNumber,
              tag: `Admin ${req.adminAccessNumber}`,
              route: req.originalUrl || req.path,
              method: req.method,
            },
          }
        : null;

    const mergedNewData = meta
      ? {
          ...(newData || {}),
          _meta: {
            ...((newData && typeof newData === 'object' && newData._meta) ? newData._meta : {}),
            ...meta,
          },
        }
      : newData;

    return logAction({
      userId: req.user?.user_id,
      username: req.user?.username,
      action,
      tableName,
      recordId,
      requestPath: (req.originalUrl || req.path || '').split('?')[0],
      oldData,
      newData: mergedNewData,
      ip: req.ip,
    });
  };
  next();
}

module.exports = { logAction, auditMiddleware };
