const logger = require('../utils/logger');

// JSON 404 for unmatched API routes (must be mounted after all routes).
const notFound = (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({
      message: 'Route not found',
      requestId: req.id,
    });
  }
  next();
};

module.exports = notFound;
