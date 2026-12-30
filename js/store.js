/*
 * Stockage des données.
 * - GitHub (js/config.js renseigné) : lecture publique, écriture avec une clé
 *   d'accès conservée dans le navigateur de l'enseignant.
 * - Local : localStorage de ce navigateur.
 */
(function () {
  "use strict";
  var LS_KEY = "salles-tp-2026-2027", KEY_KEY = "salles-tp-cle";
  var cfg = window.GITHUB_CONFIG && window.GITHUB_CONFIG.owner ? window.GITHUB_CONFIG : null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------------- mode local ---------------- */
  function localSave(state) { localStorage.setItem(LS_KEY, JSON.stringify(state)); return Promise.resolve(); }
  var Local = {
    mode: "local", writes: 0,
    load: function () { var raw = localStorage.getItem(LS_KEY); return Promise.resolve(raw ? JSON.parse(raw) : clone(window.SEED)); },
    canWrite: function () { return true; },
    pending: function () { return 0; },
    uploadFile: function () { return Promise.reject(new Error("dépôt de PDF indisponible en mode local.")); },
    saveAll: localSave, saveConfig: localSave, upsertReservation: localSave, deleteReservation: localSave
  };
  if (!cfg) { window.Store = Local; return; }

  /* ---------------- mode GitHub ---------------- */
  var REPO = "https://api.github.com/repos/" + cfg.owner + "/" + cfg.repo;
  var FILE = REPO + "/contents/" + cfg.path;
  var RAW_BASE = "https://raw.githubusercontent.com/" + cfg.owner + "/" + cfg.repo + "/" + cfg.branch + "/", RAW = RAW_BASE + cfg.path;
  var cache = null;   // { etag, sha, text } : dernière version lue avec la clé
  var queue = [], sending = [], running = false;

  function key() { return localStorage.getItem(KEY_KEY) || ""; }
  function fail(msg, code) { var e = new Error(msg); e.code = code; return e; }

  function api(url, opts, k) {
    opts = opts || {};
    var headers = { Accept: "application/vnd.github+json", Authorization: "Bearer " + (k || key()) };
    if (opts.etag) headers["If-None-Match"] = opts.etag;
    if (opts.body) headers["Content-Type"] = "application/json";
    return fetch(url, { method: opts.method || "GET", headers: headers, cache: "no-store", body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        if (r.status === 401) throw fail("Clé d'accès invalide ou expirée : demandez la nouvelle à l'administrateur.", 401);
        if (r.status === 429 || (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0")) throw fail("Limite GitHub atteinte : réessayez dans quelques minutes.", 429);
        if (r.status === 403) throw fail("Cette clé n'a pas le droit d'écrire dans le dépôt.", 403);
        return r;
      });
  }
  function expectOk(r) {
    if (!r.ok) throw fail("Réponse inattendue de GitHub (" + r.status + ").", r.status);
    return r.json();
  }

  function decode(b64) {
    var bin = atob(b64.replace(/\s/g, "")), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(a);
  }
  function encode(text) { return encodeBytes(new TextEncoder().encode(text)); }
  function encodeBytes(a) {
    var out = "";
    for (var i = 0; i < a.length; i += 8192) out += String.fromCharCode.apply(null, a.subarray(i, i + 8192));
    return btoa(out);
  }
  /* Une réservation par ligne : fichier compact et historique GitHub lisible. */
  function serialize(state) {
    var c = clone(state), res = c.reservations || [];
    delete c.reservations;
    return JSON.stringify(c, null, 1).replace(/\n\}$/, ',\n "reservations": [' +
      (res.length ? "\n" + res.map(function (r) { return JSON.stringify(r); }).join(",\n") + "\n " : "") + "]\n}\n");
  }

  /* Version à jour, avec son empreinte (sha) indispensable pour écrire. */
  function readFresh() {
    return api(FILE + "?ref=" + encodeURIComponent(cfg.branch), { etag: cache && cache.etag }).then(function (r) {
      if (r.status === 304) return cache;
      if (r.status === 404) return { sha: null, text: JSON.stringify(window.SEED) };
      var etag = r.headers.get("etag");
      return expectOk(r).then(function (d) {
        // Au-delà de 1 Mo, GitHub ne joint plus le contenu : on lit l'objet directement.
        var content = d.encoding === "base64" && d.content ? Promise.resolve(d.content)
          : api(REPO + "/git/blobs/" + d.sha).then(expectOk).then(function (b) { return b.content; });
        return content.then(function (c) { cache = { etag: etag, sha: d.sha, text: decode(c) }; return cache; });
      });
    });
  }
  function readPublic() {
    return fetch(RAW, { cache: "no-cache" }).then(function (r) {
      if (r.status === 404) return clone(window.SEED);
      if (!r.ok) throw fail("Planning momentanément indisponible (" + r.status + ").", r.status);
      return r.json();
    });
  }

  /* Applique une opération ; renvoie un message d'erreur si elle est impossible. */
  function apply(state, op) {
    if (op.type === "all") { Object.keys(state).forEach(function (k) { delete state[k]; }); Object.assign(state, clone(op.value)); return null; }
    if (op.type === "config") { var res = state.reservations; Object.assign(state, clone(op.value)); state.reservations = res; return null; }
    var others = state.reservations.filter(function (r) { return r.id !== op.id; });
    if (op.type === "delete") { state.reservations = others; return null; }
    var v = op.value;
    var taken = others.some(function (r) { return r.status !== "annulée" && r.roomId === v.roomId && r.date === v.date && r.slotId === v.slotId; });
    if (taken && !op.overlap) return "Créneau du " + v.date + " déjà pris entre-temps par un collègue.";
    var i = state.reservations.findIndex(function (r) { return r.id === op.id; });
    if (i < 0) state.reservations.push(clone(v)); else state.reservations[i] = clone(v);
    return null;
  }

  function push(op) {
    if (!key()) return Promise.reject(fail("Clé d'accès requise pour modifier le planning.", "nokey"));
    Store.writes++;
    return new Promise(function (resolve, reject) {
      op.resolve = resolve; op.reject = reject; queue.push(op);
      if (!running) { running = true; setTimeout(flush, 150); } // regroupe les séries en un seul enregistrement
    });
  }
  function flush() {
    sending = queue; queue = [];
    attempt(0).then(function (errors) {
      sending.forEach(function (op, i) { errors[i] ? op.reject(fail(errors[i], "taken")) : op.resolve(); });
    }, function (e) {
      if (e instanceof TypeError) e = fail("connexion internet interrompue.", "network");
      sending.forEach(function (op) { op.reject(e); });
    }).then(function () {
      sending = []; Store.writes++;
      if (queue.length) setTimeout(flush, 0); else running = false;
    });
  }
  function attempt(n) {
    return readFresh().then(function (cur) {
      var state = JSON.parse(cur.text);
      var errors = sending.map(function (op) { return apply(state, op); });
      if (errors.every(Boolean)) return errors;
      var text = serialize(state);
      var body = { message: "Planning : " + sending.length + " modification(s)", content: encode(text), branch: cfg.branch };
      if (cur.sha) body.sha = cur.sha;
      return api(FILE, { method: "PUT", body: body }).then(function (r) {
        if (r.status === 409 || r.status === 422) { // un collègue a enregistré au même moment : relire et recommencer
          if (n >= 6) throw fail("Trop de modifications simultanées : réessayez.", 409);
          cache = null;
          return new Promise(function (ok) { setTimeout(ok, 300 * (n + 1) + Math.random() * 500); }).then(function () { return attempt(n + 1); });
        }
        if (r.status === 404) throw fail("Cette clé ne donne pas accès au dépôt du planning.", 404);
        return expectOk(r).then(function (d) { cache = { etag: null, sha: d.content.sha, text: text }; return errors; });
      });
    });
  }

  var Store = window.Store = {
    mode: "github",
    writes: 0, // change à chaque écriture : permet d'ignorer une lecture devenue périmée
    key: key,
    setKey: function (k) { cache = null; if (k) localStorage.setItem(KEY_KEY, k); else localStorage.removeItem(KEY_KEY); },
    canWrite: function () { return !!key(); },
    pending: function () { return queue.length + sending.length; },
    /* Créer un petit objet isolé (sans effet sur le planning) prouve que la clé peut écrire. */
    checkKey: function (k) {
      return api(REPO + "/git/blobs", { method: "POST", body: { content: "ok", encoding: "utf-8" } }, k).then(function (r) {
        if (r.status === 404) throw fail("Cette clé ne donne pas accès au dépôt du planning.", 404);
        return expectOk(r);
      });
    },
    load: function () {
      return (key() ? readFresh().then(function (c) { return JSON.parse(c.text); }) : readPublic()).then(function (state) {
        sending.concat(queue).forEach(function (op) { apply(state, op); });
        return state;
      });
    },
    saveConfig: function (state) { var c = clone(state); delete c.reservations; return push({ type: "config", value: c }); },
    /* overlap : le professeur a vu et confirmé le chevauchement. */
    upsertReservation: function (state, r, overlap) { return push({ type: "upsert", id: r.id, value: clone(r), overlap: !!overlap }); },
    /* Dépose un PDF sur la branche de données ; renvoie { name, size, url }. */
    uploadFile: function (file, folder) {
      if (!key()) return Promise.reject(fail("Clé d'accès requise.", "nokey"));
      var safe = file.name.replace(/\.pdf$/i, "").normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "fiche";
      var path = folder + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + "-" + safe + ".pdf";
      return file.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        if (String.fromCharCode.apply(null, bytes.subarray(0, 5)) !== "%PDF-") throw fail("Ce fichier n'est pas un vrai PDF.", "pdf");
        var body = { message: "Fiche PDF ajoutée", content: encodeBytes(bytes), branch: cfg.branch };
        var send = function (n) {
          return api(REPO + "/contents/" + path, { method: "PUT", body: body }).then(function (r) {
            if (r.status === 409 && n < 5) return new Promise(function (ok) { setTimeout(ok, 500 * (n + 1)); }).then(function () { return send(n + 1); });
            return expectOk(r);
          });
        };
        return send(0);
      }).then(function () { return { name: file.name, size: file.size, url: RAW_BASE + path }; });
    },
    deleteReservation: function (state, id) { return push({ type: "delete", id: id }); },
    saveAll: function (state) { return push({ type: "all", value: clone(state) }); }
  };
})();
