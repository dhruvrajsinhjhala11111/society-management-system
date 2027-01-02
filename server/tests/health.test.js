const request = require('supertest');
const app = require('../server');

describe('Health endpoints', () => {
  it('GET /api/health/live always returns ok', async () => {
    const res = await request(app).get('/api/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/health reports db status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('status');
    expect(res.body).toHaveProperty('db');
    expect(res.body).toHaveProperty('uptime');
    expect(res.body).toHaveProperty('timestamp');
    expect(res.body.db).toBe('connected');
    expect(res.headers['x-request-id']).toBeDefined();
  });
});
