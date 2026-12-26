const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseReadingAnchor, readingScrollTarget, chooseResumePlace, readPlace, writePlace } = require('../lib/reading-feed.ts');
const candidate = (articleId, top, bottom, issueDate='2026-12-26') => ({ articleId, issueDate, top, bottom });

test('long article crossing reading line wins over the next card', () => {
  const candidates = [candidate('current', -220, 132), candidate('next', 139, 650)];
  assert.deepEqual(chooseReadingAnchor(candidates, 108, 780), { articleId:'current', issueDate:'2026-12-26', offset:328 });
});
test('desktop same-row anchor is kept when possible', () => {
  const cards = [candidate('left', 90, 400),candidate('right', 90, 400)];
  assert.equal(chooseReadingAnchor(cards, 120, 800, 'right').articleId,'right');
});
test('gap retains negative offset to upcoming card and date', () => {
  assert.deepEqual(chooseReadingAnchor([candidate('new', 126,550,'2026-12-27')],110,750),
    {articleId:'new',issueDate:'2026-12-27',offset:-16});
});
test('launch on same viewport or after earlier cards changed restores relative offset', () => {
  assert.equal(readingScrollTarget(2500, -180, 640, 120, 300),2500);
  assert.equal(readingScrollTarget(2500, 20, 640, 120, 300),2700);
  assert.equal(readingScrollTarget(100, 400, 180, 120, 300),559);
});
test('automatic position wins while manual bookmark remains distinct', () => {
  const auto={articleId:'latest',issueDate:'2026-12-27',offset:200};
  const bookmark={articleId:'marked',issueDate:'2026-12-26',offset:0};
  assert.equal(chooseResumePlace(auto,bookmark),auto);
  assert.equal(chooseResumePlace(null,bookmark),bookmark);
});
test('invalid hidden viewport does not produce a new position', () => {
  assert.equal(chooseReadingAnchor([candidate('old',0,300)],120,0),null);
});
test('local storage round-trips exact position and supports older saved markers', () => {
  const values = new Map();
  global.localStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  writePlace('auto',{articleId:'latest',issueDate:'2026-12-27',offset:207});
  writePlace('mark',{articleId:'older',issueDate:'2026-12-26'});
  assert.deepEqual(readPlace('auto'),{articleId:'latest',issueDate:'2026-12-27',offset:207});
  assert.deepEqual(readPlace('mark'),{articleId:'older',issueDate:'2026-12-26'});
  writePlace('auto',{articleId:'newer',issueDate:'2026-12-27',offset:84});
  assert.equal(readPlace('mark').articleId,'older');
});
