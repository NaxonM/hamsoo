'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { test, assert } = require('./harness');
const { findChrome, createHarnessDir, ROOT } = require('../scripts/uiharness');
const util = require(path.join(ROOT, 'src', 'shared', 'settings-util'));

// --- Node behavioral tests ---

test('audit #3: website/index.html download link matches package version and uses Alt+Shift+R', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const html = fs.readFileSync(path.join(ROOT, 'website', 'index.html'), 'utf8');
  assert.ok(
    html.includes('releases/download/v' + pkg.version + '/hamsoo-chromium.zip'),
    'website download URL must point to current version ' + pkg.version
  );
  assert.equal(html.includes('Alt+Shift+H'), false, 'stale Alt+Shift+H shortcut must not appear');
  assert.ok(html.includes('Alt+Shift+R'), 'actual Alt+Shift+R shortcut must appear');
});

test('audit #4: normalized lastAcked preserves concurrent background enabled/lang writes', () => {
  const acked = {
    enabled: true,
    lang: 'auto',
    fontSize: 15,
    sites: { chatgpt: true },
    customSites: [],
    siteOverrides: {},
    customSelectors: {}
  };
  const local = Object.assign({}, acked, { fontSize: 18 });
  const incoming = Object.assign({}, acked, { enabled: false, lang: 'en' });
  const rebased = util.rebasePendingSettings(acked, local, incoming);
  assert.equal(rebased.enabled, false, 'background toggle must survive');
  assert.equal(rebased.lang, 'en', 'background lang change must survive');
  assert.equal(rebased.fontSize, 18, 'local unacked slider edit must survive');
});

test('audit #5: addSite awaits persistNow and removals roll back on failure', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'popup.js'), 'utf8');
  const addStart = src.indexOf('action.onclick = async () => {');
  const addBody = src.slice(addStart, addStart + 900);
  assert.ok(addBody.includes('const saved = await persistNow()'), 'addSite must await persistNow');
  assert.ok(addBody.indexOf('if (!saved)') < addBody.indexOf('pushCustomSites()'), 'pushCustomSites gated on saved');

  const remSiteStart = src.indexOf('async function removeCustomSite(pattern)');
  const remSiteBody = src.slice(remSiteStart, remSiteStart + 700);
  assert.ok(remSiteBody.includes('persistNow({ removeCustomSite: pattern })'), 'removeCustomSite sends atomic patch');
  assert.ok(remSiteBody.includes('settings.customSites = prevSites'), 'removeCustomSite rolls back on failure');

  const remSelStart = src.indexOf('async function removeCustomSelector(hostKey, selector)');
  const remSelBody = src.slice(remSelStart, remSelStart + 600);
  assert.ok(remSelBody.includes('persistNow({ removeCustomSelector:'), 'removeCustomSelector sends atomic patch');
  assert.ok(remSelBody.includes('settings.customSelectors = prevSelectors'), 'removeCustomSelector rolls back on failure');
});

test('audit #6: updateBrowserCommandShortcut resets/updates on Firefox and checks browser state on Chromium', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'popup.js'), 'utf8');
  const fnStart = src.indexOf('async function updateBrowserCommandShortcut');
  const fnEnd = src.indexOf('function renderCurrentSite');
  const fnSrc = src.slice(fnStart, fnEnd);

  // Firefox: reset() called when resetting to Alt+Shift+R
  let resetCalled = 0;
  let updateCalled = 0;
  const ffSandbox = {
    HamsooUtil: util,
    browserCommandChecked: true,
    browserCommandShortcut: 'Ctrl+Shift+H',
    canRebindBrowserCommand: () => true,
    api: {
      commands: {
        reset: async () => { resetCalled += 1; },
        update: async () => { updateCalled += 1; }
      }
    }
  };
  vm.createContext(ffSandbox);
  vm.runInContext(fnSrc, ffSandbox);
  const ffRes = await ffSandbox.updateBrowserCommandShortcut('Alt+Shift+R');
  assert.equal(resetCalled, 1, 'Firefox must call commands.reset for default shortcut');
  assert.equal(ffRes.isGlobal, true);

  // Firefox without commands.reset falls back to commands.update
  const ffNoResetSandbox = {
    HamsooUtil: util,
    browserCommandChecked: true,
    browserCommandShortcut: 'Ctrl+Shift+H',
    canRebindBrowserCommand: () => true,
    api: {
      commands: {
        update: async () => { updateCalled += 1; }
      }
    }
  };
  vm.createContext(ffNoResetSandbox);
  vm.runInContext(fnSrc, ffNoResetSandbox);
  const ffRes2 = await ffNoResetSandbox.updateBrowserCommandShortcut('Alt+Shift+R');
  assert.equal(updateCalled, 1, 'Firefox without reset must call commands.update');
  assert.equal(ffRes2.isGlobal, true);

  // Chromium with unset browser command reports isGlobal: false even for Alt+Shift+R
  const crSandbox = {
    HamsooUtil: util,
    browserCommandChecked: true,
    browserCommandShortcut: '',
    canRebindBrowserCommand: () => false,
    api: {}
  };
  vm.createContext(crSandbox);
  vm.runInContext(fnSrc, crSandbox);
  const crRes = await crSandbox.updateBrowserCommandShortcut('Alt+Shift+R');
  assert.equal(crRes.isGlobal, false, 'Chromium with unset command must report isGlobal: false');
});

