import { PublicClientApplication } from '@azure/msal-browser';

export const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '33382835375-k7t3fojdcmetaukiqaodainjbvl1abju.apps.googleusercontent.com';

export const MICROSOFT_CLIENT_ID =
  import.meta.env.VITE_MICROSOFT_CLIENT_ID ||
  'bbc9a686-dc4b-474e-9b09-90233a0b674f';

// --- Google OAuth (Google Identity Services) ---
export const loadGoogleScript = () => {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      return resolve(window.google);
    }
    const existing = document.getElementById('google-gsi-client');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google));
      existing.addEventListener('error', (err) => reject(err));
      return;
    }
    const script = document.createElement('script');
    script.id = 'google-gsi-client';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.google);
    script.onerror = (err) => reject(new Error('Failed to load Google Sign-In SDK'));
    document.head.appendChild(script);
  });
};

export const loginWithGoogle = async () => {
  await loadGoogleScript();
  if (!window.google?.accounts?.oauth2) {
    throw new Error('Google Sign-In SDK is not initialized');
  }

  return new Promise((resolve, reject) => {
    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'openid email profile',
        callback: async (response) => {
          if (response.error) {
            return reject(new Error(response.error_description || response.error));
          }
          try {
            const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${response.access_token}` },
            });
            if (!userInfoRes.ok) {
              throw new Error(`Google UserInfo request failed (${userInfoRes.status})`);
            }
            const profile = await userInfoRes.json();
            resolve({
              provider: 'google',
              email: profile.email,
              name: profile.name || profile.given_name || profile.email?.split('@')[0],
              avatar: profile.picture || '',
              providerId: `google_${profile.sub}`,
            });
          } catch (fetchErr) {
            reject(fetchErr);
          }
        },
        error_callback: (error) => {
          reject(new Error(error?.message || 'Google Sign-In popup was closed or cancelled'));
        },
      });

      client.requestAccessToken({ prompt: 'select_account' });
    } catch (err) {
      reject(err);
    }
  });
};

// --- Microsoft OAuth (MSAL Browser) ---
const msalConfig = {
  auth: {
    clientId: MICROSOFT_CLIENT_ID,
    authority: 'https://login.microsoftonline.com/common',
    redirectUri: window.location.origin,
  },
  cache: {
    cacheLocation: 'sessionStorage',
    storeAuthStateInCookie: false,
  },
};

let msalInstance = null;
let msalInitPromise = null;

export const getMsalInstance = async () => {
  if (!msalInstance) {
    if (!msalInitPromise) {
      msalInstance = new PublicClientApplication(msalConfig);
      msalInitPromise = msalInstance.initialize().then(() => msalInstance);
    }
    return msalInitPromise;
  }
  return msalInstance;
};

export const loginWithMicrosoft = async () => {
  const pca = await getMsalInstance();
  const response = await pca.loginPopup({
    scopes: ['User.Read', 'openid', 'profile', 'email'],
    prompt: 'select_account',
  });

  const account = response.account;
  const email =
    account.username ||
    account.idTokenClaims?.email ||
    account.idTokenClaims?.preferred_username;
  const name =
    account.name ||
    account.idTokenClaims?.name ||
    email?.split('@')[0] ||
    'Microsoft User';
  const providerId = `microsoft_${
    account.homeAccountId ||
    account.localAccountId ||
    account.idTokenClaims?.oid ||
    account.idTokenClaims?.sub
  }`;

  return {
    provider: 'microsoft',
    email,
    name,
    avatar: '',
    providerId,
  };
};
