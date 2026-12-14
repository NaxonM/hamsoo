'use strict';
/**
 * DeepSeek DOM & React-reconciliation regression tests in real headless Chromium
 * (Issues #5 and #7).
 *
 * Mirrors the live authenticated chat.deepseek.com DOM:
 * - User message bubble: .ds-message > .fbb737a4 > .ds-collapsible-text > div > span
 * - Assistant markdown: .ds-markdown > h1 / ol > li > p.ds-markdown-paragraph > strong/span/code
 * - KaTeX / MathML / SVG islands inside Persian prose
 * - React-style streaming updates & sibling Text nodes without parent.normalize() or reparenting crashes
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { test, assert } = require('./harness');
const { findChrome, createHarnessDir } = require('../scripts/uiharness');

const EXPECTED_CHECKS = [
  'DeepSeek user bubble (.ds-collapsible-text) is marked rtl and right-aligned',
  'DeepSeek user bubble isolates bare LTR run (c/program file)',
  'DeepSeek multiline user bubble does not merge separate div lines',
  'DeepSeek assistant .ds-markdown and ol are marked rtl and promoted',
  'DeepSeek single-span wrapper stays direct child of h1 (no React reparenting)',
  'DeepSeek KaTeX math and SVG islands are not wrapped or digit-localized',
  'DeepSeek streaming token replacement does not break React child removal',
  'DeepSeek teardown preserves unrelated React sibling Text nodes'
];

const chromeBin = findChrome();

if (!chromeBin) {
  console.log('  ! DeepSeek tests skipped: no Chromium/Chrome binary found (set HAMSOO_CHROME to enable).');
} else {
  let promise = null;
  function browserResults() {
    if (!promise) {
      promise = Promise.resolve().then(() => {
        const dir = createHarnessDir({
          seedSettings: { enabled: true, digitsEnabled: true, digitsScript: 'fa', punctuationFixEnabled: true }
        });
        const html = [
          '<!doctype html>',
          '<html><head><meta charset="utf-8"><title>deepseek-fixture</title>',
          '<link rel="stylesheet" href="content.css">',
          '<style>body{width:800px;margin:0;font:16px/1.8 sans-serif}</style>',
          '</head><body>',
          '<div class="_9663006 _2c189bc" data-virtual-list-item-key="-2">',
          '  <div class="d29f3d7d ds-message _63c77b1">',
          '    <div class="fbb737a4">',
          '      <div id="userBubble" class="ds-collapsible-text">',
          '        <div><span>\u0633\u0644\u0627\u0645\u060c \u0644\u0637\u0641\u0627 \u062f\u0631\u0628\u0627\u0631\u0647 c/program file \u06cc\u06a9 \u0644\u06cc\u0633\u062a \u0628\u0646\u0648\u06cc\u0633.</span></div>',
          '      </div>',
          '    </div>',
          '  </div>',
          '</div>',
          '<div id="userMulti" class="ds-collapsible-text">',
          '  <div><span>\u062e\u0637 \u0627\u0648\u0644 first</span></div>',
          '  <div><span>second \u062e\u0637 \u062f\u0648\u0645</span></div>',
          '</div>',
          '<div class="_4f9bf79 d7dc56a8 _43c05b5" data-virtual-list-item-key="2">',
          '  <div class="ds-message _63c77b1">',
          '    <div id="dsMarkdown" class="ds-markdown ds-assistant-message-main-content">',
          '      <h1 id="dsHeading"><span id="dsHeadingSpan" class="">\u067e\u0648\u0634\u0647 C:\\Program Files \u2014 \u0631\u0627\u0647\u0646\u0645\u0627</span></h1>',
          '      <ol id="dsList" start="1">',
          '        <li><p class="ds-markdown-paragraph"><strong><span class="">\u062a\u0639\u0631\u06cc\u0641</span></strong><span class="">: \u067e\u0648\u0634\u0647\u200c\u0627\u06cc \u0627\u0633\u062a\u0627\u0646\u062f\u0627\u0631\u062f \u062f\u0631 \u0648\u06cc\u0646\u062f\u0648\u0632.</span></p></li>',
          '        <li><p id="dsKatexP" class="ds-markdown-paragraph"><span class="">\u0645\u0642\u062f\u0627\u0631 </span><span class="katex"><span class="katex-mathml"><math><mrow><mi>x</mi><mo>=</mo><mn>2026</mn></mrow></math></span><span class="katex-html">x=2026</span></span><span class=""> \u0627\u0633\u062a.</span><svg width="10" height="10"><title>icon2026</title></svg></p></li>',
          '      </ol>',
          '      <p id="reactSiblings"></p>',
          '    </div>',
          '  </div>',
          '</div>',
          '<script src="stub.js"></script>',
          '<script>',
          '(function(){',
          '  var listeners = [];',
          '  chrome.storage.onChanged = { addListener: function(fn){ listeners.push(fn); } };',
          '  window.__push = function(s){',
          '    chrome.storage.local.set({ settings: s });',
          '    for (var i = 0; i < listeners.length; i++) listeners[i]({ settings: { newValue: s } }, "local");',
          '  };',
          '  var rs = document.getElementById("reactSiblings");',
          '  window.__sibA = document.createTextNode("\u0633\u0644\u0627\u0645 ");',
          '  window.__sibB = document.createTextNode("foo ");',
          '  window.__sibC = document.createTextNode("\u062f\u0646\u06cc\u0627");',
          '  rs.appendChild(window.__sibA); rs.appendChild(window.__sibB); rs.appendChild(window.__sibC);',
          '})();',
          '</script>',
          '<script src="shared/settings-util.js"></script>',
          '<script src="content.js"></script>',
          '<script>',
          '(async () => {',
          '  const results = [];',
          '  async function check(name, fn) {',
          '    try { const v = await fn(); if (v === false) throw new Error("false"); results.push({ name, ok: true }); }',
          '    catch (e) { results.push({ name, ok: false, msg: String((e && e.message) || e) }); }',
          '  }',
          '  const wait = ms => new Promise(r => setTimeout(r, ms));',
          '  await wait(800);',
          '',
          '  await check("DeepSeek user bubble (.ds-collapsible-text) is marked rtl and right-aligned", () => {',
          '    const ub = document.getElementById("userBubble");',
          '    if (ub.getAttribute("data-hamsoo") !== "rtl") throw new Error("mark=" + ub.getAttribute("data-hamsoo"));',
          '    if (getComputedStyle(ub).direction !== "rtl") throw new Error("dir=" + getComputedStyle(ub).direction);',
          '  });',
          '',
          '  await check("DeepSeek user bubble isolates bare LTR run (c/program file)", () => {',
          '    const ub = document.getElementById("userBubble");',
          '    const run = ub.querySelector(\'[data-hamsoo-run="ltr"]\');',
          '    if (!run || !run.textContent.includes("c/program file")) throw new Error("missing run: " + (run && run.textContent));',
          '  });',
          '',
          '  await check("DeepSeek multiline user bubble does not merge separate div lines", () => {',
          '    const um = document.getElementById("userMulti");',
          '    if (um.querySelectorAll(":scope > div").length !== 2) throw new Error("div structure altered");',
          '    if (um.querySelector("[data-hamsoo-run] div")) throw new Error("run wrapped across div boundary");',
          '  });',
          '',
          '  await check("DeepSeek assistant .ds-markdown and ol are marked rtl and promoted", () => {',
          '    const md = document.getElementById("dsMarkdown");',
          '    const ol = document.getElementById("dsList");',
          '    if (md.getAttribute("data-hamsoo") !== "rtl") throw new Error("md=" + md.getAttribute("data-hamsoo"));',
          '    if (ol.getAttribute("data-hamsoo-box") !== "rtl") throw new Error("ol=" + ol.getAttribute("data-hamsoo-box"));',
          '  });',
          '',
          '  await check("DeepSeek single-span wrapper stays direct child of h1 (no React reparenting)", () => {',
          '    const h1 = document.getElementById("dsHeading");',
          '    const span = document.getElementById("dsHeadingSpan");',
          '    if (span.parentNode !== h1) throw new Error("span reparented to " + span.parentNode.tagName);',
          '    if (!span.querySelector(\'[data-hamsoo-run="ltr"]\')) throw new Error("expected isolate inside span");',
          '  });',
          '',
          '  await check("DeepSeek KaTeX math and SVG islands are not wrapped or digit-localized", () => {',
          '    const p = document.getElementById("dsKatexP");',
          '    if (p.querySelector(".katex [data-hamsoo-run], svg [data-hamsoo-run]")) throw new Error("wrapped inside katex/svg");',
          '    if (!p.querySelector(".katex-html").textContent.includes("2026")) throw new Error("katex digits altered");',
          '    if (!p.querySelector("svg title").textContent.includes("2026")) throw new Error("svg digits altered");',
          '  });',
          '',
          '  await check("DeepSeek streaming token replacement does not break React child removal", async () => {',
          '    const md = document.getElementById("dsMarkdown");',
          '    const p = document.createElement("p");',
          '    p.className = "ds-markdown-paragraph";',
          '    const tokenSpan = document.createElement("span");',
          '    tokenSpan.textContent = "\u0646\u0635\u0628 `React";',
          '    p.appendChild(tokenSpan);',
          '    md.appendChild(p);',
          '    await wait(120);',
          '    tokenSpan.textContent = "\u0646\u0635\u0628 `React`";',
          '    await wait(80);',
          '    p.removeChild(tokenSpan);',
          '    const code = document.createElement("code"); code.textContent = "React";',
          '    p.appendChild(document.createTextNode("\u0646\u0635\u0628 ")); p.appendChild(code);',
          '    await wait(450);',
          '    if (p.getAttribute("data-hamsoo") !== "rtl") throw new Error("streamed p not marked rtl");',
          '  });',
          '',
          '  await check("DeepSeek teardown preserves unrelated React sibling Text nodes", async () => {',
          '    const rs = document.getElementById("reactSiblings");',
          '    window.__push({ enabled: false });',
          '    await wait(500);',
          '    if (window.__sibA.parentNode !== rs || window.__sibC.parentNode !== rs) {',
          '      throw new Error("unrelated React sibling Text node was merged/detached");',
          '    }',
          '    rs.removeChild(window.__sibA); rs.removeChild(window.__sibC);',
          '  });',
          '',
          '  document.title = "HAMSOO_RESULTS:" + btoa(unescape(encodeURIComponent(JSON.stringify(results))));',
          '})();',
          '</script>',
          '</body></html>'
        ].join('\n');

        fs.writeFileSync(path.join(dir, 'deepseek-fixture.html'), html);
        const url = 'file://' + path.join(dir, 'deepseek-fixture.html');
        const out = execFileSync(chromeBin, [
          '--headless', '--no-sandbox', '--disable-gpu',
          '--virtual-time-budget=15000', '--dump-dom', url
        ], { encoding: 'utf8', timeout: 60000 });
        const m = /HAMSOO_RESULTS:([A-Za-z0-9+/=]+)/.exec(out);
        if (!m) throw new Error('no HAMSOO_RESULTS marker in dumped DOM');
        return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
      });
    }
    return promise;
  }

  for (const name of EXPECTED_CHECKS) {
    test('deepseek: ' + name, async () => {
      const results = await browserResults();
      const item = results.find(r => r.name === name);
      assert.ok(item, 'browser check did not run: ' + name);
      assert.ok(item.ok, item.msg || 'failed in browser');
    });
  }
}
