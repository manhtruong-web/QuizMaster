import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import jwt from 'jsonwebtoken';
import { db } from '../src/db.js';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable Neon branch before running this check.');
if (process.env.ALLOW_MUTATING_SMOKE !== '1') throw new Error('Set ALLOW_MUTATING_SMOKE=1 only for a disposable Neon test branch.');
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET must be available from the ignored backend .env file.');

const pool = await db();
const source = await pool.request().query("SELECT TOP 1 u.Id StudentId,t.Id TeacherId,s.Id SubjectId FROM Users u JOIN Users t ON t.Role='teacher' CROSS JOIN Subjects s WHERE u.Role='student' ORDER BY u.Id,t.Id,s.Id");
assert.ok(source.recordset[0], 'Expected existing teacher, student, and subject rows.');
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
const teacherToken = jwt.sign({ id: source.recordset[0].TeacherId, role: 'teacher' }, process.env.JWT_SECRET);
const studentToken = jwt.sign({ id: source.recordset[0].StudentId, role: 'student' }, process.env.JWT_SECRET);
const send = async (path, token, init = {}) => {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${path} failed (${response.status}): ${body?.message || 'no message'} ${body?.detail || ''}`);
  return body;
};

try {
  let health;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error(`Backend exited during startup: ${serverOutput}`);
    try { health = await send('/api/health'); break; } catch { await new Promise(resolve => setTimeout(resolve, 300)); }
  }
  assert.equal(health?.database, 'connected');

  const marker = `Neon isolated smoke ${Date.now()}`;
  const createdQuestionIds = [];
  for (const [label, correct] of [['right',0],['wrong',0],['blank',1]]) {
    const form = new FormData();
    form.set('subjectId', String(source.recordset[0].SubjectId));
    form.set('content', `${marker} ${label}`);
    form.set('questionType', 'single');
    form.set('answers', JSON.stringify([
      { content: `${label} correct answer`, isCorrect: correct === 0 },
      { content: `${label} other answer`, isCorrect: correct === 1 }
    ]));
    const saved = await send('/api/questions', teacherToken, { method: 'POST', body: form });
    createdQuestionIds.push(saved.id);
  }

  const points = Object.fromEntries(createdQuestionIds.map(id => [id, 1]));
  const exam = await send('/api/exams', teacherToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: marker,
      subjectId: source.recordset[0].SubjectId,
      durationMinutes: 30,
      questionIds: createdQuestionIds,
      shuffleQuestions: false,
      shuffleAnswers: false,
      isPublished: false,
      examMode: 'test',
      questionPoints: points
    })
  });
  await send(`/api/exams/${exam.Id}/publish`, teacherToken, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isPublished: true })
  });

  const started = await send('/api/attempts/start', studentToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: exam.AccessCode })
  });
  assert.equal(started.questions.length, 3);
  const rightQuestion = started.questions.find(question => question.Content.endsWith('right'));
  const wrongQuestion = started.questions.find(question => question.Content.endsWith('wrong'));
  const blankQuestion = started.questions.find(question => question.Content.endsWith('blank'));
  assert.ok(rightQuestion && wrongQuestion && blankQuestion);
  const correctAnswer = rightQuestion.answers.find(answer => answer.IsCorrect);
  const wrongAnswer = wrongQuestion.answers.find(answer => !answer.IsCorrect);
  for (const [question, answer] of [[rightQuestion,correctAnswer],[wrongQuestion,wrongAnswer]]) {
    await send(`/api/attempts/${started.attemptId}/answer`, studentToken, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: question.Id, answerId: answer.Id })
    });
  }

  const result = await send(`/api/attempts/${started.attemptId}/submit`, studentToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(Number(result.correct), 1);
  assert.equal(Number(result.wrong), 1);
  assert.equal(Number(result.unanswered), 1);
  assert.equal(Number(result.score), 33.33);

  const review = await send(`/api/attempts/${started.attemptId}/review`, studentToken);
  assert.equal(review.questions.length, 3);
  assert.equal(review.questions.find(question => question.QuestionId === rightQuestion.Id).isCorrect, true);
  assert.equal(review.questions.find(question => question.QuestionId === wrongQuestion.Id).isCorrect, false);
  assert.equal(review.questions.find(question => question.QuestionId === blankQuestion.Id).isBlank, true);
  console.log('Isolated PostgreSQL workflow passed: create questions/exam, publish, start, save correct/wrong answers, submit, score and review blank answer.');
} finally {
  if (server.exitCode === null) server.kill();
  await new Promise(resolve => {
    if (server.exitCode !== null) return resolve();
    const timeout = setTimeout(resolve, 3000);
    timeout.unref();
    server.once('exit', () => { clearTimeout(timeout); resolve(); });
  });
}
