import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const core = readFileSync(new URL('../public/board-core-v718.js', import.meta.url), 'utf8');
const apiAt = core.indexOf('window.mb127=');
assert.ok(apiAt > 0, 'Lesson catalog API must exist');
const start = core.lastIndexOf('(function(){\nconst data=[', apiAt);
const end = core.indexOf('\n})();', apiAt);
assert.ok(start >= 0 && end > apiAt, 'Find isolated catalog initializer');
const source = core.slice(start, end + '\n})();'.length);
const instrumented = source.replace('data.map((r,i)', '(++globalThis.catalogMaps,data).map((r,i)');
assert.notEqual(instrumented, source, 'Track catalog materialization');
const context = vm.createContext({
  catalogMaps: 0,
  window: {},
  localStorage: { getItem: () => null },
  document: { createElement: () => ({}) },
  setTimeout: () => {}
});
vm.runInContext(instrumented, context);
const api = context.window.mb127;
assert.equal(context.catalogMaps, 0, 'Opening the board must not materialize lessons');
const lessons = api.lessons;
assert.ok(Array.isArray(lessons) && lessons.length >= 56);
assert.equal(context.catalogMaps, 1);
assert.strictEqual(api.lessons, lessons, 'Repeated access reuses cached data');
assert.equal(context.catalogMaps, 1);
assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
for (const [index, lesson] of lessons.entries()) {
  assert.equal(lesson.id, 'l' + (index + 1));
  assert.ok(lesson.grade >= 5 && lesson.grade <= 9);
  assert.ok(lesson.title);
  const plan = api.plan(lesson);
  assert.equal(plan.title, lesson.title);
  assert.equal(plan.steps.reduce((sum, step) => sum + step.minutes, 0), 45);
}
for (const grade of [5, 6, 7, 8, 9]) {
  const practice = api.practice157(grade);
  assert.equal(practice.grade, grade);
  assert.ok(practice.tasks.length);
  assert.notStrictEqual(practice.tasks, api.practice157(grade).tasks);
  assert.equal(api.mission157(grade).tasks.length, practice.tasks.length);
}
console.log('Lesson catalog lazy initialization and compatibility passed');
