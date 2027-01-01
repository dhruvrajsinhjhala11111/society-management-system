const fs = require('fs');
const path = require('path');

const SECRET_FILENAME =
  'client_secret_2_1054710917295-g635fudfj4e2m5ib87uenqba05i6goq8.apps.googleusercontent.com.json';

const searchRoots = () => [
  path.resolve(__dirname, '..', '..'),
  path.resolve(process.cwd()),
  path.resolve(process.cwd(), '..'),
];

const findSecretFile = () => {
  const explicit = process.env.GOOGLE_CLIENT_SECRET_FILE;
  if (explicit && fs.existsSync(explicit)) return explicit;

  for (const root of searchRoots()) {
    const exact = path.join(root, SECRET_FILENAME);
    if (fs.existsSync(exact)) return exact;
  }

  for (const root of searchRoots()) {
    if (!fs.existsSync(root)) continue;
    const match = fs
      .readdirSync(root)
      .find((name) => name.startsWith('client_secret') && name.endsWith('.json'));
    if (match) return path.join(root, match);
  }

  return null;
};

const loadGoogleOAuth = () => {
  const filePath = findSecretFile();

  if (!filePath) {
    return {
      configured: false,
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      projectId: process.env.GOOGLE_PROJECT_ID || '',
      authUri: 'https://accounts.google.com/o/oauth2/auth',
      tokenUri: 'https://oauth2.googleapis.com/token',
      redirectUris: [],
      javascriptOrigins: [],
      source: 'env',
    };
  }

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const web = raw.web || raw.installed || {};

  const config = {
    configured: Boolean(web.client_id),
    clientId: web.client_id || '',
    clientSecret: web.client_secret || '',
    projectId: web.project_id || '',
    authUri: web.auth_uri || 'https://accounts.google.com/o/oauth2/auth',
    tokenUri: web.token_uri || 'https://oauth2.googleapis.com/token',
    redirectUris: web.redirect_uris || [],
    javascriptOrigins: web.javascript_origins || [],
    source: filePath,
  };

  if (config.clientId) process.env.GOOGLE_CLIENT_ID = config.clientId;
  if (config.clientSecret) process.env.GOOGLE_CLIENT_SECRET = config.clientSecret;
  if (config.projectId) process.env.GOOGLE_PROJECT_ID = config.projectId;

  return config;
};

const googleOAuth = loadGoogleOAuth();

const publicGoogleConfig = () => ({
  clientId: googleOAuth.clientId,
  projectId: googleOAuth.projectId,
  authUri: googleOAuth.authUri,
  tokenUri: googleOAuth.tokenUri,
  redirectUris: googleOAuth.redirectUris,
  javascriptOrigins: googleOAuth.javascriptOrigins,
});

module.exports = { googleOAuth, publicGoogleConfig };
