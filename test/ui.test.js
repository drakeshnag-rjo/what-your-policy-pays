// Executes the built page's script against a minimal DOM stub.
//
// The engine tests prove the arithmetic. This proves the page runs: every id it
// reaches for exists, render() completes, and the output is populated.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const builtPath = join(root, 'docs/index.html');

execFileSync(process.execPath, [join(root, 'build.js')], { cwd: root });
assert.ok(existsSync(builtPath), 'build did not produce docs/index.html');

const html = readFileSync(builtPath, 'utf8');

/* ---------- a DOM just large enough ---------- */

function makeNode(id = '') {
  return {
    id,
    tagName: '',
    children: [],
    style: {},
    _text: '',
    _html: '',
    className: '',
    value: '',
    checked: false,
    disabled: false,
    listeners: {},
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); if (v === '') this.children = []; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
  };
}

function buildDom(source) {
  const nodes = new Map();
  for (const [, id] of source.matchAll(/\sid="([^"]+)"/g)) {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
  }
  for (const [, attrs] of source.matchAll(/<input\b([^>]*)>/g)) {
    const id = /\sid="([^"]+)"/.exec(attrs)?.[1];
    if (!id) continue;
    const node = nodes.get(id);
    node.value = /\svalue="([^"]*)"/.exec(attrs)?.[1] ?? '';
    node.checked = /\schecked/.test(attrs);
  }
  for (const [, attrs, body] of source.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const id = /\sid="([^"]+)"/.exec(attrs)?.[1];
    if (!id) continue;
    const options = [...body.matchAll(/<option\s+value="([^"]*)"([^>]*)>/g)];
    const chosen = options.find((o) => /\bselected\b/.test(o[2])) ?? options[0];
    nodes.get(id).value = chosen ? chosen[1] : '';
  }
  return {
    nodes,
    document: {
      getElementById: (id) => nodes.get(id) ?? null,
      createElement: (tag) => {
        const n = makeNode();
        n.tagName = tag.toUpperCase();
        return n;
      },
    },
  };
}

function runPage() {
  const script = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(script, 'no <script> block found');
  const dom = buildDom(html);
  new Function('document', script[1])(dom.document);
  return dom;
}

/* ---------- the page as an artefact ---------- */

test('the built page is self-contained', () => {
  assert.ok(!/<script[^>]+\ssrc=/.test(html), 'external script tag');
  assert.ok(!/<link[^>]+stylesheet/.test(html), 'external stylesheet');
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(html), 'external URL');
  assert.ok(!/^\s*(import|export)\s/m.test(html), 'module syntax survived the build');
});

test('every colour token is defined on bare :root', () => {
  const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(html)[1];
  const declared = new Set([...rootBlock.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...html.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !declared.has(v)), []);
});

