// Idea Build, part 1: the screen shell, the step header, the Describe step and the draft engine.
//
// Internal API for ask.js and brief.js (window.IdeaBuild), ready before they load:
//   IdeaBuild.state          the draft: {v: 1, step, text, questions: [{slot, q, why, answer, skipped}],
//                            questionsFor, source: "model"|"standard"|null, brief, briefEdited, updatedAt}.
//                            Change fields in place, then call save(). Replaced (not mutated) by
//                            Start over / Undo and the restore, so always read IdeaBuild.state afresh.
//   IdeaBuild.save(o)        write the draft now (o.user: show "Saved" when it lands). An empty draft is deleted.
//   IdeaBuild.saveSoon()     write it 300 ms after the last call (typing).
//   IdeaBuild.go(step)       "describe" | "questions" | "brief": show that step and save at once.
//   IdeaBuild.setStatus(text, o)  the floating line at the top. o: {icon: key in icons.js, ms: hide after
//                            (0 = stays), action: {label, fn}}. setStatus("") hides it.
//   IdeaBuild.startOver()    clear everything in one step, with "Cleared. Undo" for 4 s.
//   IdeaBuild.discard()      delete the draft for good (after a send), no Undo.
//   IdeaBuild.on(event, fn)  "step" (step), "restore" (state, after a saved draft is put back),
//                            "change" (state, after Start over / Undo / restore); returns an unsubscribe.
//   IdeaBuild.icon(key)      an <svg> string from icons.js.
//   IdeaBuild.words(text)    word count. IdeaBuild.MIN_WORDS = 3, IdeaBuild.MAX_CHARS = 20000.
//   IdeaBuild.context        araniko.context() once it answers (project name etc.), else null.
//   IdeaBuild.ready          a Promise that resolves once the saved draft has been read.
// With no window.araniko the screen only says "Open Idea Build in Araniko to use it." and
// IdeaBuild is not defined, so ask.js and brief.js must check for it.
(function () {
  "use strict";
  var A = window.araniko;
  var ICONS = window.IDEA_ICONS || {};
  function $(s) { return document.querySelector(s); }
  function icon(key) {
    var p = ICONS[key];
    return p ? '<svg class="i" viewBox="0 0 24 24" fill="none" aria-hidden="true">' + p + "</svg>" : "";
  }
  function paintIcons(root) {
    (root || document).querySelectorAll("[data-icon]").forEach(function (el) {
      if (el.querySelector("svg")) return;
      el.insertAdjacentHTML("afterbegin", icon(el.getAttribute("data-icon")));
    });
  }
  paintIcons();

  // ---------- Opened outside Araniko ----------
  if (!A) {
    $("#outside").hidden = false;
    return;
  }
  $("#app").hidden = false;

  var STEPS = ["describe", "questions", "brief"];
  var MIN_WORDS = 3;
  var MAX_CHARS = 20000;
  var TYPE_AFTER = 300;
  var RESTORED_FOR = 3000;
  var CLEARED_FOR = 4000;

  var store = A.storage && typeof A.storage.get === "function" ? A.storage : null;
  var ideaEl = $("#idea"), nextBtn = $("#next"), skipBtn = $("#skip");
  var savedEl = $("#saved"), tooLongEl = $("#tooLong"), tipsEl = $("#tips"), lineEl = $("#line");

  function fresh() {
    return { v: 1, step: "describe", text: "", questions: [], questionsFor: null, source: null,
      brief: null, briefEdited: false, updatedAt: 0 };
  }
  function clone(s) { return JSON.parse(JSON.stringify(s)); }
  function isEmpty(s) {
    return !s.text && s.step === "describe" && !(s.questions && s.questions.length) && !s.brief;
  }
  function words(t) { var m = String(t || "").trim().match(/\S+/g); return m ? m.length : 0; }

  var api = {
    state: fresh(),
    context: null,
    MIN_WORDS: MIN_WORDS,
    MAX_CHARS: MAX_CHARS,
    icon: icon,
    paintIcons: paintIcons,
    words: words,
  };
  window.IdeaBuild = api;

  // ---------- Events ----------
  var listeners = { step: [], restore: [], change: [] };
  function emit(name, arg) {
    listeners[name].slice().forEach(function (fn) {
      try { fn(arg); } catch (e) { console.error("[Idea Build]", e); }
    });
  }
  api.on = function (name, fn) {
    var list = listeners[name];
    if (!list) throw new Error("Unknown event: " + name);
    list.push(fn);
    return function () { var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
  };

  // ---------- Floating line ----------
  var lineTimer = 0, lineKind = "";
  function setStatus(text, o) {
    o = o || {};
    clearTimeout(lineTimer); lineTimer = 0;
    lineKind = o.kind || "";
    if (!text) { lineEl.hidden = true; lineEl.textContent = ""; return; }
    lineEl.innerHTML = o.icon ? icon(o.icon) : "";
    var t = document.createElement("span");
    t.textContent = text;
    lineEl.appendChild(t);
    if (o.action) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "link"; b.textContent = o.action.label;
      b.addEventListener("click", function (e) { e.preventDefault(); o.action.fn(); });
      lineEl.appendChild(b);
    }
    lineEl.hidden = false;
    if (o.ms) lineTimer = setTimeout(function () { setStatus(""); }, o.ms);
  }
  api.setStatus = setStatus;

  // ---------- Saving (araniko.storage, key "draft") ----------
  // Every write is fired in the same call (no awaiting first), so a write on pagehide still reaches
  // the app, which lands it within its close grace.
  var loaded = !store; // nothing is written until the saved draft has been read
  var typeTimer = 0;
  var lastJson = null; // the draft as last written, without updatedAt
  var shown = 0; // "Saved" shows only for the latest change

  function warn(e) { console.warn("[Idea Build] draft not saved:", (e && e.message) || e); }
  function save(o) {
    o = o || {};
    clearTimeout(typeTimer); typeTimer = 0;
    if (!store || !loaded) return;
    var s = api.state;
    var mine = ++shown;
    if (isEmpty(s)) {
      if (lastJson === "") return;
      lastJson = "";
      store.delete("draft").catch(warn);
      return;
    }
    var copy = clone(s);
    copy.updatedAt = 0;
    var json = JSON.stringify(copy);
    if (json === lastJson) {
      if (o.user) savedEl.hidden = false;
      return;
    }
    lastJson = json;
    s.updatedAt = Date.now();
    store.set("draft", s).then(function () {
      if (o.user && mine === shown) savedEl.hidden = false;
    }, function (e) {
      if (lastJson === json) lastJson = null;
      warn(e);
    });
  }
  function saveSoon() {
    clearTimeout(typeTimer);
    typeTimer = setTimeout(function () { typeTimer = 0; save({ user: true }); }, TYPE_AFTER);
  }
  api.save = save;
  api.saveSoon = saveSoon;

  function flush() { save({ user: !!typeTimer }); } // unchanged drafts aren't rewritten
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
  });

  // ---------- Steps ----------
  function renderSteps() {
    var at = STEPS.indexOf(api.state.step);
    document.querySelectorAll("#steps [data-step]").forEach(function (el) {
      var i = STEPS.indexOf(el.getAttribute("data-step"));
      el.className = i === at ? "on" : i < at ? "done" : "";
      if (i === at) el.setAttribute("aria-current", "step"); else el.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-view]").forEach(function (el) {
      el.hidden = el.getAttribute("data-view") !== api.state.step;
    });
  }
  function go(step) {
    if (STEPS.indexOf(step) < 0) return;
    var changed = api.state.step !== step;
    api.state.step = step;
    savedEl.hidden = true;
    renderSteps();
    save();
    if (changed) {
      window.scrollTo(0, 0);
      if (step === "describe") ideaEl.focus();
      emit("step", step);
    }
  }
  api.go = go;

  document.addEventListener("click", function (e) {
    var g = e.target.closest("[data-go]");
    if (g) { e.preventDefault(); go(g.getAttribute("data-go")); return; }
    if (e.target.closest("[data-act=start-over]")) { e.preventDefault(); startOver(); }
  });

  // ---------- Describe ----------
  function fit() {
    ideaEl.style.height = "auto";
    ideaEl.style.height = ideaEl.scrollHeight + 2 + "px";
  }
  function renderDescribe() {
    var t = api.state.text;
    var long = t.length > MAX_CHARS;
    var ok = !long && words(t) >= MIN_WORDS;
    nextBtn.disabled = !ok;
    skipBtn.disabled = !ok;
    tooLongEl.hidden = !long;
    if (long) savedEl.hidden = true;
    tipsEl.hidden = t.length > 0;
  }
  ideaEl.addEventListener("input", function () {
    api.state.text = ideaEl.value;
    if (lineKind === "cleared") setStatus("");
    savedEl.hidden = true;
    renderDescribe();
    fit();
    saveSoon();
  });
  nextBtn.addEventListener("click", function () { if (!nextBtn.disabled) go("questions"); });
  skipBtn.addEventListener("click", function () { if (!skipBtn.disabled) go("brief"); });

  function renderAll() {
    if (ideaEl.value !== api.state.text) ideaEl.value = api.state.text;
    renderSteps();
    renderDescribe();
    fit();
  }
  window.addEventListener("resize", fit);

  // ---------- Start over / Undo ----------
  var undoState = null;
  function startOver() {
    if (isEmpty(api.state)) return;
    undoState = clone(api.state);
    api.state = fresh();
    savedEl.hidden = true;
    renderAll();
    save();
    emit("change", api.state);
    emit("step", api.state.step);
    setStatus("Cleared.", { kind: "cleared", ms: CLEARED_FOR, action: { label: "Undo", fn: undoClear } });
  }
  function undoClear() {
    if (!undoState) return;
    api.state = undoState;
    undoState = null;
    setStatus("");
    renderAll();
    save();
    emit("change", api.state);
    emit("step", api.state.step);
  }
  api.startOver = startOver;
  api.discard = function () {
    clearTimeout(typeTimer); typeTimer = 0;
    undoState = null;
    api.state = fresh();
    renderAll();
    save();
    emit("change", api.state);
    emit("step", api.state.step);
  };

  // ---------- Restore ----------
  function valid(d) {
    return d && typeof d === "object" && d.v === 1 && typeof d.text === "string" && STEPS.indexOf(d.step) >= 0;
  }
  function restore() {
    if (!store) return Promise.resolve();
    return store.get("draft").then(function (d) {
      if (!valid(d)) return;
      // Don't overwrite anything typed while the draft was loading.
      if (!isEmpty(api.state)) return;
      var s = fresh();
      Object.keys(s).forEach(function (k) { if (d[k] !== undefined) s[k] = d[k]; });
      if (!Array.isArray(s.questions)) s.questions = [];
      s.text = s.text.slice(0, MAX_CHARS * 5); // a corrupt or huge value can't freeze the box
      api.state = s;
      var c = clone(s); c.updatedAt = 0; lastJson = JSON.stringify(c);
      renderAll();
      setStatus("Your idea from earlier is back.", { icon: "clock", ms: RESTORED_FOR });
      emit("change", api.state);
      emit("restore", api.state);
      if (s.step !== "describe") emit("step", s.step);
    }, function (e) {
      console.warn("[Idea Build] draft not loaded:", (e && e.message) || e);
    }).then(function () {
      loaded = true;
      if (!isEmpty(api.state)) save(); // anything typed while loading
    });
  }

  // ---------- Context and theme ----------
  // Theme and appearance come from araniko.js (data-theme and the token variables on <html>);
  // idea.css follows both, so nothing to redraw here.
  function applyContext(c) {
    api.context = c || null;
    document.body.setAttribute("data-place", (c && c.place) || "project-tab");
  }
  if (typeof A.context === "function") {
    A.context().then(applyContext, function () {});
  }

  renderAll();
  api.ready = restore();
  if (api.state.step === "describe") ideaEl.focus();
})();
