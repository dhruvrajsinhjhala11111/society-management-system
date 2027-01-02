const request = require('supertest');
const app = require('../server');
const User = require('../models/User');

beforeEach(async () => {
  await global.cleanDb();
});

const validRegister = {
  name: 'Test Resident',
  email: 'resident@test.com',
  phone: '9876543210',
  password: 'password123',
};

describe('Auth validation', () => {
  it('rejects invalid email on register', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...validRegister, email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
  });

  it('rejects short password on register', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...validRegister, password: '123' });
    expect(res.status).toBe(400);
  });

  it('rejects missing fields on login', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@b.com' });
    expect(res.status).toBe(400);
  });

  it('rejects invalid OTP format on reset-password', async () => {
    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'a@b.com', otp: '12', newPassword: 'password123' });
    expect(res.status).toBe(400);
  });

  it('register → login → /me happy path', async () => {
    const reg = await request(app).post('/api/auth/register').send(validRegister);
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeDefined();
    expect(reg.body.role).toBe('resident');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'RESIDENT@test.com', password: 'password123' }); // mixed case — normalizeEmail should handle
    expect(login.status).toBe(200);
    expect(login.body.token).toBeDefined();

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe('resident@test.com');
  });

  it('login with wrong password returns 401', async () => {
    await request(app).post('/api/auth/register').send(validRegister);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'resident@test.com', password: 'wrongpass' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('register rejects non-resident role publicly', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...validRegister, role: 'admin' });
    expect(res.status).toBe(403);
  });
});
