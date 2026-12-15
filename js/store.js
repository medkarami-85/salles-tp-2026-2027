/*
 * Stockage des données.
 * - Par défaut : localStorage du navigateur (données propres à cet appareil).
 * - Si js/config.js définit window.SUPABASE_CONFIG = { url, anonKey },
 *   les données sont partagées entre tous les enseignants via Supabase
 *   (voir supabase.sql et le README).
 */
(function () {
  var LS_KEY = "salles-tp-2026-2027";
  var cfg = window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url && window.SUPABASE_CONFIG.anonKey ? window.SUPABASE_CONFIG : null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function splitConfig(state) {
    var c = clone(state);
    delete c.reservations;
    return c;
  }

  function sb(path, opts) {
    opts = opts || {};
    return Auth.token().then(function (token) {
      var headers = {
        apikey: cfg.anonKey,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      };
      if (opts.prefer) headers.Prefer = opts.prefer;
      return fetch(cfg.url.replace(/\/$/, "") + "/rest/v1/" + path, {
        method: opts.method || "GET",
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) {
        var msg = t; try { msg = JSON.parse(t).message || t; } catch (e) {}
        if (r.status === 401 || r.status === 403 || /row-level security/i.test(msg)) msg = "Action non autorisée pour votre compte.";
        throw new Error(msg);
      });
      return r.status === 204 ? null : r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }

  var Local = {
    mode: "local",
    load: function () {
      var raw = localStorage.getItem(LS_KEY);
      var state = raw ? JSON.parse(raw) : clone(window.SEED);
      return Promise.resolve(state);
    },
    saveAll: function (state) {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
      return Promise.resolve();
    },
    saveConfig: function (state) { return Local.saveAll(state); },
    upsertReservation: function (state) { return Local.saveAll(state); },
    deleteReservation: function (state) { return Local.saveAll(state); }
  };

  var Remote = {
    mode: "supabase",
    load: function () {
      return Promise.all([
        sb("app_state?key=eq.config&select=value"),
        sb("reservations?select=data&order=created_at.asc")
      ]).then(function (res) {
        var conf = res[0] && res[0][0] ? res[0][0].value : null;
        var state = conf ? conf : splitConfig(window.SEED);
        state.reservations = (res[1] || []).map(function (row) { return row.data; });
        if (!conf) return Remote.saveConfig(state).catch(function () {}).then(function () { return state; });
        return state;
      });
    },
    saveConfig: function (state) {
      return sb("app_state", {
        method: "POST",
        prefer: "resolution=merge-duplicates",
        body: [{ key: "config", value: splitConfig(state) }]
      });
    },
    upsertReservation: function (state, r) {
      return sb("reservations", {
        method: "POST",
        prefer: "resolution=merge-duplicates",
        body: [{ id: r.id, data: r, created_at: r.createdAt }]
      });
    },
    deleteReservation: function (state, id) {
      return sb("reservations?id=eq." + encodeURIComponent(id), { method: "DELETE" });
    },
    /* Membre connecté : { email, teacher_id, is_admin } ou null s'il n'est pas autorisé. */
    me: function () {
      return sb("membres?select=*&email=eq." + encodeURIComponent(Auth.email().toLowerCase())).then(function (rows) { return rows && rows[0] ? rows[0] : null; });
    },
    listMembers: function () { return sb("membres?select=*&order=email.asc"); },
    upsertMember: function (m) {
      return sb("membres", { method: "POST", prefer: "resolution=merge-duplicates", body: [{ email: m.email.trim().toLowerCase(), teacher_id: m.teacher_id || null, is_admin: !!m.is_admin }] });
    },
    deleteMember: function (email) { return sb("membres?email=eq." + encodeURIComponent(email), { method: "DELETE" }); },
    saveAll: function (state) {
      var rows = state.reservations.map(function (r) { return { id: r.id, data: r, created_at: r.createdAt }; });
      return Remote.saveConfig(state)
        .then(function () { return sb("reservations?id=neq.__none__", { method: "DELETE" }); })
        .then(function () { return rows.length ? sb("reservations", { method: "POST", prefer: "resolution=merge-duplicates", body: rows }) : null; });
    }
  };

  window.Store = cfg ? Remote : Local;
})();