test('the explicit dark theme redefines the full colour set', () => {
  const bare = /:root\s*\{([\s\S]*?)\}/.exec(html)[1];
  const dark = /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/.exec(html)[1];
  const tokens = (b) => new Set([...b.matchAll(/(--[\w-]+)\s*:\s*(#|rgba)/g)].map((m) => m[1]));
  assert.deepEqual([...tokens(bare)].filter((t) => !tokens(dark).has(t)), []);
});

/* ---------- the page in motion ---------- */

test('the page renders without throwing', () => {
  const dom = runPage();
  assert.ok(dom.nodes.size > 30);
  assert.equal(dom.nodes.get('errorBox').innerHTML, '', 'defaults must not trip validation');
});

test('THE HEADLINE: ₹5L of cover meets 45% of a ₹5L bill', () => {
  const { nodes } = runPage();
  assert.equal(nodes.get('fCover').textContent, '₹5.00 L');
  assert.equal(nodes.get('fPaid').textContent, '₹2.24 L');
  assert.equal(nodes.get('fLost').textContent, '₹2.76 L');
  assert.equal(nodes.get('ratioPill').textContent, '45% of the bill met');
  assert.equal(nodes.get('ratioPill').className, 'pill alarm');
});

test('the room clause is explained with the reader’s own numbers', () => {
  const { nodes } = runPage();
  const line = nodes.get('ratioLine').innerHTML;
  assert.match(line, /₹15,000<\/strong> a day/);
  assert.match(line, /₹5,000<\/strong>/);
  assert.match(line, /33%/);
  // The correction that most explainers get wrong must be stated.
  assert.match(line, /pharmacy, implants and diagnostics of ₹1\.90 L are paid in full/);
  assert.match(line, /Associated Medical Expenses/);
});

test('the bar splits the bill into the payout and every deduction', () => {
  const { nodes } = runPage();
  const svg = nodes.get('bar').innerHTML;
  assert.match(svg, /<svg[^>]+viewBox=/);
  assert.match(svg, /aria-label=/);
  assert.ok(svg.includes('var(--good)'), 'payout segment missing');
  assert.ok(svg.includes('var(--alarm)'), 'loss segments missing');
  assert.ok(!/#[0-9a-fA-F]{6}/.test(svg), 'bar contains a hard-coded colour');
  // Paid plus three losses.
  assert.equal(nodes.get('barLegend').innerHTML.match(/<span>/g).length, 4);
});

test('every loss is listed with the reason it applied', () => {
  const { nodes } = runPage();
  const rows = nodes.get('lossRows').children;
  assert.equal(rows.length, 3);
  const labels = rows.map((r) => r.children[0].textContent);
  assert.deepEqual(labels, ['Proportionate deduction', 'Co-payment', 'Consumables & non-payable items']);
  assert.equal(rows[0].children[1].textContent, '₹1,80,000');
  assert.match(rows[0].children[2].textContent, /paid at 33%/);
});

test('the ranked fixes put the room cap first', () => {
  const { nodes } = runPage();
  const rows = nodes.get('fixRows').children;
  assert.ok(rows.length >= 3);
  assert.match(rows[0].children[0].textContent, /no room rent cap/);
  assert.equal(rows[0].children[1].textContent, '₹1,44,000');
  assert.equal(rows.filter((r) => r.className === 'pick').length, 1);
});

test('waiting periods are listed, with the moratorium last', () => {
  const { nodes } = runPage();
  const waits = nodes.get('waits').children;
  // initial, specific, PED, moratorium
  assert.equal(waits.length, 4);
  const labels = waits.map((w) => w.children[0].textContent);
  assert.match(labels[0], /Initial waiting period \(30 days\)/);
  assert.match(labels[3], /Moratorium \(60 months\)/);
});

test('a non-compliant PED period is flagged on the page', () => {
  const { nodes } = runPage();
  // The default wording says 48 months; the cap has been 36 since April 2024.
  const ped = nodes.get('waits').children[2];
  const flag = ped.children.find((c) => c.className === 'flagbox');
  assert.ok(flag, 'no compliance flag rendered');
  assert.match(flag.textContent, /cap is 36 months/);
});

test('a pre-existing claim is shown as refused, with the date it clears', () => {
  const { nodes } = runPage();
  assert.equal(nodes.get('outlookVerdict').className, 'verdict is-alarm');
  assert.match(nodes.get('outlookHeadline').innerHTML, /refused today/);
  assert.match(nodes.get('outlookHeadline').innerHTML, /2027-04-01/);
  assert.match(nodes.get('outlookDetail').textContent, /does not end a waiting period/);
});

test('an accident claim clears immediately', () => {
  const { nodes } = runPage();
  nodes.get('conditionType').value = 'accident';
  nodes.get('controls').listeners.change[0]();
  assert.equal(nodes.get('outlookVerdict').className, 'verdict is-good');
  assert.match(nodes.get('outlookHeadline').innerHTML, /clear the waiting periods/);
});

test('clauses are split into the ones that bit and the ones that did not', () => {
  const { nodes } = runPage();
  const bit = nodes.get('clausesBit').children;
  const quiet = nodes.get('clausesQuiet').children;
  assert.equal(bit.length, 3);
  assert.equal(bit.length + quiet.length, 10);
  assert.match(nodes.get('bitLabel').textContent, /cost you money/);
  // The costliest clause leads, and carries its rupee figure.
  const head = bit[0].children[0];
  assert.equal(head.children[0].textContent, 'Proportionate deduction');
  assert.equal(head.children[1].textContent, '− ₹1,80,000');
  // A quiet clause carries no figure.
  assert.equal(quiet[0].children[0].children.length, 1);
});

test('the document’s own words are quoted, separately from the translation', () => {
  const { nodes } = runPage();
  const clause = nodes.get('clausesBit').children[0];
  const quote = clause.children.find((c) => c.className === 'says');
  assert.ok(quote, 'no quoted wording rendered');
  assert.match(quote.textContent, /^"/, 'the wording should be quoted verbatim');
  assert.ok(clause.children.some((c) => c.className === 'means'));
  assert.ok(clause.children.some((c) => c.className === 'watch'));
});

/* ---------- interaction ---------- */

test('removing the room cap changes the settlement and the advice', () => {
  const { nodes } = runPage();
  nodes.get('roomRentCapType').value = 'none';
  nodes.get('controls').listeners.change[0]();

  assert.equal(nodes.get('fPaid').textContent, '₹3.68 L'); // 4,60,000 less 20% co-pay
  assert.match(nodes.get('ratioLine').innerHTML, /within eligibility/);
  assert.ok(!nodes.get('clausesBit').children.some((c) => c.children[0].children[0].textContent === 'Proportionate deduction'));
  // The now-irrelevant percentage field is disabled.
  assert.equal(nodes.get('roomRentCapPct').disabled, true);
});

test('an empty bill produces a clear message, not a broken page', () => {
  const { nodes } = runPage();
  for (const id of ['roomRent', 'nursingAndOT', 'professionalFees', 'diagnostics', 'pharmacyAndImplants', 'other', 'consumables']) {
    nodes.get(id).value = '0';
  }
  nodes.get('controls').listeners.input[0]();
  assert.match(nodes.get('errorBox').innerHTML, /at least one line of the hospital bill/);
});
