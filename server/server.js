const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const path = require('path');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const { validateEnv } = require('./config/env');
const requestId = require('./middleware/requestId');
const notFound = require('./middleware/notFound');
const { errorHandler } = require('./middleware/errorHandler');
const socketHandler = require('./socket');
const cron = require('node-cron');
const { generateMonthlyBills, markOverdueBills } = require('./utils/billingCalculator');

// Load env variables, then Google OAuth credentials from the client secret file
dotenv.config();
const { googleOAuth } = require('./config/googleOAuth');

// Remove sync connectDB and use async startServer below
const app = express();
const server = http.createServer(app);

// Socket.io setup
const liveAppOrigin = (process.env.CLIENT_URL || 'https://society-management-system-jade.vercel.app').replace(/\/+$/, '');
const allowedOrigins = [...new Set([
  'http://localhost:5173',
  'http://localhost:3000',
  liveAppOrigin,
  ...(googleOAuth.javascriptOrigins || []),
  ...(googleOAuth.redirectUris || []),
])];

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

// Make io accessible to routes
app.set('io', io);

// Initialize socket handler
socketHandler(io);

// Trust first proxy hop (Render/Vercel) so rate limiting sees real client IPs
app.set('trust proxy', 1);

// Security headers (CSP disabled — SPA uses inline styles; other helmet defaults kept)
app.use(helmet({ contentSecurityPolicy: false }));

// Unique request ID on every request
app.use(requestId);

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.RATE_LIMIT_MAX || 300,
  standardHeaders: true,
  legacyHeaders: false,
  // Never rate-limit health checks — Render/load balancers poll them frequently
  skip: (req) => req.originalUrl.startsWith('/api/health'),
  message: { message: 'Too many requests, please try again later.' },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.RATE_LIMIT_AUTH_MAX || 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts, please try again later.' },
});
const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests, please try again later.' },
});

// Middleware
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));

