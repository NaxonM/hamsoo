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
  'DeepSeek user bubble isolates bare LTR run (c/program file) without DOM wrappers',
  'DeepSeek multiline user bubble does not merge separate div lines',
  'DeepSeek assistant .ds-markdown and ol are marked rtl and promoted',
  'DeepSeek single-span wrapper and Text node identity stay untouched (no React reparenting)',
  'DeepSeek KaTeX math and SVG islands are not wrapped or digit-localized',
  'DeepSeek digits inside LRI/PDI stay ASCII while Persian digits convert and switch script',
  'DeepSeek settled multi-span and Latin-leading paragraphs survive React removeChild/insertBefore',
  'DeepSeek copy event strips Hamsoo LRI/PDI characters cleanly',
  'DeepSeek teardown removes LRI/PDI and preserves unrelated React sibling Text nodes'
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
          '<style>body{width:900px;margin:0;font:16px/1.8 sans-serif}</style>',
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
          '      <p id="dsDigitsP" class="ds-markdown-paragraph"><span class="">\u062a\u0639\u062f\u0627\u062f 5 \u0645\u0648\u0631\u062f \u0628\u0627 \u06a9\u062f Number 1849 - Date 2026 \u0648 7 \u0639\u062f\u062f \u062f\u06cc\u06af\u0631.</span></p>',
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
          '  window.__headingTextNode = document.getElementById("dsHeadingSpan").firstChild;',
          '  var rs = document.getElementById("reactSiblings");',
          '  window.__sibA = document.createTextNode("\u0633\u0644\u0627\u0645 ");',
          '  window.__sibB = document.createTextNode("foo ");',
          '  window.__sibC = document.createTextNode("\u062f\u0646\u06cc\u0627");',
          '  rs.appendChild(window.__sibA); rs.appendChild(window.__sibB); rs.appendChild(window.__sibC);',
          '})();',
          '</script>',
          '<script src="shared/settings-util.js"></script>',
          '<script>(function(){ var orig = HamsooUtil.siteKeyFromHost; HamsooUtil.siteKeyFromHost = function(h){ return orig(h) || "deepseek"; }; })();</script>',
          '<script src="content.js"></script>',
          '<script>',
          '(async () => {',
          '  const results = [];',
          '  async function check(name, fn) {',
          '    try { const v = await fn(); if (v === false) throw new Error("false"); results.push({ name, ok: true }); }',
          '    catch (e) { results.push({ name, ok: false, msg: String((e && e.message) || e) }); }',
          '  }',
          '  function rect(el, needle, len) {',
          '    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);',
          '    let n;',
          '    while ((n = w.nextNode())) {',
          '      const i = n.textContent.indexOf(needle);',
          '      if (i >= 0) {',
          '        const r = document.createRange();',
          '        r.setStart(n, i); r.setEnd(n, i + len);',
          '        const b = r.getBoundingClientRect();',
          '        return { left: Math.round(b.left), top: Math.round(b.top) };',
          '      }',
          '    }',
          '    return null;',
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
          '  await check("DeepSeek user bubble isolates bare LTR run (c/program file) without DOM wrappers", () => {',
          '    const ub = document.getElementById("userBubble");',
          '    if (ub.querySelector("[data-hamsoo-run]")) throw new Error("wrapper span injected on DeepSeek");',
          '    if (!ub.textContent.includes("\\u2066c/program file\\u2069")) throw new Error("missing LRI/PDI: " + JSON.stringify(ub.textContent));',
          '    const rc = rect(ub, "c/program", 1);',
          '    const rf = rect(ub, "file", 4);',
          '    if (!rc || !rf || rc.left >= rf.left) throw new Error("not LTR visually: " + JSON.stringify({ rc, rf }));',
          '  });',
          '',
          '  await check("DeepSeek multiline user bubble does not merge separate div lines", () => {',
          '    const um = document.getElementById("userMulti");',
          '    if (um.querySelectorAll(":scope > div").length !== 2) throw new Error("div structure altered");',
          '    if (um.querySelector("[data-hamsoo-run]")) throw new Error("run wrapper created");',
          '  });',
          '',
          '  await check("DeepSeek assistant .ds-markdown and ol are marked rtl and promoted", () => {',
          '    const md = document.getElementById("dsMarkdown");',
          '    const ol = document.getElementById("dsList");',
          '    if (md.getAttribute("data-hamsoo") !== "rtl") throw new Error("md=" + md.getAttribute("data-hamsoo"));',
          '    if (ol.getAttribute("data-hamsoo-box") !== "rtl") throw new Error("ol=" + ol.getAttribute("data-hamsoo-box"));',
          '  });',
          '',
          '  await check("DeepSeek single-span wrapper and Text node identity stay untouched (no React reparenting)", () => {',
          '    const h1 = document.getElementById("dsHeading");',
          '    const span = document.getElementById("dsHeadingSpan");',
          '    if (span.parentNode !== h1) throw new Error("span reparented to " + span.parentNode.tagName);',
          '    if (span.querySelector("[data-hamsoo-run]")) throw new Error("wrapper span injected inside h1 span");',
          '    if (span.firstChild !== window.__headingTextNode) throw new Error("original Text node was split or replaced");',
          '    if (!span.textContent.includes("\\u2066C:\\\\Program Files\\u2069")) throw new Error("missing LRI/PDI on path: " + JSON.stringify(span.textContent));',
          '  });',
          '',
          '  await check("DeepSeek KaTeX math and SVG islands are not wrapped or digit-localized", () => {',
          '    const p = document.getElementById("dsKatexP");',
          '    if (p.querySelector(".katex [data-hamsoo-run], svg [data-hamsoo-run]")) throw new Error("wrapped inside katex/svg");',
          '    if (/[\\u2066\\u2069]/.test(p.querySelector(".katex").textContent)) throw new Error("LRI/PDI leaked into katex");',
          '    if (!p.querySelector(".katex-html").textContent.includes("2026")) throw new Error("katex digits altered");',
          '    if (!p.querySelector("svg title").textContent.includes("2026")) throw new Error("svg digits altered");',
          '  });',
          '',
          '  await check("DeepSeek digits inside LRI/PDI stay ASCII while Persian digits convert and switch script", async () => {',
          '    const dp = document.getElementById("dsDigitsP");',
          '    if (!dp.textContent.includes("\\u06F5") || !dp.textContent.includes("\\u06F7")) throw new Error("fa digits missing: " + JSON.stringify(dp.textContent));',
          '    if (!dp.textContent.includes("Number 1849 - Date 2026")) throw new Error("ASCII digits inside isolate were converted: " + JSON.stringify(dp.textContent));',
          '    window.__push({ enabled: true, digitsEnabled: true, digitsScript: "ar", punctuationFixEnabled: true });',
          '    await wait(350);',
          '    if (!dp.textContent.includes("\\u0665") || !dp.textContent.includes("\\u0667")) throw new Error("ar digits missing: " + JSON.stringify(dp.textContent));',
          '    if (!dp.textContent.includes("Number 1849 - Date 2026")) throw new Error("ASCII digits altered on rescript: " + JSON.stringify(dp.textContent));',
          '  });',
          '',
          '  await check("DeepSeek settled multi-span and Latin-leading paragraphs survive React removeChild/insertBefore", async () => {',
          '    const md = document.getElementById("dsMarkdown");',
          '    const p1 = document.createElement("p");',
          '    p1.className = "ds-markdown-paragraph";',
          '    const s1 = document.createElement("span"); s1.textContent = "\u0627\u06cc\u0646 \u062e\u0637\u0627\u06cc DeepSeek ";',
          '    const s2 = document.createElement("span"); s2.textContent = "Chat \u0627\u0633\u062a (\u062f\u0631 Something went wrong.)";',
          '    p1.appendChild(s1); p1.appendChild(s2);',
          '    const p2 = document.createElement("p");',
          '    p2.className = "ds-markdown-paragraph";',
          '    const s3 = document.createElement("span"); s3.textContent = "DeepSeek \u0645\u0645\u06a9\u0646\u0647 \u0627\u062a\u0635\u0627\u0644 (stream) \u0631\u0648 \u0642\u0637\u0639 \u06a9\u0646\u0647.";',
          '    const origText3 = s3.firstChild;',
          '    p2.appendChild(s3);',
          '    md.appendChild(p1); md.appendChild(p2);',
          '    await wait(650);',
          '    if (!s1.textContent.includes("\\u2066") || !s2.textContent.includes("\\u2069")) throw new Error("cross-span LRI/PDI not applied");',
          '    if (!origText3.nodeValue.startsWith("\\u2066DeepSeek")) throw new Error("Latin-leading LRI not applied: " + JSON.stringify(origText3.nodeValue));',
          '    // Simulate React reconciling after ISOLATE_SETTLE_MS has elapsed',
          '    const replacement = document.createElement("code"); replacement.textContent = "DeepSeek Chat";',
          '    p1.insertBefore(replacement, s2);',
          '    p1.removeChild(s1);',
          '    p1.removeChild(s2);',
          '    origText3.nodeValue = "DeepSeek \u0628\u0647\u200c\u0631\u0648\u0632 \u0634\u062f.";',
          '    await wait(650);',
          '    if (origText3.nodeValue.includes("stream")) throw new Error("stale text merged back onto React node: " + JSON.stringify(origText3.nodeValue));',
          '    s3.removeChild(origText3);',
          '    const code2 = document.createElement("code"); code2.textContent = "stream";',
          '    s3.appendChild(document.createTextNode("\u0646\u0635\u0628 ")); s3.appendChild(code2);',
          '    await wait(350);',
          '    if (p2.getAttribute("data-hamsoo") !== "rtl") throw new Error("p2 lost rtl mark: " + p2.getAttribute("data-hamsoo"));',
          '  });',
          '',
          '  await check("DeepSeek copy event strips Hamsoo LRI/PDI characters cleanly", () => {',
          '    const dp = document.getElementById("dsDigitsP");',
          '    const range = document.createRange();',
          '    range.selectNodeContents(dp);',
          '    const sel = window.getSelection();',
          '    sel.removeAllRanges(); sel.addRange(range);',
          '    const dt = new DataTransfer();',
          '    const ev = new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true });',
          '    dp.dispatchEvent(ev);',
          '    sel.removeAllRanges();',
          '    if (!ev.defaultPrevented) throw new Error("copy handler did not sanitize tracked LRI/PDI");',
          '    const plain = dt.getData("text/plain");',
          '    const htmlOut = dt.getData("text/html");',
          '    if (/[\\u2066\\u2069]/.test(plain) || /[\\u2066\\u2069]/.test(htmlOut)) {',
          '      throw new Error("LRI/PDI leaked to clipboard: " + JSON.stringify({ plain, htmlOut }));',
          '    }',
          '    if (!plain.includes("Number 1849 - Date 2026")) throw new Error("copy lost text: " + JSON.stringify(plain));',
          '  });',
          '',
          '  await check("DeepSeek teardown removes LRI/PDI and preserves unrelated React sibling Text nodes", async () => {',
          '    const rs = document.getElementById("reactSiblings");',
          '    const dp = document.getElementById("dsDigitsP");',
          '    window.__push({ enabled: false });',
          '    await wait(500);',
          '    if (/[\\u2066\\u2069]/.test(document.body.textContent)) throw new Error("LRI/PDI survived disable teardown");',
          '    if (!dp.textContent.includes("5") || !dp.textContent.includes("7")) throw new Error("digits not restored on teardown: " + JSON.stringify(dp.textContent));',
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
