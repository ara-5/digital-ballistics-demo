/* Three tools built on the same data: check a pasted message, what to act on first, and draft public
   warnings. Uses the helpers in index.html. */
"use strict";

/* ---------- check a message ---------- */

const EXAMPLES = {
  "Same gang, new caller": "Dad, it's me, I'm at the hospital. The clerk at the front counter only accepts a transfer before the shift ends. Please send it to DEMO-ACC-7741.",
  "Possible copycat": "Hello, this is the clinic. The clerk at the front counter only accepts a transfer before the shift ends. The account is DEMO-ACC-9999.",
  "Arabic call": "الطرد محجوز في المستودع الجاف ولن يخرج قبل ختم الإفراج. اتصل بنا على ٠٥٠٠٠٠١٠٥٠",
  "English version of an Arabic script": "The parcel is held in the dry warehouse and will not leave before the release stamp. Pay the stamp fee now.",
  "Harmless message": "Hi, are we still meeting for lunch at one? I booked the table by the window.",
};
const LIBRARY = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
const LANGUAGE_MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
let scripts = null, language = null;

function compareMessage(text, mine) {
  scripts = scripts || new Engine.ScriptModel(window.DEMO.background);
  const details = Engine.findDetails(text), out = [];
  for (const [set, d] of Object.entries(ALL)) for (const c of d.cases) {
    const found = mine && language ? Engine.compareMeaning(mine, language.cases[c.id]) : null;
    const script = scripts.compare(text, c.transcript, found), shared = Engine.sharedDetails(details, c.identifiers, d.public);
    const {score, level} = Engine.decide([script, shared]);
    const kind = level === "script" || level === "detail" ? level : level !== "none" ? "gang" : / ignored /.test(shared.reason) ? "public" : "";
    if (kind) out.push({set, c, kind, score, reasons: [script, shared].filter(e => e.weight >= .3 || (e === shared && kind === "public")).map(e => e.reason)});
  }
  const order = ["gang", "script", "detail", "public"];
  return {details, matches: out.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || y.score - x.score)};
}

const KIND = {gang: "Same gang", script: "Same script", detail: "Shared detail", public: "Public number"};

function showMatches({details, matches}, text) {
  const n = kind => matches.filter(m => m.kind === kind).length, total = Object.values(ALL).reduce((s, d) => s + d.cases.length, 0);
  const many = k => plural(n(k), "report");
  const canTranslate = !language && Engine.stretches(text).some(([, words]) => /\p{L}/u.test(words));      // words to compare, model not loaded yet
  const headline = n("gang") ? `This looks like the same gang as ${many("gang")}.`
    : n("script") ? `This uses the same script as ${many("script")}, but nothing ties it to the same people. It may be a copycat.`
    : n("detail") ? `One detail matches ${many("detail")}. Nothing else matches, so it needs checking.`
    : n("public") ? "The only match is a public number that scammers fake, so it does not count."
    : canTranslate ? `No match in the same language. To look for the same script in the other language, press "Also compare across languages" below.`
    : `No match among the ${total} invented reports in this demo.`;
  const listed = Object.entries(details).flatMap(([kind, vs]) => vs.map(v => `${Engine.NAMES[kind]} <bdi>${esc(v)}</bdi>`));
  const show = matches.slice(0, 6);
  $("#tryout").innerHTML = `<p class="answer"><strong>${headline}</strong></p>
    ${listed.length ? `<p class="small quiet">Found in the text: ${listed.join(", ")}</p>` : ""}
    ${show.length ? `<ul class="matches">${show.map(m => `<li><span class="badge">${KIND[m.kind]}</span> <button class="text" data-open="${esc(m.set + "/" + m.c.id)}">${esc(m.c.id)}, ${esc(m.c.title)}</button><div class="small">${m.reasons.map(reason).join("<br>")}</div></li>`).join("")}</ul>` : ""}
    ${matches.length > show.length ? `<p class="small quiet">And ${matches.length - show.length} more.</p>` : ""}`;
  $("#language").hidden = !canTranslate;
}

