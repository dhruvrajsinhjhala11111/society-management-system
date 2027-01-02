// Startup environment validation. Fails closed on missing/weak required secrets.
const validateEnv = () => {
  const errors = [];
  const warnings = [];
  const isProd = process.env.NODE_ENV === 'production';

  // JWT secret is mandatory everywhere — never auto-generate
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    errors.push('JWT_SECRET is required');
  } else if (jwtSecret.length < 16) {
    errors.push('JWT_SECRET is too weak (minimum 16 characters)');
  }

  // MongoDB: required in production; optional elsewhere (local/memory fallback allowed only outside production)
  if (isProd && !process.env.MONGO_URI) {
    errors.push('MONGO_URI is required in production');
  } else if (!process.env.MONGO_URI) {
    warnings.push('MONGO_URI not set — falling back to local/in-memory MongoDB (non-production only)');
  }

  // Optional integrations — warn only
  const optional = [
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS',
    'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
    'MICROSOFT_CLIENT_ID',
    'JIOONEPAY_MERCHANT_ID', 'JIOONEPAY_SECRET_KEY',
  ];
  const missingOptional = optional.filter((k) => !process.env[k]);
  if (missingOptional.length) {
    warnings.push(`Optional env vars not set: ${missingOptional.join(', ')}`);
  }

  warnings.forEach((w) => console.warn(`⚠️  env: ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`❌ env: ${e}`));
    throw new Error(`Environment validation failed: ${errors.join('; ')}`);
  }
};

module.exports = { validateEnv };
