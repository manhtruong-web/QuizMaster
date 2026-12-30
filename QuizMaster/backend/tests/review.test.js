import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewDetails } from '../src/review.js';

test('marks a selected correct option and keeps it separate from the answer key', () => {
  const [question] = buildReviewDetails([
    { QuestionId: 1, QuestionType: 'single', answers: [
      { Id: 11, Content: 'Đúng', IsCorrect: true },
      { Id: 12, Content: 'Sai', IsCorrect: false }
    ] }
  ], [{ QuestionId: 1, AnswerId: 11 }], []);

  assert.equal(question.isCorrect, true);
  assert.equal(question.isBlank, false);
  assert.deepEqual(question.selectedAnswerIds, [11]);
  assert.equal(question.selectedAnswers[0].Content, 'Đúng');
  assert.equal(question.correctAnswers[0].Content, 'Đúng');
});

test('keeps a wrong selected option red while returning the correct option separately', () => {
  const [question] = buildReviewDetails([
    { QuestionId: 2, QuestionType: 'single', answers: [
      { Id: 21, Content: 'Đáp án đúng', IsCorrect: true },
      { Id: 22, Content: 'Đáp án học sinh chọn', IsCorrect: false }
    ] }
  ], [{ QuestionId: 2, AnswerId: 22 }], []);

  assert.equal(question.isCorrect, false);
  assert.equal(question.selectedAnswers[0].Content, 'Đáp án học sinh chọn');
  assert.equal(question.correctAnswers[0].Content, 'Đáp án đúng');
});

test('marks unanswered questions blank without marking them correct', () => {
  const [question] = buildReviewDetails([
    { QuestionId: 3, QuestionType: 'single', answers: [
      { Id: 31, Content: 'Đáp án đúng', IsCorrect: true }
    ] }
  ], [], []);

  assert.equal(question.isBlank, true);
  assert.equal(question.isCorrect, false);
  assert.deepEqual(question.selectedAnswerIds, []);
});

test('requires the exact correct answer set for a multiple answer question', () => {
  const snapshot = [{ QuestionId: 4, QuestionType: 'multiple', answers: [
    { Id: 41, Content: 'A', IsCorrect: true },
    { Id: 42, Content: 'B', IsCorrect: true },
    { Id: 43, Content: 'C', IsCorrect: false }
  ] }];

  const [exact] = buildReviewDetails(snapshot, [{ QuestionId: 4, AnswerId: 41 }], [
    { QuestionId: 4, AnswerId: 42 },
    { QuestionId: 4, AnswerId: 41 }
  ]);
  const [inexact] = buildReviewDetails(snapshot, [], [
    { QuestionId: 4, AnswerId: 41 },
    { QuestionId: 4, AnswerId: 43 }
  ]);

  assert.equal(exact.isCorrect, true);
  assert.deepEqual(exact.selectedAnswerIds, [42, 41]);
  assert.equal(inexact.isCorrect, false);
  assert.equal(inexact.selectedAnswers.some((answer) => answer.Id === 43), true);
  assert.equal(inexact.correctAnswers.some((answer) => answer.Id === 42), true);
});
