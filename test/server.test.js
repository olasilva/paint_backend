import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'legend-paints-api-'));
const dbFile = path.join(tempDir, 'db.json');
fs.writeFileSync(dbFile, JSON.stringify({
  products: [{
    id: 'existing-product',
    name: 'Old name',
    category: 'interior',
    description: 'Existing product',
    image: '',
    featured: false,
    createdAt: new Date().toISOString(),
  }],
  colors: [],
  posts: [],
  quotes: [],
}));

process.env.DB_FILE = dbFile;
process.env.VERCEL = '1';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.ADMIN_EMAIL = 'admin@example.com';
process.env.ADMIN_PASSWORD = 'test-password';

const { default: app } = await import('../server.js');
let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server.closeAllConnections();
  await closed;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('customers can submit a quote and admins can manage quotes and products', async () => {
  const invalidQuote = await fetch(`${baseUrl}/api/quotes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
  assert.equal(invalidQuote.status, 400);

  const quoteResponse = await fetch(`${baseUrl}/api/quotes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Customer', phone: '+2348012345678', details: 'Paint a home' }),
  });
  assert.equal(quoteResponse.status, 201);
  const { quote } = await quoteResponse.json();

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'test-password' }),
  });
  assert.equal(loginResponse.status, 200);
  const { token } = await loginResponse.json();
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const adminQuotes = await fetch(`${baseUrl}/api/admin/quotes`, { headers: authHeaders });
  assert.equal((await adminQuotes.json())[0].id, quote.id);

  const replyResponse = await fetch(`${baseUrl}/api/admin/quotes/${quote.id}/reply`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ reply: 'We will contact you shortly.', replyChannel: 'email' }),
  });
  assert.equal(replyResponse.status, 200);

  const invalidProduct = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: 'null',
  });
  assert.equal(invalidProduct.status, 400);

  const createResponse = await fetch(`${baseUrl}/api/products`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ name: 'New product', category: 'interior', description: 'New description' }),
  });
  assert.equal(createResponse.status, 201);
  const createdProduct = await createResponse.json();

  const updateResponse = await fetch(`${baseUrl}/api/products/${createdProduct.id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ name: 'Corrected name' }),
  });
  assert.equal((await updateResponse.json()).name, 'Corrected name');

  const rejectedUpdate = await fetch(`${baseUrl}/api/products/${createdProduct.id}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({ name: '' }),
  });
  assert.equal(rejectedUpdate.status, 400);

  const productAfterRejectedUpdate = await fetch(`${baseUrl}/api/products/${createdProduct.id}`);
  assert.equal((await productAfterRejectedUpdate.json()).name, 'Corrected name');
});