async function checkMessage() {
  const text = $("#message").value.trim(), out = $("#tryout");
  if (!text) { out.innerHTML = "<p>Paste a message, a phone number or a website first.</p>"; $("#language").hidden = true; return; }
  let mine = null;
  if (language) {
    out.innerHTML = "<p>Comparing across languages...</p>";
    mine = await language.prepare(text);
    if ($("#message").value.trim() !== text) return;             // the text changed while this ran
  }
  showMatches(compareMessage(text, mine), text);
}

async function loadLanguage() {
  const button = $("#language button"), note = $("#language p"), before = note.textContent;
  button.disabled = true; note.textContent = "Loading the language model...";
  try {
    const [{pipeline}, data] = await Promise.all([import(LIBRARY), fetch("meaning.json").then(r => { if (!r.ok) throw new Error("meaning.json"); return r.json(); })]);
    const model = await pipeline("feature-extraction", LANGUAGE_MODEL, {dtype: "q8",
      progress_callback: p => { if (p.status === "progress" && /onnx/.test(p.file)) note.textContent = `Loading the language model: ${Math.round(p.progress)}%`; }});
    const background = Engine.unpack(data.background);
    const cases = Object.fromEntries(Object.entries(data.cases).map(([id, c]) => [id, {...c, vectors: Engine.unpack(c.vectors)}]));
    const prepare = async text => {
      const parts = Engine.stretches(text); if (!parts.length) return null;
      const t = await model(parts.map(p => p[1]), {pooling: "mean", normalize: true}), size = t.dims[1];
      const vectors = parts.map((_, i) => t.data.slice(i * size, (i + 1) * size));
      return {parts, vectors, ordinary: vectors.map(v => Engine.ordinary(v, background))};
    };
    language = {cases, prepare};
    await checkMessage();
  } catch (e) { console.warn(e); note.textContent = "The language model could not be loaded. Everything else still works. " + before; }
  button.disabled = false;
}

/* ---------- what to act on first ---------- */

const STEP = {account: "Ask the bank to hold the account", wallet: "Alert the crypto exchanges", device: "Ask the network to block the device",
  domain: "Ask for the website to be taken down", phone: "Ask the phone company to block the number"};

function actFirst() {
  const items = new Map(), open = new Set(D.public.flatMap(p => Object.keys(STEP).map(k => k + ":" + Engine.sameForm(k, p)))), gangs = liveGangs();
  for (const c of D.cases) for (const [kind, values] of Object.entries(c.identifiers)) for (const v of values) {
    const key = kind + ":" + Engine.sameForm(kind, v);
    if (!items.has(key)) items.set(key, {key, kind, value: v, cases: new Set()});
    items.get(key).cases.add(c.id);
  }
  const all = [...items.values()].map(x => {
    const cases = [...x.cases], reach = new Set(cases.flatMap(id => gangs.find(g => g.includes(id)) || [id]));
    return {...x, cases, reach: reach.size, last: cases.map(id => byId[id].reported).sort().pop()};
  });
  return {act: all.filter(x => !open.has(x.key) && x.reach > 1).sort((a, b) => b.cases.length - a.cases.length || b.reach - a.reach || b.last.localeCompare(a.last) || a.key.localeCompare(b.key)),
    leave: all.filter(x => open.has(x.key))};
}

function renderActions() {
  const {act, leave} = actFirst(), name = k => Engine.NAMES[k][0].toUpperCase() + Engine.NAMES[k].slice(1);
  $("#act").innerHTML = `<thead><tr><th class="n">Order</th><th>Detail</th><th class="n">Reports naming it</th><th class="n">Reports in the same gang</th><th>Last seen</th><th>Suggested step</th><th>Status</th></tr></thead><tbody>` +
    act.map((x, i) => { const done = decisions["act:" + x.key]; return `<tr><td class="n">${i + 1}</td><td>${name(x.kind)}<br><bdi><strong>${esc(x.value)}</strong></bdi></td><td class="n">${x.cases.length}</td><td class="n">${x.reach}</td><td class="date">${esc(x.last)}</td><td>${STEP[x.kind]}</td>
      <td><button data-done="act:${esc(x.key)}" aria-pressed="${!!done}" aria-label="Mark ${esc(x.value)} as sent">${done ? "Sent" : "Mark as sent"}</button></td></tr>`; }).join("") +
    leave.map(x => `<tr class="leave"><td class="n">-</td><td>${name(x.kind)}<br><bdi><strong>${esc(x.value)}</strong></bdi></td><td class="n">${x.cases.length}</td><td class="n">-</td><td class="date">${esc(x.last)}</td><td colspan="2"><strong>Do not block.</strong> This is a public number that scammers fake, and blocking it would hurt its real owner.</td></tr>`).join("") + `</tbody>`;
  renderWarnings();
}

