const logger = require('../utils/logger');
const { validationResult } = require('express-validator');

// Run after express-validator chains; returns 400 with field errors if invalid.
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      message: 'Validation failed',
      errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
      requestId: req.id,
    });
  }
  next();
};

// Central error handler — must be the last middleware.
// Preserves existing { message } response shape; adds requestId; never leaks stack traces.
const errorHandler = (err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  // Multer / body-parser style errors
  if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Payload too large';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
  } else if (err.name === 'MulterError') {
    status = 400;
    message = `File upload error: ${err.code}`;
  } else if (status >= 500) {
    // Never expose internals for 5xx
    message = 'Internal Server Error';
  }

  logger.error(`${req.method} ${req.originalUrl} -> ${status}: ${err.message}`, {
    requestId: req.id,
    stack: status >= 500 ? err.stack : undefined,
  });

  res.status(status).json({ message, requestId: req.id });
};

module.exports = { validate, errorHandler };
