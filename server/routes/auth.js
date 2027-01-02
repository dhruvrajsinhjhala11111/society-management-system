const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/errorHandler');
const upload = require('../middleware/upload');
const { publicGoogleConfig } = require('../config/googleOAuth');
const {
  register, login, getMe, updateProfile, uploadAvatar, selectFlat,
  getPendingUsers, verifyUser, getAllUsers,
  createUserByAdmin, updateUserByAdmin, deleteUserByAdmin,
  addFamilyMember, removeFamilyMember, getEmailLogs,
  oauthLogin, bindOAuthProvider, unbindOAuthProvider,
  forgotPassword, resetPassword,
} = require('../controllers/authController');

// Validation rules — kept consistent with authController checks and the Login/Register UI
const emailRule = body('email')
  .isEmail().withMessage('A valid email address is required')
  .normalizeEmail();
const passwordRule = body('password')
  .isLength({ min: 6 }).withMessage('Password must be at least 6 characters');

// Public routes
router.get('/oauth/google-config', (req, res) => {
  const config = publicGoogleConfig();
  if (!config.clientId) {
    return res.status(503).json({ message: 'Google Sign-In is not configured.' });
  }
  res.json(config);
});
router.post('/register', [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
  emailRule,
  body('phone').trim().isLength({ min: 10, max: 15 }).withMessage('Phone number must be 10-15 digits'),
  passwordRule,
  validate,
], register);
router.post('/login', [
  emailRule,
  body('password').notEmpty().withMessage('Password is required'),
  validate,
], login);
router.post('/oauth/login', oauthLogin);
router.post('/forgot-password', [
  emailRule,
  validate,
], forgotPassword);
router.post('/reset-password', [
  emailRule,
  body('otp').trim().isLength({ min: 6, max: 6 }).withMessage('Verification code must be 6 digits'),
  body('newPassword').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  validate,
], resetPassword);

// Protected routes (Self-Profile & Account & OAuth Binding)
router.post('/oauth/bind', protect, bindOAuthProvider);
router.delete('/oauth/unbind/:provider', protect, unbindOAuthProvider);

// Protected routes (Self-Profile & Account)
router.get('/me', protect, getMe);
router.put('/profile', protect, (req, res, next) => {
  req.uploadSubDir = 'avatars';
  next();
}, upload.single('avatar'), updateProfile);
router.post('/avatar', protect, (req, res, next) => {
  req.uploadSubDir = 'avatars';
  next();
}, upload.single('avatar'), uploadAvatar);
router.put('/select-flat', protect, (req, res, next) => {
  req.uploadSubDir = 'verification';
  next();
}, upload.array('documents', 5), selectFlat);
router.post('/family', protect, addFamilyMember);
router.delete('/family/:memberId', protect, removeFamilyMember);

// Admin routes (User Management & Modification)
router.get('/pending-users', protect, authorize('admin'), getPendingUsers);
router.put('/verify/:userId', protect, authorize('admin'), verifyUser);
router.get('/users', protect, authorize('admin'), getAllUsers);
router.get('/email-logs', protect, authorize('admin'), getEmailLogs);
router.post('/users', protect, authorize('admin'), (req, res, next) => {
  req.uploadSubDir = 'avatars';
  next();
}, upload.single('avatar'), createUserByAdmin);
router.put('/users/:id', protect, authorize('admin'), (req, res, next) => {
  req.uploadSubDir = 'avatars';
  next();
}, upload.single('avatar'), updateUserByAdmin);
router.delete('/users/:id', protect, authorize('admin'), deleteUserByAdmin);

module.exports = router;