/* ---------- draft public warnings ---------- */

const CLAIMS = [                                             // what the caller says they are, in English and Arabic
  [/^victim/i, "a relative or someone you know", "قريب لك أو شخص تعرفه"],
  [/bank/i, "a bank employee", "موظف في بنك"],               // before the police, for "bank security officer"
  [/police|officer/i, "a police officer", "ضابط شرطة"],
  [/shipping|courier|customs/i, "a delivery or customs employee", "موظف شحن أو جمارك"],
  [/recruit/i, "a recruiter", "مسؤول توظيف"],
  [/recovery/i, "an agent who can recover lost money", "وكيل يستطيع استرداد الأموال المفقودة"],
  [/wealth|invest|broker/i, "an investment adviser", "مستشار استثمار"],
  [/school|tutor/i, "a school employee", "موظف في مدرسة"],
  [/property/i, "a property agent", "وكيل عقارات"],
  [/insurance/i, "an insurance employee", "موظف تأمين"],
  [/support/i, "a technical support employee", "موظف دعم فني"],
];
const ASKS = {account: ["send money to a bank account", "تحويل المال إلى حساب بنكي"], wallet: ["send money to a crypto wallet", "إرسال المال إلى محفظة رقمية"],
  domain: ["pay or register on a website", "الدفع أو التسجيل في موقع إلكتروني"], phone: ["pay or share your details over the phone", "الدفع أو إعطاء بياناتك عبر الهاتف"]};
const edited = new Map();
let warned = 0;

