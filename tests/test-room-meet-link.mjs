import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {meetLink}=require('../public/google-workspace.js');
assert.equal(meetLink('abc-defg-hij'),'https://meet.google.com/abc-defg-hij');
assert.equal(meetLink(' ABC-DEFG-HIJ '),'https://meet.google.com/abc-defg-hij');
assert.equal(meetLink('https://meet.google.com/abc-defg-hij?authuser=2'),'https://meet.google.com/abc-defg-hij');
for(const invalid of ['',null,'https://meet.google.com.evil.invalid/abc-defg-hij','https://meet.google.com@evil.invalid/abc-defg-hij','http://meet.google.com/abc-defg-hij','javascript:alert(1)','https://meet.google.com/lookup/test','https://meet.google.com/abc-defg-hij/other','https://meet.google.com:123/abc-defg-hij','https://meet.google.com/abc-defg-hij\\other'])assert.equal(meetLink(invalid),'',String(invalid));
console.log('PASS: canonical Meet codes and links only');
