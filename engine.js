/* The parts of ballistics/engine.py and meaning.py that work on text, so a visitor can check a
   message in the browser. tests/test_page_engine.py checks that both versions agree. */
"use strict";
(function (root) {
const WEIGHTS = {account: 3, wallet: 3, device: 3, domain: 2, phone: 2};
const NAMES = {account: "bank account", wallet: "crypto wallet", device: "device", domain: "website", phone: "phone number"};
const SUPPORT = .3, SCRIPT_MAX = 2, DECISIVE = 3, STRONG = 3, MODERATE = 1.5, SCRIPT_ALONE = .5, TRANSLATED_FROM = .7, TRANSLATED_MAX = 1.2;
const LETTERS = {"أ":"ا","إ":"ا","آ":"ا","ٱ":"ا","ى":"ي","ة":"ه","ؤ":"و","ئ":"ي","ـ":"","’":"'","٬":",","٫":"."};
for (let i = 0; i < 10; i++) LETTERS[String.fromCharCode(0x660 + i)] = String(i);
const plain = s => [...s].map(c => c in LETTERS ? LETTERS[c] : c).join("");
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round2 = x => Math.round((x + Number.EPSILON) * 100) / 100;

function tokens(text) {
  text = plain(text.normalize("NFKC").toLowerCase()).normalize("NFD").replace(/\p{M}/gu, "");
  text = text.replace(/(?<=\d),(?=\d{3})/g, "");
  return text.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)?/gu) || [];
}

function phrases(text) {
  const t = tokens(text), out = new Set();
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3).join(" "));
  return out;
}

function longestShared(a, b) {
  const ta = tokens(a), tb = tokens(b);
  let best = 0, end = 0, prev = new Array(tb.length + 1).fill(0);
  ta.forEach((wa, i) => {
    const cur = new Array(tb.length + 1).fill(0);
    tb.forEach((wb, j) => { if (wa === wb) { cur[j + 1] = prev[j] + 1; if (cur[j + 1] > best) { best = cur[j + 1]; end = i + 1; } } });
    prev = cur;
  });
  return ta.slice(end - best, end).join(" ");
}

class ScriptModel {
  constructor(background) {
    this.n = background.length; this.df = new Map(); this.seen = new Map();
    for (const doc of background) for (const p of phrases(doc)) this.df.set(p, (this.df.get(p) || 0) + 1);
  }
  rarity(p) { return Math.log10((this.n + 1) / ((this.df.get(p) || 0) + 1)); }
  phrases(text) { if (!this.seen.has(text)) this.seen.set(text, phrases(text)); return this.seen.get(text); }
  /* found: optional [score, words in a, words in b] from compareMeaning */
  compare(a, b, found) {
    const words = this.compareWords(a, b);
    if (words.weight >= SUPPORT || !found || found[0] < TRANSLATED_FROM) return words;
    const weight = clamp(SCRIPT_ALONE + (found[0] - TRANSLATED_FROM) * 2.5, 0, TRANSLATED_MAX);
    return {layer: "script", weight: round2(weight), reason: `Says the same unusual thing in another language: "${found[1]}" and "${found[2]}"`};
  }
  compareWords(a, b) {
    const pa = this.phrases(a), pb = this.phrases(b), sum = it => { let s = 0; for (const p of it) s += this.rarity(p); return s; };
    const shared = [...pa].filter(p => pb.has(p));
    if (!shared.length) return {layer: "script", weight: 0, reason: "No distinctive wording in common"};
    const smaller = Math.min(sum(pa), sum(pb)), total = sum(shared);
    const weight = clamp((smaller > 0 ? total / smaller : 0) * (total / shared.length / Math.log10(this.n + 1)) * 4, 0, SCRIPT_MAX);
    return weight < SUPPORT ? {layer: "script", weight: round2(weight), reason: "Only common scam wording in common"}
      : {layer: "script", weight: round2(weight), reason: `Shares unusual wording: "${longestShared(a, b)}"`};
  }
}

function sameForm(kind, value) {
  value = value.trim().toLowerCase();
  if (kind === "phone") {
    const digits = plain(value).replace(/\D/g, "");
    if (value.startsWith("+") || digits.startsWith("00")) return "+" + digits.replace(/^00/, "");
    if (digits.startsWith("971") && digits.length >= 11) return "+" + digits;
    return digits.startsWith("0") ? "+971" + digits.slice(1) : digits;
  }
  if (kind === "domain") return value.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
  if (kind === "wallet") return value.replaceAll(" ", "");
  return value.replace(/[\s-]/g, "");
}