function most(list) {
  const n = new Map(); list.forEach(x => n.set(x, (n.get(x) || 0) + 1));
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function draftWarning(g) {
  const cases = g.cases.map(id => byId[id]), n = cases.length;
  const claim = most(cases.map(c => c.public_figure ? "famous" : String(CLAIMS.findIndex(([re]) => re.test(c.claimed_identity)))));
  const [, en, ar] = claim === "famous" ? [0, "a famous person", "شخصية مشهورة"] : CLAIMS[claim] || [0, "someone you can trust", "جهة موثوقة"];
  const used = new Set(cases.flatMap(c => Object.keys(c.identifiers))), ask = ASKS[Object.keys(ASKS).find(k => used.has(k))];
  const quotes = D.links.filter(l => g.cases.includes(l.a) && g.cases.includes(l.b)).flatMap(l => l.evidence.filter(e => e.layer === "script" && e.weight >= .3))
    .flatMap(e => [...e.reason.matchAll(/"([^"]+)"/g)].map(m => m[1])).sort((a, b) => b.length - a.length);
  const arabic = quotes.find(q => /[\u0600-\u06ff]/.test(q)), english = quotes.find(q => !/[\u0600-\u06ff]/.test(q));
  const say = (label, first, second) => first || second ? `${label} "${first || second}"\n\n` : "";
  const reports = n === 2 ? "وصلنا بلاغان" : n > 10 ? `وصلنا ${n} بلاغا` : `وصلتنا ${n} بلاغات`;
  return {
    en: `Beware of callers who say they are ${en}.\n\nWe have received ${n} reports of calls that may be connected. The voice can be made with AI, so it may sound exactly like a person you trust.\n\n` +
      say(english ? "The caller may say:" : "The caller may say, in Arabic:", english, arabic) + `They ask you to ${ask[0]}.\n\nWhat to do:\n1. Hang up. Call the person or office back on a number you already know.\n2. Do not send money, codes or card details.\n3. Report it on the Dubai Police e-Crime platform. For advice, call 901.`,
    ar: `احذر من متصل يقول إنه ${ar}.\n\n${reports} عن مكالمات قد تكون مرتبطة ببعضها. قد يكون الصوت مصنوعا بالذكاء الاصطناعي، وقد يشبه تماما صوت شخص تثق به.\n\n` +
      say(arabic ? "قد يقول المتصل:" : "قد يقول المتصل بالإنجليزية:", arabic, english) + `يطلب منك المتصل ${ask[1]}.\n\nماذا تفعل:\n1. أنه المكالمة، ثم اتصل بالشخص أو الجهة على رقم تعرفه من قبل.\n2. لا ترسل المال أو الرموز أو بيانات البطاقة.\n3. أبلغ عبر منصة الجرائم الإلكترونية لشرطة دبي، وللاستفسار اتصل على الرقم 901.`};
}

function renderWarnings() {
  const gs = liveGroups(), box = $("#warning");
  if (!gs.length) { box.innerHTML = "<p>There are no groups left to warn about.</p>"; return; }
  warned = Math.min(warned, gs.length - 1);
  const g = gs[warned], key = "warn:" + g.cases.join(","), text = edited.get(setName + key) || draftWarning(g), ok = decisions[key];
  box.innerHTML = `<fieldset><legend>Warning about</legend><div class="seg">${gs.map((x, i) => `<label><input type="radio" name="w" value="${i}" ${i === warned ? "checked" : ""}><span>${x.name}</span></label>`).join("")}</div></fieldset>
    <div class="drafts"><div><label for="wen">English</label><textarea id="wen" rows="15" data-key="${esc(key)}">${esc(text.en)}</textarea></div>
    <div><label for="war">Arabic</label><textarea id="war" rows="15" dir="rtl" lang="ar" data-key="${esc(key)}">${esc(text.ar)}</textarea></div></div>
    <div class="row"><button class="main" id="copy">Copy both</button><button data-done="${esc(key)}" aria-pressed="${!!ok}">${ok ? "Approved" : "Approve draft"}</button></div>
    <p class="small quiet" id="copied" aria-live="polite">${ok ? "Approved. This demo does not send or publish anything." : "The quoted words come from speech recognition, so check them before approving. Account numbers are left out so the gang is not tipped off."}</p>`;
}

/* ---------- start ---------- */

function startTools() {
  $("#examples").innerHTML = Object.keys(EXAMPLES).map(k => `<button type="button" data-example="${esc(k)}">${esc(k)}</button>`).join("");
  $("#tryform").addEventListener("submit", e => { e.preventDefault(); checkMessage(); });
  $("#language button").addEventListener("click", loadLanguage);
  document.addEventListener("click", async e => {
    const t = e.target.closest("[data-example],[data-open],[data-done],#copy"); if (!t) return;
    if (t.dataset.example) { $("#message").value = EXAMPLES[t.dataset.example]; checkMessage(); }
    else if (t.dataset.open) { const [set, id] = t.dataset.open.split("/"); show(set); pick(id); $("#detail").scrollIntoView({block: "center"}); }
    else if (t.dataset.done) { const k = t.dataset.done; if (decisions[k]) delete decisions[k]; else decisions[k] = "done"; save(); renderActions(); (document.querySelector(`[data-done="${CSS.escape(k)}"]`) || document.body).focus(); }
    else {
      try { await navigator.clipboard.writeText($("#wen").value + "\n\n" + $("#war").value); $("#copied").textContent = "Copied."; }
      catch (err) { $("#copied").textContent = "Your browser blocked copying. Select the text and copy it yourself."; }
    }
  });
  $("#warning").addEventListener("change", e => { if (e.target.name === "w") { warned = +e.target.value; renderWarnings(); } });
  $("#warning").addEventListener("input", e => {
    if (!e.target.dataset.key) return;
    edited.set(setName + e.target.dataset.key, {en: $("#wen").value, ar: $("#war").value});
    if (decisions[e.target.dataset.key]) {                       // a changed text needs a new approval
      delete decisions[e.target.dataset.key]; save();
      const b = $("#warning [data-done]"); b.textContent = "Approve draft"; b.setAttribute("aria-pressed", "false"); $("#copied").textContent = "Changed after approval, so it needs approving again.";
    }
  });
}
