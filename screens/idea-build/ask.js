// Idea Build, part 2: the Questions step (03, 06). One araniko.ask makes 3–4 questions tailored to the
// idea; when it fails, takes over 20 s or answers badly, the four standard questions show instead.
// Draft fields (idea.js): questions [{slot, q, why, answer, skipped}], questionsFor (the text they were
// made for), source "model" | "standard". A skipped question keeps any answer text but means "Nayo decides".
// The model's answer crosses a boundary: it is checked field by field and only ever rendered as text.
(function () {
  "use strict";
  var IB = window.IdeaBuild;
  var A = window.araniko;
  if (!IB || !A) return;

  var SLOTS = ["who", "done", "edge", "dont_touch"];
  var STANDARD = {
    who: "Who is this for?",
    done: "How will you know it works?",
    edge: "What's an unusual case it should handle?",
    dont_touch: "Is there anything this must not change?",
  };
  var ASK_FOR = 20000; // our own cap; the daemon's is 30 s
  var MAX_FIELD = 200;
  var MAX_PROJECT = 8000; // project.md is context, not the point
  var CHANGED_WORDS = 3; // more than this many words added or removed counts as a changed idea
  var COVERED = "Your idea already covers the basics.";
  var STANDARD_LINE = "Couldn't get tailored questions just now, so these are the usual ones.";

  var INSTRUCTIONS = [
    "You help someone turn a rough software idea into a clear brief for a coding agent.",
    "Read the idea (and the project summary, if there is one) and write the few questions that would most improve the brief.",
    "Reply with only a JSON object with exactly these four keys, in this order:",
    '{"who": ..., "done": ..., "edge": ..., "dont_touch": ...}',
    "- who: who uses this or is affected by it.",
    "- done: how they will know it works; picture the moment it works.",
    "- edge: one unusual or tricky case it should handle.",
    "- dont_touch: anything this must not change.",
    'Each value is either {"q": "the question", "why": "one short line on why it is asked"} or null when the idea already answers that clearly.',
    "Give at least 3 questions and never more than 4, so at most one value may be null. Use null for all four only when the idea already answers every one clearly.",
    "Every question: under 20 words, plain and concrete, about this idea specifically (use its own names, numbers and examples), no jargon.",
    "Where it helps, include a worked example, either in the question (\"$100 three ways is $33.33 each, with a cent left over. Who gets it?\") or in the why (\"For example: I split $100 as 50/30/20 and each person sees the right amount.\").",
    "No yes/no questions unless the choice is truly binary. One question per key, never two in one.",
    "Each why is one short sentence. No markdown, no extra keys, no text outside the JSON.",
  ].join("\n");

  function $(s) { return document.querySelector(s); }
  var body = $("#questionsBody");
  var backBtn = $("#qBack");
  var writeBtn = $("#writeBrief");

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function iconEl(key, cls) {
    var s = el("span", cls || "ic");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = IB.icon(key); // our own icons.js, never model text
    return s;
  }

  // ---------- Comparing texts ----------
  function wordList(t) { return String(t || "").toLowerCase().match(/[^\s.,;:!?()"'`]+/g) || []; }
  // Words added plus words removed, counted as a multiset (so moving words around doesn't count).
  function wordsChanged(a, b) {
    var count = {};
    wordList(a).forEach(function (w) { count[w] = (count[w] || 0) + 1; });
    wordList(b).forEach(function (w) { count[w] = (count[w] || 0) - 1; });
    var n = 0;
    Object.keys(count).forEach(function (k) { n += Math.abs(count[k]); });
    return n;
  }
  function norm(q) { return String(q || "").trim().replace(/\s+/g, " ").toLowerCase(); }
  function hasQuestions(s) { return s.questionsFor !== null && s.questionsFor !== undefined && !!s.source; }
  function ideaChanged(s) {
    return hasQuestions(s) && s.text !== s.questionsFor && wordsChanged(s.text, s.questionsFor) > CHANGED_WORDS;
  }

  // ---------- Checking the model's answer ----------
  function cleanField(v) {
    if (typeof v !== "string") return null;
    v = v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
    return v && v.length <= MAX_FIELD ? v : null;
  }
  // → [{slot, q, why}] (0, 3 or 4 of them), or null when the answer can't be used.
  function parse(r) {
    var j = r && r.json;
    if (j === undefined && r && typeof r.text === "string") {
      try { j = JSON.parse(r.text); } catch (e) { return null; }
    }
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    var out = [], asked = 0;
    SLOTS.forEach(function (slot) {
      var v = j[slot];
      if (v === null || v === undefined) return;
      asked++;
      if (!v || typeof v !== "object" || Array.isArray(v)) return;
      var q = cleanField(v.q);
      var why = typeof v.why === "string" ? cleanField(v.why) || (v.why.trim() ? null : "") : null;
      if (q && why !== null) out.push({ slot: slot, q: q, why: why });
    });
    if (asked === 0) return [];
    return out.length >= 3 ? out : null;
  }

  // ---------- Asking ----------
  var askSeq = 0, asking = false, askTimer = 0;

  function readProject() {
    if (!A.files || typeof A.files.read !== "function") return Promise.resolve(null);
    return Promise.resolve()
      .then(function () { return A.files.read("project.md"); })
      .then(function (r) {
        var t = r && typeof r.text === "string" ? r.text.trim() : "";
        return t ? t.slice(0, MAX_PROJECT) : null;
      }, function () { return null; });
  }

  function ask() {
    var s = IB.state;
    if (asking || s.step !== "questions") return;
    var token = ++askSeq;
    var text = s.text;
    asking = true;
    render();
    askTimer = setTimeout(function () {
      fail(token, text, new Error("no answer within " + ASK_FOR / 1000 + " s"));
    }, ASK_FOR);
    readProject().then(function (project) {
      if (token !== askSeq) return null;
      var input = "Idea:\n" + text + (project ? "\n\nProject summary (project.md):\n" + project : "");
      return A.ask({ instructions: INSTRUCTIONS, input: input, json: true }).then(function (r) {
        if (token !== askSeq) return;
        var qs = parse(r);
        if (qs === null) fail(token, text, new Error("the answer wasn't the questions JSON"));
        else finish(token, text, qs, "model");
      });
    }).catch(function (e) { fail(token, text, e); });
  }
  function stopAsking() {
    askSeq++;
    asking = false;
    clearTimeout(askTimer); askTimer = 0;
    stopOrb();
  }
  function fail(token, text, e) {
    if (token !== askSeq || !asking) return; // a late answer after the timeout, or a cancelled ask
    console.warn("[Idea Build] tailored questions failed, using the standard ones:", (e && e.message) || e);
    finish(token, text, SLOTS.map(function (slot) { return { slot: slot, q: STANDARD[slot], why: "" }; }), "standard");
  }
  function finish(token, text, qs, source) {
    if (token !== askSeq || !asking) return;
    stopAsking();
    var s = IB.state;
    var old = s.questions || [];
    s.questions = qs.map(function (n) {
      // Asking again keeps the answer when a slot's question comes back the same.
      var keep = null;
      old.forEach(function (o) { if (o && o.slot === n.slot && norm(o.q) === norm(n.q)) keep = o; });
      return { slot: n.slot, q: n.q, why: n.why, answer: keep ? String(keep.answer || "") : "",
        skipped: keep ? !!keep.skipped : false };
    });
    s.questionsFor = text;
    s.source = source;
    if (!qs.length) {
      IB.go("brief"); // saves
      IB.setStatus(COVERED, { icon: "info", ms: 4000 });
      return;
    }
    IB.save();
    render();
  }

  // ---------- Thinking Orb (orb-engine.js) ----------
  var orbRaf = 0;
  function stopOrb() { cancelAnimationFrame(orbRaf); orbRaf = 0; }
  function orbEl() {
    var E = window.ThinkingOrbsEngine;
    var size = 20;
    var canvas = el("canvas", "orb");
    var ctx = E && canvas.getContext ? canvas.getContext("2d") : null;
    if (!ctx) {
      var f = iconEl("loading", "ic spin");
      return f;
    }
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.setAttribute("aria-hidden", "true");
    var p = E.resolvePreset("searching", size);
    var frameFn = E.MODE_FRAMES[p.mode];
    function draw(t) {
      var dark = document.documentElement.getAttribute("data-theme") !== "light";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      E.paintFrame(ctx, frameFn(size, t, p.opts), dark);
    }
    stopOrb();
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { draw(0.6); return canvas; }
    (function loop() {
      draw(performance.now() / 1000 * p.speed);
      orbRaf = requestAnimationFrame(loop);
    })();
    return canvas;
  }

  // ---------- Rendering ----------
  function fit(ta) {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + 2 + "px";
  }
  function ideaBox(s, dim) {
    var box = el("div", "ideabox" + (dim ? " dim" : ""));
    box.appendChild(el("p", "", s.text));
    if (!dim) {
      var pen = el("button", "ib");
      pen.type = "button";
      pen.title = "Change your idea";
      pen.setAttribute("aria-label", "Change your idea");
      pen.innerHTML = IB.icon("edit");
      pen.addEventListener("click", function () { IB.go("describe"); });
      box.appendChild(pen);
    }
    return box;
  }
  function note(text, boxed, action) {
    var n = el("div", "notice" + (boxed ? " boxed" : ""));
    n.appendChild(iconEl("info"));
    n.appendChild(el("span", "grow", text));
    if (action) {
      var b = el("button", "link", action.label);
      b.type = "button";
      b.addEventListener("click", action.fn);
      n.appendChild(b);
    }
    return n;
  }
  function questionEl(item, i) {
    var wrap = el("div", "q");
    var id = "qa-" + i;
    var label = el("label", "ql", i + 1 + ". " + item.q);
    label.htmlFor = id;
    wrap.appendChild(label);
    if (item.why) wrap.appendChild(el("div", "qh", item.why));
    var link = el("button", "link qlink");
    link.type = "button";
    if (item.skipped) {
      var off = el("div", "in off", "Nayo decides");
      off.id = id;
      wrap.appendChild(off);
      link.textContent = "Answer it after all";
      link.addEventListener("click", function () { setSkipped(i, false); });
    } else {
      var ta = el("textarea", "in");
      ta.id = id;
      ta.rows = 1;
      ta.placeholder = "Your answer";
      ta.spellcheck = true;
      ta.value = item.answer || "";
      ta.addEventListener("input", function () {
        var cur = IB.state.questions[i];
        if (!cur) return;
        cur.answer = ta.value;
        fit(ta);
        IB.saveSoon();
      });
      wrap.appendChild(ta);
      link.textContent = "Let Nayo decide";
      link.addEventListener("click", function () { setSkipped(i, true); });
    }
    wrap.appendChild(link);
    return wrap;
  }
  function setSkipped(i, skipped) {
    var cur = IB.state.questions[i];
    if (!cur) return;
    cur.skipped = skipped;
    IB.save();
    render();
    var f = document.getElementById("qa-" + i);
    if (!skipped && f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    else { var l = body.querySelectorAll(".qlink")[i]; if (l) l.focus(); }
  }

  function render() {
    var s = IB.state;
    body.textContent = "";
    if (asking) {
      body.appendChild(ideaBox(s, true));
      var hint = el("div", "hint asking");
      hint.appendChild(orbEl());
      hint.appendChild(el("span", "", "Reading your idea…"));
      body.appendChild(hint);
      body.appendChild(el("div", "in off ghostline a"));
      body.appendChild(el("div", "in off ghostline b"));
      backBtn.disabled = true;
      writeBtn.disabled = true;
      return;
    }
    stopOrb();
    backBtn.disabled = false;
    writeBtn.disabled = false;
    body.appendChild(ideaBox(s, false));
    if (ideaChanged(s)) {
      body.appendChild(note("You changed your idea after the questions.", true,
        { label: "Ask again", fn: function () { ask(); } }));
    } else if (s.source === "standard") {
      body.appendChild(note(STANDARD_LINE, false));
    }
    var qs = s.questions || [];
    if (!qs.length && hasQuestions(s)) body.appendChild(note(COVERED, false));
    qs.forEach(function (item, i) { if (item && typeof item.q === "string") body.appendChild(questionEl(item, i)); });
    body.querySelectorAll("textarea.in").forEach(fit);
  }

  // Show the step: ask unless questions are already there (for this text or, once changed, until Ask again).
  function show() {
    var s = IB.state;
    if (s.step !== "questions") { stopOrb(); return; }
    if (!hasQuestions(s) && !asking) { ask(); return; }
    render();
  }

  writeBtn.addEventListener("click", function () { if (!writeBtn.disabled) IB.go("brief"); });
  IB.on("step", function () { show(); });
  // Start over, Undo or a restore replaces the draft: an ask in flight belongs to the old one.
  IB.on("change", function () { if (asking) stopAsking(); });
  // Reopened mid-ask: on the Questions step with no questions yet, ask again (show() does it).
  IB.on("restore", function (s) { if (s.step === "questions") show(); });
  window.addEventListener("resize", function () { body.querySelectorAll("textarea.in").forEach(fit); });
  if (IB.state.step === "questions") show();
})();