test('audit #7: formatShortcutFromEvent uses physical event.code across Persian/macOS layouts', () => {
  assert.equal(
    util.formatShortcutFromEvent({ altKey: true, shiftKey: true, key: 'ق', code: 'KeyR' }),
    'Alt+Shift+R'
  );
  assert.equal(
    util.formatShortcutFromEvent({ altKey: true, shiftKey: true, key: '‰', code: 'KeyR' }),
    'Alt+Shift+R'
  );
  assert.equal(
    util.formatShortcutFromEvent({ ctrlKey: true, key: '۳', code: 'Digit3' }),
    'Ctrl+3'
  );
  assert.equal(
    util.formatShortcutFromEvent({ key: 'ق', code: 'KeyR' }, { defaultModifier: 'Alt' }),
    'Alt+R'
  );
  assert.equal(
    util.formatShortcutFromEvent({ altKey: true, key: 'Alt', code: 'AltLeft' }),
    null
  );
});

test('audit #9: importSettings drops ghost customFonts when fonts payload is empty', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'popup.js'), 'utf8');
  const start = src.indexOf('async function importSettings(file)');
  const end = src.indexOf('const faDigits =', start);
  const fnSrc = src.slice(start, end);
  assert.ok(fnSrc.includes('else if (globalThis.HamsooFontDB)'), 'must filter customFonts against FontDB when no font payload');
  assert.ok(fnSrc.includes('persistNow({ replace: settings })'), 'import must persist via replace patch');
});

test('audit #10: background serializes syncCustomSites and routes migrateStoredSettings through writeSettings', async () => {
  const bgSrc = fs.readFileSync(path.join(ROOT, 'src', 'background.js'), 'utf8');
  const migStart = bgSrc.indexOf('async function migrateStoredSettings()');
  const migBody = bgSrc.slice(migStart, migStart + 450);
  assert.ok(migBody.includes('writeSettings('), 'migrateStoredSettings must use writeSettings');
  assert.equal(migBody.includes('storage.local.set'), false, 'migrateStoredSettings must not write storage directly');

  // Behavioral check: concurrent syncCustomSites calls execute sequentially
  const syncStart = bgSrc.indexOf('let syncSitesChain = Promise.resolve();');
  const syncEnd = bgSrc.indexOf('// Never fire-and-forget', syncStart);
  const syncSrc = bgSrc.slice(syncStart, syncEnd);

  const registered = new Set();
  const events = [];
  const sandbox = {
    HamsooUtil: util,
    readCustomSites: async () => ['https://a.example/*'],
    siteScriptId: (p) => 'hamsoo-site-' + p,
    api: {
      scripting: {
        getRegisteredContentScripts: async () => Array.from(registered).map(id => ({ id })),
        unregisterContentScripts: async ({ ids }) => { ids.forEach(id => registered.delete(id)); },
        registerContentScripts: async (arr) => {
          await new Promise(r => setTimeout(r, 15));
          for (const item of arr) {
            if (registered.has(item.id)) throw new Error('duplicate id: ' + item.id);
            registered.add(item.id);
            events.push(item.id);
          }
        }
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(syncSrc, sandbox);

  const [r1, r2] = await Promise.all([
    sandbox.syncCustomSites(['https://a.example/*']),
    sandbox.syncCustomSites(['https://a.example/*'])
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(events.length, 1, 'second concurrent sync must see first registration and not fail');
});

test('audit #11: scripts/zip.js uses cwd dir with "." for Unix zip fallback', () => {
  const zipSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'zip.js'), 'utf8');
  assert.ok(zipSrc.includes("execFileSync('zip', ['-rq', zipPath, '.'], { cwd: dir"), 'Unix fallback must zip "." from dir');
  assert.equal(zipSrc.includes('execSync('), false, 'zip.js must not use shell execSync');
});

test('audit #14: dead helpers BIDI_CONTROL_RE and setNativeValue removed from content.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'content.js'), 'utf8');
  assert.equal(src.includes('BIDI_CONTROL_RE'), false);
  assert.equal(src.includes('setNativeValue'), false);
});

test('audit #15: planLTRIsolates keeps trailing plural possessives inside one isolate', () => {
  const cases = [
    ["تنظیمات users' guide را ببینید", "users' guide"],
    ['تنظیمات users’ guide را ببینید', 'users’ guide'],
    ["در فایل developers' notes آمده است", "developers' notes"]
  ];
  for (const [text, expected] of cases) {
    const runs = util.planLTRIsolates(text);
    assert.equal(runs.length, 1, 'must stay one isolate for: ' + text);
    assert.equal(runs[0].text, expected);
  }
  // Real single-quoted spans must still split at quote boundaries
  const quoted = util.planLTRIsolates("واژهٔ 'hello' در فارسی");
  assert.equal(quoted.length, 1);
  assert.equal(quoted[0].text, 'hello');
});

test('audit #16: fonts.js storage.onChanged re-applies i18n when settings.lang changes', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'fonts.js'), 'utf8');
  const idx = src.indexOf('api.storage.onChanged.addListener');
  const body = src.slice(idx, idx + 600);
  assert.ok(body.includes('resolveLang(settings.lang)'), 'must resolve updated lang');
  assert.ok(body.includes('applyDom(document, LANG)'), 'must re-apply DOM translations');
});

