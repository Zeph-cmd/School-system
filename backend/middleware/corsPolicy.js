function parseAllowedOrigins(value = '') {
  const origins = new Set();

  for (const entry of value.split(',').map((item) => item.trim()).filter(Boolean)) {
    let parsed;
    try {
      parsed = new URL(entry);
    } catch (error) {
      throw new Error('CORS_ALLOWED_ORIGINS must contain valid HTTP(S) origins');
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== entry) {
      throw new Error('CORS_ALLOWED_ORIGINS must contain origins only, without paths or trailing slashes');
    }
    origins.add(parsed.origin);
  }

  return origins;
}

function createCorsOptions(allowedOrigins) {
  return function corsOptionsForRequest(req, callback) {
    const origin = req.get('Origin');
    if (!origin) {
      return callback(null, { origin: false });
    }

    const requestOrigin = `${req.protocol}://${req.get('host')}`;
    const allowed = origin === requestOrigin || allowedOrigins.has(origin);
    return callback(null, { origin: allowed ? origin : false });
  };
}

const corsOptionsForRequest = createCorsOptions(
  parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS || '')
);

module.exports = { parseAllowedOrigins, createCorsOptions, corsOptionsForRequest };
