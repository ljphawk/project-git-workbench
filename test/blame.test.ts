import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { historyFixture } from './support/repository';
import { blame } from '../src/blame';

test('diff blame attributes each revision independently and handles unsaved worktree edits', async t => {
  const { repo, commit } = await historyFixture(t);
  const first = await commit('file [1].txt', 'one\ntwo\n', 'First', 'Alice', '2026-01-02T12:00:00Z');
  const second = await commit('file [1].txt', 'one\nchanged\n', 'Second', 'Bob', '2026-02-03T12:00:00Z');
  const old = await blame(repo, 'file [1].txt', first);
  assert.deepEqual(old.map(line => [line.author, line.date]), [['Alice', '2026-01-02'], ['Alice', '2026-01-02']]);
  const next = await blame(repo, 'file [1].txt', second);
  assert.deepEqual(next.map(line => [line.author, line.date]), [['Alice', '2026-01-02'], ['Bob', '2026-02-03']]);
  const unsaved = await blame(repo, 'file [1].txt', second, 'inserted\none\nchanged\n');
  assert.deepEqual(unsaved.map(line => [line.line, line.author]), [[0, '未提交'], [1, 'Alice'], [2, 'Bob']]);
  assert.equal(unsaved[0].date, '');
  await assert.rejects(blame(repo, '../outside', second), /路径/);
  await assert.rejects(blame(repo, 'file [1].txt', 'HEAD'), /提交/);
});
