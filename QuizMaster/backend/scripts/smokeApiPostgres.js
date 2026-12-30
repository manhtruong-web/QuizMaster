import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import jwt from 'jsonwebtoken';
import { db, sql } from '../src/db.js';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to run the PostgreSQL API smoke check.');
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET must be available from the ignored backend .env file.');

const pool = await db();
const teacherResult = await pool.request().query("SELECT TOP 1 Id FROM Users WHERE Role='teacher' ORDER BY Id");
const attemptResult = await pool.request().query("SELECT TOP 1 a.Id,a.StudentId FROM ExamAttempts a WHERE a.Status IN ('submitted','expired') AND EXISTS(SELECT 1 FROM AttemptQuestions aq WHERE aq.AttemptId=a.Id) ORDER BY a.Id DESC");
assert.ok(teacherResult.recordset[0]?.Id, 'No teacher account found in migrated data.');
assert.ok(attemptResult.recordset[0]?.StudentId, 'No submitted attempt snapshot found in migrated data.');
await pool.pool.end();

const port = 20000 + Math.floor(Math.random() * 20000);
const server = spawn(process.execPath, ['src/server.js'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
  stdio: ['ignore','pipe','pipe'],
  windowsHide: true
});
let serverOutput = '';
server.stdout.on('data', chunk => { serverOutput += chunk.toString(); });
server.stderr.on('data', chunk => { serverOutput += chunk.toString(); });

const base = `http://127.0.0.1:${port}`;
const request = async (path, token, init = {}) => fetch(`${base}${path}`, {
  ...init,
  headers: { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
});
const teacherToken = jwt.sign({ id: teacherResult.recordset[0].Id, role: 'teacher' }, process.env.JWT_SECRET);
const studentToken = jwt.sign({ id: attemptResult.recordset[0].StudentId, role: 'student' }, process.env.JWT_SECRET);

try {
  let health;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error(`Backend exited during startup: ${serverOutput}`);
    try { health = await request('/api/health'); if (health.ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.equal(health?.status, 200, 'Database health endpoint did not return 200.');
  assert.equal((await health.json()).database, 'connected');

  const login = await request('/api/auth/login', null, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'quizmaster-cloud-smoke@invalid.example', password: 'not-a-real-password' })
  });
  assert.equal(login.status, 401, 'Invalid smoke credentials should be rejected after querying Users.');
  for (const path of ['/api/subjects','/api/questions/counts','/api/questions?search=logic','/api/question-imports','/api/exams']) {
    const response = await request(path, teacherToken);
    assert.equal(response.status, 200, `${path} failed (${response.status}).`);
  }
  const history = await request('/api/attempts/history', studentToken);
  assert.equal(history.status, 200, 'Student history route failed.');
  const review = await request(`/api/attempts/${attemptResult.recordset[0].Id}/review`, studentToken);
  assert.equal(review.status, 200, 'Attempt review route failed.');
  const reviewBody = await review.json();
  assert.ok(Array.isArray(reviewBody.questions), 'Attempt review did not return its snapshot questions.');
  console.log(`PostgreSQL API smoke passed: health, login query, subjects, question filters/counts, Word imports, exams, student history, and attempt review (${reviewBody.questions.length} snapshot questions).`);
} finally {
  server.kill();
}