// Serve static uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Strict rate limits on credential/verification endpoints
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/auth/oauth/login', authLimiter);
app.use('/api/visitors/verify', verifyLimiter);
app.use('/api', apiLimiter);

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/properties', require('./routes/properties'));
app.use('/api/visitors', require('./routes/visitors'));
app.use('/api/billing', require('./routes/billing'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/notices', require('./routes/notices'));
app.use('/api/bookings', require('./routes/bookings'));
app.use('/api/notifications', require('./routes/notifications'));

// Health checks
const dbStateNames = ['disconnected', 'connected', 'connecting', 'disconnecting'];
app.get('/api/health/live', (req, res) => {
  res.json({ status: 'ok' });
});
app.get('/api/health', (req, res) => {
  const dbState = mongoose.connection.readyState;
  res.json({
    status: dbState === 1 ? 'ok' : 'degraded',
    db: dbStateNames[dbState] || 'unknown',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// Seeding logic
const seedDefaultData = async () => {
  try {
    const User = require('./models/User');
    const Property = require('./models/Property');
    const { Facility } = require('./models/Booking');
    const Notice = require('./models/Notice');

    let admin = await User.findOne({ email: 'admin@society.com' });
    if (!admin) {
      admin = await User.create({
        name: 'Admin Manager',
        email: 'admin@society.com',
        phone: '9999999999',
        password: 'admin123',
        role: 'admin',
        isVerified: true,
        verificationStatus: 'approved',
      });
      console.log('🌱 Admin user created');
    }

    let guard = await User.findOne({ email: 'guard@society.com' });
    if (!guard) {
      guard = await User.create({
        name: 'Rajesh Kumar',
        email: 'guard@society.com',
        phone: '9888888888',
        password: 'guard123',
        role: 'guard',
        isVerified: true,
        verificationStatus: 'approved',
      });
      console.log('🌱 Guard user created');
    }

    let tech = await User.findOne({ email: 'tech@society.com' });
    if (!tech) {
      tech = await User.create({
        name: 'Suresh Electrician',
        email: 'tech@society.com',
        phone: '9777777777',
        password: 'tech123',
        role: 'technician',
        isVerified: true,
        verificationStatus: 'approved',
      });
      console.log('🌱 Technician user created');
    }

    const blocks = ['A', 'B'];
    for (const block of blocks) {
      for (let floor = 1; floor <= 4; floor++) {
        for (let unit = 1; unit <= 4; unit++) {
          const flatNumber = `${floor}0${unit}`;
          const exists = await Property.findOne({ block, flatNumber });
          if (!exists) {
            await Property.create({
              block,
              flatNumber,
              type: unit <= 2 ? '2BHK' : '3BHK',
              sqFt: unit <= 2 ? 1100 : 1500,
              billingType: 'fixed',
              fixedRate: unit <= 2 ? 3000 : 4500,
            });
          }
        }
      }
    }

    let resident = await User.findOne({ email: 'resident@society.com' });
    if (!resident) {
      const prop = await Property.findOne({ block: 'A', flatNumber: '101' });
      resident = await User.create({
        name: 'Amit Sharma',
        email: 'resident@society.com',
        phone: '9666666666',
        password: 'resident123',
        role: 'resident',
        isVerified: true,
        verificationStatus: 'approved',
        propertyId: prop ? prop._id : null,
        familyMembers: [
          { name: 'Priya Sharma', phone: '9666666667', relation: 'Spouse' },
          { name: 'Rohit Sharma', phone: '9666666668', relation: 'Son' },
        ],
      });
      if (prop) {
        prop.ownerId = resident._id;
        prop.status = 'occupied';
        await prop.save();
      }
      console.log('🌱 Resident user created');
    }

    const facilities = [
      {
        name: 'Clubhouse',
        description: 'Premium clubhouse with lounge area, TV, and party hall',
        isPaid: true,
        pricePerSlot: 1500,
        availableSlots: [
          { start: '09:00', end: '11:00' },
          { start: '11:00', end: '13:00' },
          { start: '14:00', end: '16:00' },
          { start: '16:00', end: '18:00' },
          { start: '18:00', end: '20:00' },
          { start: '20:00', end: '22:00' },
        ],
        icon: 'clubhouse',
      },
      {
        name: 'Tennis Court',
        description: 'Outdoor tennis court with floodlights',
        isPaid: false,
        pricePerSlot: 0,
        availableSlots: [
          { start: '06:00', end: '07:00' },
          { start: '07:00', end: '08:00' },
          { start: '08:00', end: '09:00' },
          { start: '16:00', end: '17:00' },
          { start: '17:00', end: '18:00' },
          { start: '18:00', end: '19:00' },
        ],
        icon: 'tennis',
      },
      {
        name: 'Community Hall',
        description: 'Large community hall for events and gatherings',
        isPaid: true,
        pricePerSlot: 3000,
        availableSlots: [
          { start: '09:00', end: '13:00' },
          { start: '14:00', end: '18:00' },
          { start: '18:00', end: '22:00' },
        ],
        icon: 'hall',
      },
      {
        name: 'Swimming Pool',
        description: 'Temperature-controlled swimming pool with changing rooms',
        isPaid: false,
        pricePerSlot: 0,
        availableSlots: [
          { start: '06:00', end: '08:00' },
          { start: '08:00', end: '10:00' },
          { start: '16:00', end: '18:00' },
          { start: '18:00', end: '20:00' },
        ],
        icon: 'pool',
      },
      {
        name: 'Gym',
        description: 'Fully equipped fitness center',
        isPaid: false,
        pricePerSlot: 0,
        availableSlots: [
          { start: '06:00', end: '08:00' },
          { start: '08:00', end: '10:00' },
          { start: '16:00', end: '18:00' },
          { start: '18:00', end: '20:00' },
          { start: '20:00', end: '22:00' },
        ],
        icon: 'gym',
      },
    ];

    for (const fac of facilities) {
      const exists = await Facility.findOne({ name: fac.name });
      if (!exists) await Facility.create(fac);
    }

    const existingNotice = await Notice.findOne({
      $or: [
        { title: 'Welcome to Dwarkesh Ratna Housing Society' },
        { title: 'Welcome to GateKeeper Society Management' },
      ],
    });
    if (!existingNotice) {
      await Notice.create({
        title: 'Welcome to Dwarkesh Ratna Housing Society',
        content: 'Welcome to the Dwarkesh Ratna Society Management Portal! This platform will help us manage our community better. You can now pay maintenance bills online, book facilities, raise complaints, and manage visitor access - all from your phone!',
        category: 'general',
        isPinned: true,
        authorId: admin._id,
      });
    }

    try {
      await generateMonthlyBills();
      console.log('🌱 Monthly maintenance bills seeded');
    } catch (bErr) {
      console.warn('Bill seed warning:', bErr.message);
    }

    return {
      admin: { email: 'admin@society.com', password: 'admin123' },
      resident: { email: 'resident@society.com', password: 'resident123' },
      guard: { email: 'guard@society.com', password: 'guard123' },
      technician: { email: 'tech@society.com', password: 'tech123' },
    };
  } catch (error) {
    console.error('Seed error:', error);
    throw error;
  }
};

// Seed default data endpoint
app.post('/api/seed', async (req, res) => {
  try {
    const credentials = await seedDefaultData();
    res.json({
      message: 'Seed data created successfully',
      credentials,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Cron Jobs (skipped in tests)
if (process.env.NODE_ENV !== 'test') {
  cron.schedule('0 0 1 * *', async () => {
    console.log('🕐 Running monthly bill generation...');
    await generateMonthlyBills();
  });

  cron.schedule('0 9 * * *', async () => {
    console.log('🕐 Checking for overdue bills...');
    await markOverdueBills();
  });
}

// 404 for unmatched API routes, then central error handler
app.use(notFound);
app.use(errorHandler);

// Start Server asynchronously
const startServer = async () => {
  try {
    validateEnv();
    await connectDB();
    await seedDefaultData();

    const PORT = process.env.PORT || 5000;

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`❌ Port ${PORT} is already in use by another running process.`);
        console.error(`👉 Close the process using port ${PORT} or change PORT in .env.`);
      } else {
        console.error('❌ Server error:', err.message);
      }
      process.exit(1);
    });

    server.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`📡 API: http://localhost:${PORT}/api`);
      console.log(`🔌 WebSocket ready`);
      if (googleOAuth.configured) {
        console.log(`🔑 Google Sign-In loaded (project ${googleOAuth.projectId})`);
      } else {
        console.warn('⚠️  Google client secret file was not found. Google Sign-In is not configured.');
      }
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  }
};

// Export app for tests; only boot the server outside the test environment
module.exports = app;

if (process.env.NODE_ENV !== 'test') {
  // Graceful shutdown handlers for nodemon and process termination
  const handleGracefulShutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };

  process.once('SIGUSR2', () => {
    server.close(() => {
      process.kill(process.pid, 'SIGUSR2');
    });
  });
  process.on('SIGINT', handleGracefulShutdown);
  process.on('SIGTERM', handleGracefulShutdown);

  startServer();
}

