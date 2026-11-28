// Idea Build, part 3: the Brief step (04), Send, Sent (05) and the send states (06).
// One araniko.ask writes the brief from the idea and the answers; when it fails, takes over 20 s or
// answers badly, the brief is put together from the answers instead. The user checks it, can edit it
// in place, then sends it to Nayo as Markdown with araniko.sendBrief.
// Draft fields (idea.js): brief {title, goal, steps[], done_when[], dont_touch[], left_to_nayo[],
// source "model" | "answers", for: the inputs it was written from}, briefEdited.
// The model's answer crosses a boundary: it is checked field by field and only ever rendered as text.
(function () {
  "use strict";
  var IB = window.IdeaBuild;
  var A = window.araniko;
  if (!IB || !A) return;

  var ASK_FOR = 20000; // our own cap, as for the questions
  var MAX_PROJECT = 8000;
  var TITLE_MAX = 60;
  var MAX = { title: 120, goal: 1500, item: 400 };
  var COUNT = { steps: [3, 7], done_when: [2, 5], dont_touch: [0, 5], left_to_nayo: [0, 6] };
  var SEND_MAX = 20000; // the bridge takes briefs up to 20,000 characters
  var WORDS_CUT = 4000;
  var DECIDES = "Nayo decides";
  var FALLBACK_LINE = "Put together from your answers. Check it reads right.";
  var LISTS = ["steps", "done_when", "dont_touch", "left_to_nayo"];

  var INSTRUCTIONS = [
    "You turn someone's rough software idea, and their answers to a few questions, into a clear brief for a coding agent called Nayo.",
    "Use only what the person said (and the project summary, if there is one, for names and context). Never invent features, numbers or requirements they didn't ask for.",
    "Reply with only a JSON object with exactly these keys:",
    '{"title": "...", "goal": "...", "steps": ["..."], "done_when": ["..."], "dont_touch": ["..."], "left_to_nayo": ["..."]}',
    "- title: at most 60 characters, plain words, no jargon, no trailing full stop.",
    "- goal: two or three plain sentences: what changes and who it is for.",
    "- steps: 3 to 7 short steps in order. Step 1 is always \"Look at how <the area this touches> works today and fit in with it.\"",
    "- done_when: 2 to 5 checks someone could try by hand. Use real numbers and examples from the answers where they give them (for example: \"A $90 bill split 50/30/20 shows $45.00, $27.00 and $18.00.\").",
    "- dont_touch: what this must not change, from the answers. An empty list if they named nothing.",
    "- left_to_nayo: one short line for each question marked \"Nayo decides\", saying what Nayo should decide. An empty list if none.",
    "Every item is one sentence, plain words. No markdown, no extra keys, no text outside the JSON.",
  ].join("\n");

  function $(s) { return document.querySelector(s); }
  var section = document.querySelector('[data-view="brief"]');
  var body = $("#briefBody");
  var backBtn = $("#bBack");
  var sendBtn = $("#sendBtn");
  var sendNote = $("#sendNote");
  var sentView = $("#sentView");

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
  function projectName() {
    var c = IB.context || {};
    return (c.project && c.project.name) || "this project";
  }
  function oneLine(t) { return String(t || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); }
  function cutWords(t, n) {
    t = oneLine(t);
    if (t.length <= n) return t;
    var c = t.slice(0, n), sp = c.lastIndexOf(" ");
    return (sp > n * 0.6 ? c.slice(0, sp) : c).replace(/[\s,;:.-]+$/, "");
  }

  // ---------- What the brief is written from ----------
  function answered(s) {
    return (s.questions || []).filter(function (q) { return q && typeof q.q === "string"; }).map(function (q) {
      var a = q.skipped ? "" : oneLine(q.answer);
      return { slot: q.slot, q: q.q, answer: a, decides: !!q.skipped };
    });
  }
  function inputsKey(s) {
    return JSON.stringify([s.text, answered(s).map(function (q) { return [q.q, q.decides ? null : q.answer]; })]);
  }

  // ---------- Checking the model's answer ----------
  function cleanField(v, max) {
    if (typeof v !== "string") return null;
    v = oneLine(v);
    return v && v.length <= max ? v : null;
  }
  function cleanList(v, key) {
    if (v === undefined || v === null) v = [];
    if (!Array.isArray(v)) return null;
    var out = [];
    v.forEach(function (x) { var c = cleanField(x, MAX.item); if (c) out.push(c); });
    if (out.length < COUNT[key][0]) return null;
    return out.slice(0, COUNT[key][1]);
  }
  // → the brief fields, or null when the answer can't be used.
  function parse(r) {
    var j = r && r.json;
    if (j === undefined && r && typeof r.text === "string") {
      try { j = JSON.parse(r.text); } catch (e) { return null; }
    }
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    var title = cleanField(j.title, MAX.title);
    var goal = cleanField(j.goal, MAX.goal);
    if (!title || !goal) return null;
    var b = { title: cutWords(title, TITLE_MAX).replace(/\.$/, ""), goal: goal };
    for (var i = 0; i < LISTS.length; i++) {
      var l = cleanList(j[LISTS[i]], LISTS[i]);
      if (!l) return null;
      b[LISTS[i]] = l;
    }
    return b;
  }

  // ---------- Put together without a model ----------
  function fromAnswers(s) {
    var qs = answered(s);
    function ans(slot) {
      var a = "";
      qs.forEach(function (q) { if (q.slot === slot && !q.decides && q.answer) a = q.answer; });
      return a ? [cutWords(a, MAX.item)] : [];
    }
    var m = /^[^\n]*?[.!?](?=\s|$)|^[^\n]*/.exec(String(s.text || "").trim());
    var first = m ? m[0] : "";
    return {
      title: cutWords(first, TITLE_MAX) || "Idea",
      goal: String(s.text || "").trim(),
      steps: ["Look at the project first", "Build what's described", "Check it against Done when"],
      done_when: ans("done"),
      dont_touch: ans("dont_touch"),
      left_to_nayo: qs.filter(function (q) { return q.decides; }).map(function (q) { return q.q; }),
    };
  }

  // ---------- Writing ----------
  var writeSeq = 0, writing = false, writeTimer = 0;

  function readProject() {
    if (!A.files || typeof A.files.read !== "function") return Promise.resolve(null);
    return Promise.resolve()
      .then(function () { return A.files.read("project.md"); })
      .then(function (r) {
        var t = r && typeof r.text === "string" ? r.text.trim() : "";
        return t ? t.slice(0, MAX_PROJECT) : null;
      }, function () { return null; });
  }
  function inputFor(s, project) {
    var qs = answered(s);
    var parts = ["Idea:\n" + s.text];
    if (qs.length) {
      parts.push("Questions and answers:\n" + qs.map(function (q, i) {
        return (i + 1) + ". " + q.q + "\nAnswer: " + (q.decides ? DECIDES : q.answer || "(no answer)");
      }).join("\n"));
    }
    if (project) parts.push("Project summary (project.md):\n" + project);
    return parts.join("\n\n");
  }

  function write() {
    var s = IB.state;
    if (writing || s.step !== "brief") return;
    var token = ++writeSeq;
    var key = inputsKey(s);
    writing = true;
    render();
    writeTimer = setTimeout(function () {
      fail(token, key, new Error("no answer within " + ASK_FOR / 1000 + " s"));
    }, ASK_FOR);
    readProject().then(function (project) {
      if (token !== writeSeq) return null;
      return A.ask({ instructions: INSTRUCTIONS, input: inputFor(IB.state, project), json: true }).then(function (r) {
        if (token !== writeSeq) return;
        var b = parse(r);
        if (!b) fail(token, key, new Error("the answer wasn't the brief JSON"));
        else finish(token, key, b, "model");
      });
    }).catch(function (e) { fail(token, key, e); });
  }
  function stopWriting() {
    writeSeq++;
    writing = false;
    clearTimeout(writeTimer); writeTimer = 0;
    stopOrb();
  }
  function fail(token, key, e) {
    if (token !== writeSeq || !writing) return; // late, or cancelled
    console.warn("[Idea Build] brief not written by the model, putting it together from the answers:", (e && e.message) || e);
    finish(token, key, fromAnswers(IB.state), "answers");
  }
  function finish(token, key, b, source) {
    if (token !== writeSeq || !writing) return;
    stopWriting();
    var s = IB.state;
    if (inputsKey(s) !== key) { show(); return; } // changed meanwhile: write again
    if (source === "model" && !answered(s).some(function (q) { return q.decides; })) b.left_to_nayo = [];
    if (source === "model" && !b.left_to_nayo.length) {
      b.left_to_nayo = answered(s).filter(function (q) { return q.decides; }).map(function (q) { return q.q; });
    }
    b.source = source;
    b["for"] = key;
    s.brief = b;
    s.briefEdited = false;
    IB.save();
    render();
  }

  // ---------- Thinking Orb (orb-engine.js), as in ask.js ----------
  var orbRaf = 0;
  function stopOrb() { cancelAnimationFrame(orbRaf); orbRaf = 0; }
  function orbEl() {
    var E = window.ThinkingOrbsEngine;
    var size = 20;
    var canvas = el("canvas", "orb");
    var ctx = E && canvas.getContext ? canvas.getContext("2d") : null;
    if (!ctx) return iconEl("loading", "ic spin");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.setAttribute("aria-hidden", "true");
    var p = E.resolvePreset("composing", size);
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

  // ---------- The brief as Markdown ----------
  function hasLeft(b) { return !!(b.left_to_nayo && b.left_to_nayo.length); }
  function markdown(b, words) {
    function md(cut) {
      var out = ["# " + oneLine(b.title),
        "Written by the user in Idea Build: their idea, their answers to a few questions, then tidied " +
        "into this brief. They checked it before sending. Their own words are at the end.",
        "", "## Goal", b.goal.trim(),
        "", "## Steps"].concat(b.steps.map(function (x, i) { return (i + 1) + ". " + oneLine(x); }));
      out.push("", "## Done when");
      out = out.concat(b.done_when.length ? b.done_when.map(function (x) { return "- [ ] " + oneLine(x); })
        : ["- [ ] It does what the goal describes."]);
      out.push("", "## Don't touch");
      out = out.concat(b.dont_touch.length ? b.dont_touch.map(function (x) { return "- " + oneLine(x); }) : ["Nothing named."]);
      if (hasLeft(b)) {
        out.push("", "## Left to you");
        out = out.concat(b.left_to_nayo.map(function (x) { return "- " + oneLine(x); }));
      }
      var w = String(words || "").trim();
      var full = w.length;
      if (cut) w = w.slice(0, WORDS_CUT);
      out.push("", "## In the user's words");
      out = out.concat(w.split("\n").map(function (l) { return "> " + l; }));
      if (cut) out.push("", "(Cut to the first 4,000 of " + full.toLocaleString("en") + " characters.)");
      return out.join("\n");
    }
    var m = md(false);
    var bytes = new TextEncoder().encode(m).length;
    return bytes > SEND_MAX ? md(true) : m;
  }

  // ---------- Rendering ----------
  var editing = false, sending = false, blocked = false, result = null; // result: {kind, text}
  var sent = null; // {title, brief: fields, words} in memory only, for Show what was sent

  function fit(ta) {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + 2 + "px";
  }
  function sec(head, content) {
    var d = el("div", "sec");
    d.appendChild(el("div", "sh", head));
    d.appendChild(content);
    return d;
  }
  function list(items, ordered, check) {
    var l = el(ordered ? "ol" : "ul", check ? "chk" : "");
    items.forEach(function (x) {
      var li = el("li");
      if (check) li.appendChild(iconEl("done"));
      li.appendChild(el("span", "", x));
      l.appendChild(li);
    });
    return l;
  }
  function field(value, cls, onInput, max) {
    var ta = el("textarea", "in " + (cls || ""));
    ta.value = value;
    ta.rows = 1;
    ta.spellcheck = true;
    if (max) ta.maxLength = max;
    ta.addEventListener("input", function () { fit(ta); onInput(ta.value); });
    return ta;
  }
  function linesOf(v) { return String(v).split("\n").map(oneLine).filter(Boolean); }

  // The card: read-only (04, Show what was sent) or plain fields in the same layout (Edit).
  function card(b, words, o) {
    o = o || {};
    var doc = el("div", "box doc");
    var top = el("div", "row top");
    if (o.edit) {
      var t = field(b.title, "h2in", function (v) { b.title = oneLine(v); changed(); }, TITLE_MAX);
      t.setAttribute("aria-label", "Title");
      top.appendChild(t);
    } else {
      top.appendChild(el("h2", "grow", b.title));
    }
    if (o.editable) {
      var eb = el("button", "btn ghost small");
      eb.type = "button";
      eb.id = "editBtn";
      eb.innerHTML = IB.icon(o.edit ? "tick" : "edit");
      eb.appendChild(document.createTextNode(o.edit ? " Done" : " Edit"));
      eb.disabled = sending;
      eb.addEventListener("click", function () { if (editing) finishEdit(); else startEdit(); });
      top.appendChild(eb);
    }
    doc.appendChild(top);

    function textSec(head, key, label) {
      if (!o.edit) return sec(head, el("p", "", b[key]));
      var ta = field(b[key], "", function (v) { b[key] = v.trim(); changed(); }, MAX.goal);
      ta.setAttribute("aria-label", label);
      return sec(head, ta);
    }
    function listSec(head, key, ordered, check, empty) {
      if (!o.edit) {
        if (!b[key].length) return sec(head, el("p", "", empty));
        if (b[key].length === 1 && !ordered && !check) return sec(head, el("p", "", b[key][0])); // as in 04
        return sec(head, list(b[key], ordered, check));
      }
      var ta = field(b[key].join("\n"), "", function (v) {
        b[key] = linesOf(v).map(function (x) { return x.slice(0, MAX.item); }).slice(0, 12);
        changed();
      });
      ta.setAttribute("aria-label", head + ", one per line");
      var d = sec(head, ta);
      d.appendChild(el("div", "fieldhint", "One per line."));
      return d;
    }
    doc.appendChild(textSec("Goal", "goal", "Goal"));
    doc.appendChild(listSec("Steps", "steps", true, false, ""));
    doc.appendChild(listSec("Done when", "done_when", false, true, "It does what the goal describes."));
    doc.appendChild(listSec("Don't touch", "dont_touch", false, false, "Nothing named."));
    if (o.showLeft) doc.appendChild(listSec("Left to Nayo", "left_to_nayo", false, false, "Nothing left over."));
    doc.appendChild(el("div", "hr"));
    doc.appendChild(sec("In your words", el("div", "quote", String(words || "").trim())));
    return doc;
  }

  function skeleton() {
    var box = el("div", "box skel");
    ["a", "b", "c", "d"].forEach(function (k) { box.appendChild(el("div", "bar " + k)); });
    return box;
  }

  function render() {
    var s = IB.state;
    stopOrb();
    body.textContent = "";
    var b = s.brief;
    if (writing || !b) {
      var h = el("div", "hint asking");
      h.appendChild(orbEl());
      h.appendChild(el("span", "", "Writing the brief…"));
      body.appendChild(h);
      body.appendChild(skeleton());
    } else {
      if (b.source === "answers") {
        var n = el("div", "notice");
        n.appendChild(iconEl("info"));
        n.appendChild(el("span", "grow", FALLBACK_LINE));
        body.appendChild(n);
      }
      var showLeft = answered(s).some(function (q) { return q.decides; });
      body.appendChild(card(b, s.text, { editable: true, edit: editing, showLeft: showLeft }));
      if (editing) body.querySelectorAll("textarea.in").forEach(fit);
    }
    renderRow();
  }
  function renderRow() {
    var ready = !!IB.state.brief && !writing;
    backBtn.disabled = sending;
    sendBtn.textContent = sending ? "Sending…" : "Send to Nayo";
    sendBtn.disabled = !ready || sending || blocked;
    sendNote.textContent = "";
    sendNote.className = "hint";
    if (result) {
      if (result.kind === "error") {
        sendNote.appendChild(iconEl("alert"));
        sendNote.appendChild(el("span", "", result.text));
        var again = el("button", "link", "Try again");
        again.type = "button";
        again.id = "tryAgain";
        again.addEventListener("click", function () { send(); });
        sendNote.appendChild(again);
      } else {
        sendNote.textContent = result.text;
      }
    } else if (!sending) {
      sendNote.textContent = "Goes to " + projectName() + "'s Nayo";
    }
  }

  // ---------- Editing ----------
  var editSaveTimer = 0;
  function changed() {
    var s = IB.state;
    if (!s.brief) return;
    s.briefEdited = true;
    if (result && result.kind !== "limit") { result = null; renderRow(); }
  }
  function startEdit() {
    if (sending || !IB.state.brief) return;
    editing = true;
    render();
    var f = body.querySelector("textarea.in");
    if (f) f.focus();
  }
  function finishEdit() {
    if (!editing) return;
    editing = false;
    var b = IB.state.brief;
    if (b) {
      b.title = cutWords(b.title, TITLE_MAX) || "Idea";
      if (!b.goal) b.goal = oneLine(IB.state.text).slice(0, MAX.goal);
      if (!b.steps.length) b.steps = ["Build what's described"];
    }
    IB.save({ user: true });
    render();
  }
  // Leaving a field counts as finishing that edit: save it.
  body.addEventListener("focusout", function () {
    if (!editing) return;
    clearTimeout(editSaveTimer);
    editSaveTimer = setTimeout(function () { if (IB.state.briefEdited) IB.save(); }, 0);
  });

  // ---------- Sending ----------
  function hourly(msg) {
    var m = /(\d+)\s*min/i.exec(msg);
    var when = m ? "in " + m[1] + " min" : "later";
    return "10 sent to " + projectName() + " this hour. Try again " + when + ".";
  }
  function send() {
    var s = IB.state;
    if (sending || blocked || writing || !s.brief) return;
    if (editing) finishEdit();
    if (typeof A.sendBrief !== "function") {
      result = { kind: "error", text: "Couldn't send it. Your brief is kept." };
      renderRow();
      return;
    }
    var b = JSON.parse(JSON.stringify(s.brief));
    var words = s.text;
    var md = markdown(b, words);
    sending = true;
    result = null;
    render();
    Promise.resolve().then(function () {
      return A.sendBrief({ title: b.title, brief: md });
    }).then(function (r) {
      sending = false;
      sent = { title: b.title, brief: b, words: words, waiting: !!(r && r.waiting) };
      IB.discard(); // both sent and saved-for-later count as sent
      showSent();
    }, function (e) {
      sending = false;
      var msg = (e && e.message) || String(e);
      console.warn("[Idea Build] send failed:", msg);
      if (/this hour/i.test(msg)) {
        blocked = true;
        result = { kind: "limit", text: hourly(msg) };
      } else {
        result = { kind: "error", text: "Couldn't send it. Your brief is kept." };
      }
      render();
    });
  }
  sendBtn.addEventListener("click", send);

  // ---------- Sent (05) ----------
  function showSent() {
    if (!sent) return;
    document.querySelectorAll("[data-view]").forEach(function (v) { v.hidden = true; });
    document.querySelectorAll("#steps [data-step]").forEach(function (sp) {
      sp.className = "done";
      sp.removeAttribute("aria-current");
    });
    sentView.textContent = "";
    var box = el("div", "box sentbox");
    box.appendChild(iconEl(sent.waiting ? "clock" : "done", sent.waiting ? "ic" : "ic ok"));
    var txt = el("div");
    var p = projectName();
    if (sent.waiting) {
      txt.appendChild(el("div", "big", "Saved for " + p + "."));
      txt.appendChild(el("p", "sub", "Nayo gets it when it starts. It's waiting in the Inbox."));
    } else {
      txt.appendChild(el("div", "big", "Sent to " + p + "'s Nayo"));
      txt.appendChild(el("p", "sub", "It's in the Inbox as “Idea Build: " + sent.title + "”. Nayo plans it from here."));
    }
    box.appendChild(txt);
    var row = el("div", "row");
    var nb = el("button", "btn ghost", "New idea");
    nb.type = "button";
    nb.id = "newIdea";
    nb.addEventListener("click", function () {
      sent = null;
      sentView.hidden = true;
      sentView.textContent = "";
      IB.go("describe");
      var idea = $("#idea");
      if (idea) idea.focus();
    });
    var show = el("button", "link", "Show what was sent");
    show.type = "button";
    show.id = "showSent";
    row.appendChild(nb);
    row.appendChild(show);
    box.appendChild(row);
    sentView.appendChild(box);
    var wrap = el("div");
    wrap.hidden = true;
    wrap.appendChild(card(sent.brief, sent.words, { showLeft: hasLeft(sent.brief) }));
    sentView.appendChild(wrap);
    show.addEventListener("click", function () {
      wrap.hidden = !wrap.hidden;
      show.textContent = wrap.hidden ? "Show what was sent" : "Hide what was sent";
    });
    sentView.hidden = false;
    window.scrollTo(0, 0);
  }

  // ---------- Showing the step ----------
  function show() {
    var s = IB.state;
    if (s.step !== "brief") {
      if (writing) stopWriting();
      if (editing) finishEdit();
      stopOrb();
      return;
    }
    if (sent) { sent = null; sentView.hidden = true; }
    blocked = false;
    result = null;
    if (!writing && (!s.brief || s.brief["for"] !== inputsKey(s))) {
      // Kept as long as the idea and answers are the same; an edited brief is kept too until they change.
      if (s.brief && s.briefEdited && !s.brief["for"]) { render(); return; }
      s.brief = null;
      s.briefEdited = false;
      write();
      return;
    }
    render();
  }
  IB.on("step", function () { show(); });
  IB.on("change", function () {
    if (writing) stopWriting();
    editing = false;
    if (IB.state.step === "brief") show();
  });
  IB.on("restore", function (s) { if (s.step === "brief") show(); });
  window.addEventListener("resize", function () { body.querySelectorAll("textarea.in").forEach(fit); });
  if (IB.state.step === "brief") show();
})();
