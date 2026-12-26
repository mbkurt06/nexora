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

const { cardParagraphsOf, detailParagraphsOf, nearestVisiblePlace, readingViewKey, readViewPosition, writeViewPosition } = require('../lib/reading-feed.ts');

test('feed stays concise while detail preserves paragraphs, strips metadata, and keeps Why separate', () => {
  const article={title:'New science result',summary:'First rich paragraph.\n\nSecond rich paragraph.',
    body:['Kaynak tarihi: 25 Aralık 2026','Haber başlığı: New science result','First rich paragraph.\n\nSecond rich paragraph.','An additional factual detail.','Neden önemli? A clear implication.']};
  assert.deepEqual(cardParagraphsOf(article),[
    {text:'First rich paragraph.',why:false},{text:'Second rich paragraph.',why:false},{text:'A clear implication.',why:true}
  ]);
  assert.deepEqual(detailParagraphsOf(article),[
    {text:'First rich paragraph.',why:false},{text:'Second rich paragraph.',why:false},
    {text:'An additional factual detail.',why:false},{text:'A clear implication.',why:true}
  ]);
});
test('detail body retains complete information and a summary-only record falls back',()=>{
  const article={title:'Different headline',summary:'A result.',body:['A result. Further explanation.']};
  assert.deepEqual(cardParagraphsOf(article),[{text:'A result.',why:false}]);
  assert.deepEqual(detailParagraphsOf(article),[{text:'A result. Further explanation.',why:false}]);
  assert.deepEqual(detailParagraphsOf({...article,body:['Kaynak tarihi: 25 Aralık 2026']}),[{text:'A result.',why:false}]);
});
test('filtered-out anchor falls back to closest visible article within same issue',()=>{
  const full=[{date:'2026-12-26',articles:[{id:'one'},{id:'hidden'},{id:'three'}]},{date:'2026-12-27',articles:[{id:'later'}]}];
  const visible=[{date:'2026-12-26',articles:[{id:'three'}]},{date:'2026-12-27',articles:[{id:'later'}]}];
  const desired={articleId:'hidden',issueDate:'2026-12-26',offset:220};
  assert.deepEqual(nearestVisiblePlace(desired,full,visible),{place:{articleId:'three',issueDate:'2026-12-26',offset:0},exact:false});
  assert.deepEqual(nearestVisiblePlace(desired,full,full),{place:desired,exact:true});
  assert.deepEqual(nearestVisiblePlace(desired,full,[]),{place:null,exact:false});
});
test('view positions are independent and selection order does not change the view key',()=>{
  const values = new Map();
  global.localStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const all=readingViewKey(['science','world','economy']);
  assert.equal(all,readingViewKey(['economy','science','world']));
  const subset=readingViewKey(['economy']);
  const original={articleId:'original',issueDate:'2026-12-26',offset:200};
  const partial={articleId:'partial',issueDate:'2026-12-27',offset:17};
  writeViewPosition(all,original);
  writeViewPosition(subset,partial);
  assert.deepEqual(readViewPosition(all),original);
  assert.deepEqual(readViewPosition(subset),partial);
});

test('distinct verified secondary source links stay out of prose and reject duplicates/non-http URLs',()=>{
  const {additionalSourcesOf}=require('../lib/reading-feed.ts');
  const article={title:'News',summary:'Summary.',sourceUrl:'https://example.com/news',
    body:['Ek kaynak: https://example.com/news','Ek kaynak: https://municipality.example/news','Ek kaynak: https://municipality.example/news#about','Ek kaynak: javascript:alert(1)','Neden önemli? Detail.']};
  assert.deepEqual(additionalSourcesOf(article),[{url:'https://municipality.example/news',label:'municipality.example'}]);
  assert.deepEqual(cardParagraphsOf(article),[{text:'Summary.',why:false},{text:'Detail.',why:true}]);
});


test('later batches append within an edition without changing the existing archive order',()=>{
  const {editionsOf}=require('../lib/reading-feed.ts');
  const item=(id,category,createdAt,issueDate='2026-12-26',publishedAt='2026-12-26')=>({id,slug:id,category,createdAt,issueDate,publishedAt});
  const old=[item('old-world','world','2026-12-26T07:28:20.485545+00:00'),item('old-science','science','2026-12-26T07:28:20.485545+00:00'),item('old-series','series','2026-12-26T14:47:17.896102Z')];
  const later=[item('m-later','science','2026-12-26T19:01:21.563791Z'),item('z-first','sports','2026-12-26T19:01:21.563790+00:00'),item('a-next','science','2026-12-26T19:02:21.563790Z')];
  const tomorrow=item('tomorrow','science','2026-12-26T12:00:00Z','2026-12-27');
  assert.deepEqual(editionsOf([...old,...later,tomorrow]).map(e=>e.articles.map(a=>a.id)),[
    ['old-science','old-world','old-series','z-first','m-later','a-next'],['tomorrow']
  ]);
  assert.deepEqual(editionsOf([...old,...later].reverse())[0].articles.map(a=>a.id),['old-science','old-world','old-series','z-first','m-later','a-next']);
  assert.deepEqual(editionsOf([...old,...later].map(a=>a.id==='a-next'?{...a,publishedAt:'2026-12-01',updatedAt:'2026-12-31',category:'books'}:a))[0].articles.map(a=>a.id),['old-science','old-world','old-series','z-first','m-later','a-next']);
});
