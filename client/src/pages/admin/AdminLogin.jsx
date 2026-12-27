import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { seedAPI } from '../../services/api';
import societyLogo from '../../assets/logo.png';
import ForgotPasswordModal from '../../components/ForgotPasswordModal';
import SocialOAuthConsentModal from '../../components/SocialOAuthConsentModal';
import { FcGoogle } from 'react-icons/fc';
import { BsMicrosoft } from 'react-icons/bs';
import { loginWithGoogle, loginWithMicrosoft } from '../../services/oauthService';
import {
  HiOutlineShieldCheck, HiOutlineLockClosed, HiOutlineEnvelope,
  HiOutlineUserGroup, HiOutlineKey, HiOutlineArrowRight,
  HiOutlineExclamationCircle, HiOutlineSparkles,
} from 'react-icons/hi2';

const AdminLogin = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [seeding, setSeeding] = useState(false);

  // Modals
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [socialModalProvider, setSocialModalProvider] = useState(null); // 'google' | 'microsoft'
  const [socialLoading, setSocialLoading] = useState(false);

  const { login, oauthLogin } = useAuth();
  const navigate = useNavigate();

  const handleRoleRedirect = (role) => {
    switch (role) {
      case 'admin': navigate('/admin'); break;
      case 'guard': navigate('/guard'); break;
      case 'technician': navigate('/technician'); break;
      case 'resident':
        // If resident logged in on admin portal, guide them to resident dashboard
        navigate('/resident');
        break;
      default: navigate('/');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const userData = await login(email.trim(), password);

      // Verify role
      if (userData.role === 'resident') {
        setError('This is a Resident account. Please use the Resident Portal.');
        return;
      }

      handleRoleRedirect(userData.role);
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid administrative credentials. Please check email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthAuthorize = async (payload) => {
    const userData = await oauthLogin({
      ...payload,
      portal: 'admin',
    });
    setSocialModalProvider(null);
    handleRoleRedirect(userData.role);
  };

  const handleOAuthSignIn = async (provider) => {
    setSocialLoading(true);
    setError('');
    try {
      let payload;
      if (provider === 'google') {
        payload = await loginWithGoogle();
      } else if (provider === 'microsoft') {
        payload = await loginWithMicrosoft();
      }
      if (payload) {
        await handleOAuthAuthorize(payload);
      }
    } catch (err) {
      console.warn(`Direct ${provider} sign-in failed, falling back to verification modal:`, err);
      // Fallback to interactive consent modal for simulation / verification
      setSocialModalProvider(provider);
    } finally {
      setSocialLoading(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await seedAPI.seed();
      setEmail('admin@society.com');
      setPassword('admin123');
    } catch (err) {
      setError('Seeding demo data failed.');
    } finally {
      setSeeding(false);
    }
  };

  const fillQuickCredentials = (roleEmail, rolePass) => {
    setEmail(roleEmail);
    setPassword(rolePass);
    setError('');
  };

  return (
    <div className="login-page" style={{
      background: 'radial-gradient(ellipse at top, #0f172a 0%, #030712 100%)',
    }}>
      <div className="login-container" style={{ maxWidth: 450 }}>
        <div
          className="login-card animate-slide-up"
          style={{
            background: 'rgba(15, 23, 42, 0.85)',
            border: '1px solid rgba(56, 189, 248, 0.2)',
            boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.7)',
          }}
        >
          {/* Logo & Portal Branding */}
          <div className="login-logo" style={{ marginBottom: 22 }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#ded7c8',
              padding: '10px 18px',
              borderRadius: 'var(--radius-lg)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
              border: '1px solid rgba(255,255,255,0.2)',
              marginBottom: 14,
            }}>
              <img
                src={societyLogo}
                alt="Dwarkesh Ratna"
                style={{
                  height: 52,
                  width: 'auto',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </div>

            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'rgba(56, 189, 248, 0.12)',
              color: '#38bdf8',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              borderRadius: 20,
              padding: '3px 12px',
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: 0.8,
              textTransform: 'uppercase',
              marginBottom: 8,
            }}>
              <HiOutlineShieldCheck style={{ fontSize: '0.95rem' }} /> Staff & Management Portal
            </div>

            <h1 style={{
              fontSize: '1.45rem',
              fontWeight: 800,
              margin: '2px 0 4px',
              background: 'linear-gradient(135deg, #f8fafc 0%, #94a3b8 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}>
              Dwarkesh Ratna CHS
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#94a3b8' }}>
              Administrative, Security & Operations Console
            </p>
          </div>

          {/* Access Policy Notice */}
          <div style={{
            background: 'rgba(30, 41, 59, 0.7)',
            border: '1px solid rgba(148, 163, 184, 0.15)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 14px',
            marginBottom: 20,
            fontSize: '0.78rem',
            color: '#cbd5e1',
            lineHeight: 1.45,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
          }}>
            <HiOutlineLockClosed style={{ fontSize: '1.25rem', color: '#38bdf8', flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong style={{ color: '#f1f5f9', display: 'block', marginBottom: 2 }}>
                Restricted Administrative Portal
              </strong>
              Staff accounts (Admin, Guard, Technician) are provisioned directly by the Society Management Committee.
            </div>
          </div>

          {error && (
            <div style={{
              background: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
              borderRadius: 'var(--radius-md)',
              padding: '10px 14px',
              marginBottom: 16,
              fontSize: '0.82rem',
              color: 'var(--danger-400)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}>
              <HiOutlineExclamationCircle style={{ fontSize: '1.1rem', flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* Social Sign-In for Bound Staff Accounts */}
          <div style={{ marginBottom: 18 }}>
            <div style={{
              fontSize: '0.74rem',
              color: 'var(--text-tertiary)',
              marginBottom: 8,
              textAlign: 'center',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
              fontWeight: 600,
            }}>
              Sign In with Bound Enterprise Account:
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: 12,
              marginBottom: 16,
            }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => handleOAuthSignIn('google')}
                disabled={socialLoading}
                title="Google Workspace Single Sign-On"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '10px 14px',
                  borderColor: 'rgba(255,255,255,0.15)',
                  background: 'rgba(255,255,255,0.04)',
                  fontSize: '0.88rem',
                  fontWeight: 500,
                }}
              >
                <FcGoogle style={{ fontSize: '1.25rem' }} /> Google
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={() => handleOAuthSignIn('microsoft')}
                disabled={socialLoading}
                title="Microsoft Entra ID Single Sign-On"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '10px 14px',
                  borderColor: 'rgba(255,255,255,0.15)',
                  background: 'rgba(255,255,255,0.04)',
                  fontSize: '0.88rem',
                  fontWeight: 500,
                }}
              >
                <BsMicrosoft style={{ fontSize: '1.15rem', color: '#00a4ef' }} /> Microsoft
              </button>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              margin: '14px 0',
              color: 'var(--text-tertiary)',
              fontSize: '0.72rem',
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}>
              <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
              <span style={{ padding: '0 10px' }}>Or Staff Credentials</span>
              <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.1)' }} />
            </div>
          </div>

          {/* Login Form */}
          <form onSubmit={handleSubmit}>
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>Staff Email Address</label>
              <div style={{ position: 'relative' }}>
                <HiOutlineEnvelope style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-tertiary)',
                  fontSize: '1.1rem',
                }} />
                <input
                  type="email"
                  className="form-control"
                  style={{ paddingLeft: 38 }}
                  placeholder="admin@society.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  required
                />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <label style={{ fontSize: '0.82rem', color: '#cbd5e1', margin: 0 }}>Password</label>
                <button
                  type="button"
                  onClick={() => setForgotModalOpen(true)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#38bdf8',
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              <div style={{ position: 'relative' }}>
                <HiOutlineKey style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-tertiary)',
                  fontSize: '1.1rem',
                }} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  className="form-control"
                  style={{ paddingLeft: 38 }}
                  placeholder="Enter staff password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              style={{
                width: '100%',
                marginTop: 14,
                background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                borderColor: '#0284c7',
              }}
              disabled={loading}
            >
              {loading ? <span className="loading-spinner" /> : 'Sign In to Management Console'}
            </button>
          </form>

          {/* Quick Demo Staff Credentials Selector */}
          <div style={{
            marginTop: 20,
            padding: '12px',
            background: 'rgba(255,255,255,0.03)',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed rgba(255,255,255,0.15)',
          }}>
            <div style={{
              fontSize: '0.74rem',
              color: '#94a3b8',
              marginBottom: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <span>⚡ Quick Demo Staff Sign-In:</span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ fontSize: '0.7rem', padding: '2px 6px' }}
                onClick={handleSeed}
                disabled={seeding}
              >
                {seeding ? 'Seeding...' : '🌱 Seed Data'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ fontSize: '0.74rem', padding: '6px 4px', textAlign: 'center' }}
                onClick={() => fillQuickCredentials('admin@society.com', 'admin123')}
              >
                👑 Admin
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ fontSize: '0.74rem', padding: '6px 4px', textAlign: 'center' }}
                onClick={() => fillQuickCredentials('guard@society.com', 'guard123')}
              >
                🛡️ Gate Guard
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ fontSize: '0.74rem', padding: '6px 4px', textAlign: 'center' }}
                onClick={() => fillQuickCredentials('tech@society.com', 'tech123')}
              >
                🔧 Technician
              </button>
            </div>
          </div>

          {/* Switcher back to Resident Portal */}
          <div style={{
            marginTop: 20,
            paddingTop: 16,
            borderTop: '1px solid rgba(255,255,255,0.1)',
            textAlign: 'center',
          }}>
            <p style={{ margin: '0 0 6px', fontSize: '0.82rem', color: '#94a3b8' }}>
              Looking for Society Resident Services?
            </p>
            <Link
              to="/login"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                color: '#34d399',
                fontSize: '0.85rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <span>Switch to Resident Portal</span>
              <HiOutlineArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      <ForgotPasswordModal
        isOpen={forgotModalOpen}
        onClose={() => setForgotModalOpen(false)}
        initialEmail={email}
        onSuccess={(resetEmail) => {
          setEmail(resetEmail);
          setPassword('');
        }}
      />

      {/* Social OAuth Enterprise Consent Modal */}
      <SocialOAuthConsentModal
        isOpen={!!socialModalProvider}
        provider={socialModalProvider || 'google'}
        portal="admin"
        onClose={() => setSocialModalProvider(null)}
        onAuthorize={handleOAuthAuthorize}
      />
    </div>
  );
};

export default AdminLogin;