// --- Chromium browser behavioral tests ---

const chromeBin = findChrome();
if (!chromeBin) {
  console.log('  ! audit browser tests skipped: no Chromium binary found.');
} else {
  test('audit #1, #2, #8, #12: browser regressions (inline span streaming, non-RTL digit restore, static font weight, shadowRoot pruning)', () => {
    const dir = createHarnessDir({
      seedSettings: { enabled: true, digitsEnabled: true, digitsScript: 'fa', font: 'Shabnam', fontWeight: 700 }
    });
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><link rel="stylesheet" href="content.css">
</head><body>
<p id="streamP"><span id="streamSpan">Hello</span></p>
<p id="restoreP">تعداد 123 مورد در test file وجود دارد</p>
<div id="shadowHost"></div>
<script src="stub.js"></script>
<script>
(function(){
  var listeners = [];
  chrome.storage.onChanged = { addListener: function(fn){ listeners.push(fn); } };
  window.__push = function(s){
    chrome.storage.local.set({ settings: s });
    for (var i = 0; i < listeners.length; i++) listeners[i]({ settings: { newValue: s } }, 'local');
  };
  var host = document.getElementById('shadowHost');
  var sr = host.attachShadow({ mode: 'open' });
  var sp = document.createElement('p');
  sp.textContent = 'متن داخل سایه';
  sr.appendChild(sp);
  window.__shadowP = sp;
})();
</script>
<script src="shared/settings-util.js"></script>
<script src="content.js"></script>
<script>
(async () => {
  const out = {};
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(800);

  // #8: Shabnam is static -> data-hamsoo-weight must NOT be set even with fontWeight: 700
  out.staticFontNoWeight = !document.documentElement.hasAttribute('data-hamsoo-weight');

  // #1: Mutate text inside child <span> of <p>; <p> must reclassify to rtl
  document.getElementById('streamSpan').textContent = 'سلام دنیا';
  await wait(350);
  out.spanStreamReclassified = document.getElementById('streamP').getAttribute('data-hamsoo') === 'rtl';

  // #2: #restoreP had Persian + digits + bare LTR run; flip to English-only and verify digits restored to 123
  const rp = document.getElementById('restoreP');
  out.digitsLocalizedInitially = rp.textContent.includes('۱۲۳') && Boolean(rp.querySelector('[data-hamsoo-run="ltr"]'));
  rp.textContent = 'There are 123 items in test file';
  await wait(350);
  out.digitsRestoredAfterFlip = rp.textContent === 'There are 123 items in test file' && !rp.querySelector('[data-hamsoo-run]');

  // #12: Detach shadowHost and trigger settings update; detached shadowRoot must be pruned cleanly
  document.getElementById('shadowHost').remove();
  window.__push({ enabled: true, digitsEnabled: true, digitsScript: 'fa', font: 'Vazirmatn', fontWeight: 700 });
  await wait(350);
  out.varFontHasWeight = document.documentElement.hasAttribute('data-hamsoo-weight');

  document.title = 'HAMSOO_RESULTS:' + btoa(unescape(encodeURIComponent(JSON.stringify(out))));
})();
</script></body></html>`;
    fs.writeFileSync(path.join(dir, 'audit-regressions.html'), html);
    const dumped = execFileSync(chromeBin, [
      '--headless', '--no-sandbox', '--disable-gpu',
      '--virtual-time-budget=12000', '--dump-dom', 'file://' + path.join(dir, 'audit-regressions.html')
    ], { encoding: 'utf8', timeout: 45000 });
    const m = /HAMSOO_RESULTS:([A-Za-z0-9+/=]+)/.exec(dumped);
    assert.ok(m, 'missing browser result marker');
    const out = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    assert.equal(out.staticFontNoWeight, true, '#8: static font Shabnam must not set data-hamsoo-weight');
    assert.equal(out.spanStreamReclassified, true, '#1: mutating child span must reclassify parent p');
    assert.equal(out.digitsLocalizedInitially, true, '#2: precondition failed');
    assert.equal(out.digitsRestoredAfterFlip, true, '#2: digits and LTR runs must restore cleanly when block flips to LTR');
    assert.equal(out.varFontHasWeight, true, '#8: variable font Vazirmatn must set data-hamsoo-weight');
  });
}
