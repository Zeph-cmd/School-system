function textOnlyMessage(allowedFields) {
  const allowed = new Set(allowedFields);

  return (req, res, next) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Messages accept text only; file uploads are not supported.' });
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'A JSON message is required.' });
    }

    if (Object.keys(body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: 'Only text message fields are accepted; attachments are not supported.' });
    }

    for (const [field, value] of Object.entries(body)) {
      if (allowed.has(field) && ['subject', 'body', 'message'].includes(field)) {
        const limit = field === 'subject' ? 150 : 5000;
        if (typeof value !== 'string' || value.length > limit) {
          return res.status(400).json({
            error: field === 'subject'
              ? 'Subject must be text no longer than 150 characters.'
              : 'Message must be text no longer than 5000 characters.',
          });
        }
      }
    }

    return next();
  };
}

module.exports = textOnlyMessage;