function sharedDetails(a, b, publicNumbers) {
  let total = 0; const found = [], ignored = [];
  for (const [kind, weight] of Object.entries(WEIGHTS)) {
    const open = new Set(publicNumbers.map(p => sameForm(kind, p))), theirs = new Set((b[kind] || []).map(v => sameForm(kind, v)));
    const mine = new Map((a[kind] || []).map(v => [sameForm(kind, v), v]));
    for (const form of [...mine.keys()].sort()) {
      if (!theirs.has(form)) continue;
      if (open.has(form)) ignored.push(`${NAMES[kind]} ${mine.get(form)}`);
      else { total += weight; found.push(`${NAMES[kind]} ${mine.get(form)}`); }
    }
  }
  const layer = "infrastructure";
  if (found.length) return {layer, weight: total, reason: "Same " + found.join(" and ")};
  if (ignored.length) return {layer, weight: 0, reason: `Same ${ignored.join(" and ")}, ignored because it is a public number that callers can fake`};
  return {layer, weight: 0, reason: "No shared numbers, accounts or devices"};
}

/* The rule in decide(), for a message without audio. */
function decide(evidence) {
  const w = Object.fromEntries(evidence.map(e => [e.layer, e.weight])), score = round2(evidence.reduce((s, e) => s + e.weight, 0));
  const supporting = evidence.filter(e => e.weight >= SUPPORT).length, decisive = w.infrastructure >= DECISIVE;
  if (decisive || (w.infrastructure >= SUPPORT && supporting >= 2 && score >= MODERATE))
    return {score, level: score >= STRONG && supporting >= 2 ? "strong" : "moderate"};
  return {score, level: w.infrastructure >= SUPPORT ? "detail" : w.script >= SCRIPT_ALONE ? "script" : "none"};
}

/* Finds phone numbers, accounts, websites and wallets in ordinary text. */
function findDetails(text) {
  const out = {}, add = (kind, v) => { v = v.trim(); const l = out[kind] = out[kind] || []; if (!l.some(x => sameForm(kind, x) === sameForm(kind, v))) l.push(v); };
  let rest = text;
  const take = (re, kind, ok = () => true) => { rest = rest.replace(re, m => ok(m) ? (add(kind, m), " ") : m); };
  take(/\bdemo[- ]wallet[- ][a-z0-9]+\b/gi, "wallet");
  take(/\b(?:0x[0-9a-f]{40}|bc1[a-z0-9]{25,60}|T[1-9A-HJ-NP-Za-km-z]{33})\b/g, "wallet");
  take(/\bdemo[- ]acc[- ]\d+\b/gi, "account");
  take(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, "account");
  take(/\b(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s،؟]*)?/gi, "domain", m => !/@/.test(m));
  take(/(?:\+|00)?[\d\u0660-\u0669](?:[\s().-]?[\d\u0660-\u0669]){6,14}/g, "phone");
  return out;
}

/* ---------- meaning, only used after the visitor loads the language model ---------- */

function stretches(text) {
  const runs = [];
  for (const word of text.replace(/[\u064b-\u065f\u0670\u0640]/g, "").match(/[\p{L}\p{N}_]+(?:['’][\p{L}\p{N}_]+)?/gu) || []) {
    const arabic = /[\u0600-\u06ff]/.test(word), last = runs[runs.length - 1];
    if (last && last[0] === arabic) last[1].push(word); else runs.push([arabic, [word]]);
  }
  return runs.filter(([, w]) => w.length >= 4).flatMap(([arabic, w]) =>
    Array.from({length: Math.max(1, w.length - 7)}, (_, i) => [arabic, w.slice(i, i + 8).join(" ")]));
}

function unpack(base64) {
  const bytes = Int8Array.from(atob(base64), c => c.charCodeAt(0)), rows = [];
  for (let i = 0; i < bytes.length; i += 384) rows.push(Float32Array.from(bytes.subarray(i, i + 384), x => x / 127));
  return rows;
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const ordinary = (v, background) => { const top = background.map(b => dot(v, b)).sort((x, y) => y - x).slice(0, 3); return top.reduce((s, x) => s + x, 0) / 3; };

/* Each side: {parts: [[is Arabic, words]], vectors: [...], ordinary: [...]} */
function compareMeaning(a, b) {
  let best = null;
  a.parts.forEach(([arabic, words], i) => b.parts.forEach(([other, theirs], j) => {
    if (arabic === other) return;
    const score = 2 * dot(a.vectors[i], b.vectors[j]) - a.ordinary[i] - b.ordinary[j];
    if (!best || score > best[0]) best = [score, words, theirs];
  }));
  return best;
}

const api = {NAMES, ScriptModel, sameForm, sharedDetails, decide, findDetails, stretches, unpack, ordinary, compareMeaning, tokens, longestShared};
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
