'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { test, assert } = require('./harness');
const { findChrome, createHarnessDir } = require('../scripts/uiharness');
const util = require(path.join(__dirname, '..', 'src', 'shared', 'settings-util'));

test('H11 regression: grammar brackets are symmetrically excluded from the LTR range', () => {
  const cases = [
    [
      'vorbeikommen (گذشته ساده: kam vorbei / گذشته کامل: ist vorbeigekommen) [an + Dativ] — رد شدن',
      'an + Dativ'
    ],
    [
      'zeigen (گذشته ساده: zeigte / گذشته کامل: hat gezeigt) [auf + Akkusativ] — نشان دادن',
      'auf + Akkusativ'
    ]
  ];
  for (const [source, expected] of cases) {
    const hit = util.planLTRIsolates(source).find(r => r.text.includes(expected));
    assert.ok(hit, 'missing grammar label: ' + expected);
    assert.equal(hit.text, expected, 'grammar label swallowed one bracket');
    assert.equal(source[hit.start - 1], '[', 'opening bracket must remain outside');
    assert.equal(source[hit.end], ']', 'closing bracket must remain outside');
  }
});

test('H11 regression: a Latin dialogue joined by an en dash stays one isolate', () => {
  const source = 'Woher kommt sie? – Sie kommt gerade aus dem Hotel. (او از کجا می‌آید؟ – او همین الان از هتل بیرون می‌آید.)';
  const ranges = util.planLTRIsolates(source);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].text, 'Woher kommt sie? – Sie kommt gerade aus dem Hotel.');
});

test('H11 regression: language-boundary dashes still split Latin from Persian', () => {
  const source = 'Jungen, pl. — اسم با پایان ضعیف';
  const ranges = util.planLTRIsolates(source);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].text, 'Jungen, pl.');
});

const chromeBin = findChrome();
if (!chromeBin) {
  console.log('  ! dialogue/bracket browser test skipped: no Chromium binary found.');
} else {
  test('H11 browser regression: exact Gemini wrappers preserve brackets, dialogue order, markup, and teardown', () => {
    const dir = createHarnessDir({ seedSettings: { enabled: true, digitsEnabled: false } });
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><link rel="stylesheet" href="content.css">
<style>body{width:1050px;margin:0;font:18px/1.9 sans-serif}</style></head><body>
<div class="markdown" data-message-author-role="assistant">
<ul data-path-to-node="10"><li><p id="grammar">
<span data-path-to-node="10,0,0,0"><b data-path-to-node="10,0,0,0" data-index-in-node="0">vorbeikommen</b> (گذشته ساده: kam vorbei / گذشته کامل: ist vorbeigekommen) [an + Dativ] — رد شدن و گذشتن از کنار چیزی</span><span data-path-to-node="10,0,0,1"><span><response-element class="no-md"><source-footnote><sup></sup></source-footnote></response-element></span></span><span data-path-to-node="10,0,0,2"> — <i data-path-to-node="10,0,0,2" data-index-in-node="3">Ich komme jeden Tag am Kino vorbei.</i> (من هر روز از کنار سینما رد می‌شوم.)</span>
</p></li></ul>
<ul data-path-to-node="19,1,1"><li><p id="dialogue"><span data-path-to-node="19,1,1,0,0,0"><i data-path-to-node="19,1,1,0,0,0" data-index-in-node="0">Woher kommt sie? – Sie kommt gerade <b data-path-to-node="19,1,1,0,0,0" data-index-in-node="36">aus dem Hotel</b>.</i> (او از کجا می‌آید؟ – او همین الان از هتل بیرون می‌آید.)</span><span><response-element class="no-md"><source-footnote><sup></sup></source-footnote></response-element></span></p></li></ul>
</div>
<script src="stub.js"></script>
<script>(function(){var listeners=[];chrome.storage.onChanged={addListener:function(fn){listeners.push(fn)}};window.__push=function(s){chrome.storage.local.set({settings:s});for(var i=0;i<listeners.length;i++)listeners[i]({settings:{newValue:s}},'local')}})();</script>
<script src="shared/settings-util.js"></script><script src="content.js"></script>
<script>
(async()=>{const out=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));await wait(800);
try{
 const grammar=document.getElementById('grammar');
 const label=Array.from(grammar.querySelectorAll('[data-hamsoo-run="ltr"]')).find(x=>x.textContent.includes('an + Dativ'));
 if(!label) throw new Error('missing grammar label isolate');
 if(label.textContent!=='an + Dativ') throw new Error('asymmetric bracket ownership: '+JSON.stringify(label.textContent));
 const parentText=label.parentNode.textContent;
 const labelAt=parentText.indexOf(label.textContent);
 if(labelAt<1||parentText[labelAt-1]!=='[') throw new Error('opening bracket not immediately outside');
 if(parentText[labelAt+label.textContent.length]!==']') throw new Error('closing bracket not immediately outside');
 const dialogue=document.getElementById('dialogue');
 const runs=dialogue.querySelectorAll('[data-hamsoo-run="ltr"]');
 if(runs.length!==1) throw new Error('dialogue split into '+runs.length+' isolates');
 if(runs[0].textContent!=='Woher kommt sie? – Sie kommt gerade aus dem Hotel.') throw new Error('wrong dialogue run: '+JSON.stringify(runs[0].textContent));
 if(!runs[0].querySelector('b[data-index-in-node="36"]')) throw new Error('author bold lost');
 if(!dialogue.querySelector('response-element source-footnote')) throw new Error('Gemini footnote wrapper lost');
 window.__push({enabled:false}); await wait(500);
 if(document.querySelector('[data-hamsoo-run]')) throw new Error('run left after disable');
 if(!dialogue.querySelector('i > b[data-index-in-node="36"]')) throw new Error('author markup not restored');
 if(!dialogue.textContent.includes('Woher kommt sie? – Sie kommt gerade aus dem Hotel.')) throw new Error('dialogue text changed');
 out.push({ok:true});
}catch(e){out.push({ok:false,msg:String(e&&e.message||e)});}
document.title='HAMSOO_RESULTS:'+btoa(unescape(encodeURIComponent(JSON.stringify(out))));})();
</script></body></html>`;
    fs.writeFileSync(path.join(dir, 'bidi-dialogue-brackets.html'), html);
    const dumped = execFileSync(chromeBin, [
      '--headless', '--no-sandbox', '--disable-gpu', '--window-size=1200,800',
      '--virtual-time-budget=8000', '--dump-dom', 'file://' + path.join(dir, 'bidi-dialogue-brackets.html')
    ], { encoding: 'utf8', timeout: 45000 });
    const m = /HAMSOO_RESULTS:([A-Za-z0-9+/=]+)/.exec(dumped);
    assert.ok(m, 'missing browser result marker');
    const result = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'))[0];
    assert.ok(result.ok, result.msg || 'browser regression failed');
  });
}
