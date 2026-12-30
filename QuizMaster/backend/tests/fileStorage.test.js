import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveUploadFilePath } from '../src/fileStorage.js';

test('resolves paths below the uploads directory', () => {
  assert.equal(
    resolveUploadFilePath(path.join('app', 'uploads'), '/uploads/imports/question.png'),
    path.resolve('app', 'uploads', 'imports', 'question.png')
  );
});

test('rejects upload path traversal', () => {
  assert.throws(() => resolveUploadFilePath('uploads', '/uploads/../.env'));
  assert.throws(() => resolveUploadFilePath('uploads', '/uploads/%2e%2e/.env'));
  assert.throws(() => resolveUploadFilePath('uploads', '/other/file.png'));
});
