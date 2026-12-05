import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/renderer/src/KalshiNHL.tsx',import.meta.url),'utf8');

test('daily Kalshi sync never reclassifies existing wager categories',()=>{
 const start=source.indexOf("const sync=()=>startKalshiJob('daily'");
 const end=source.indexOf('const syncDetails=',start);
 assert.ok(start>=0&&end>start,'daily sync boundaries present');
 const sync=source.slice(start,end);
 assert.doesNotMatch(sync,/classifyExistingKalshiBet|repaired\s*\+\+|\.category\s*=|\.\.\.b\s*,\s*category\b/);
});
test('daily sync automatically appends only verified new Kalshi orders',()=>{
 const verified=source.indexOf('const ready=verified.accepted');
 const save=source.indexOf('setBets((old:any[])=>',verified);
 assert.ok(verified>=0&&save>verified);
 const action=source.slice(verified,source.indexOf('const syncDetails=',save));
 assert.match(action,/assertSaveReady\(\)/);
 assert.match(action,/reconcileAlreadyLoggedKalshi\(ready\.filter\(c=>!ids\.has\(c\.id\)\),existing\)/);
 assert.match(action,/const additions=available\(old\)\.map\(c=>c\.bet\)/);
 assert.match(action,/\[\.\.\.old,\.\.\.additions\]/);
 assert.doesNotMatch(action,/Import All|preview:/);
});
