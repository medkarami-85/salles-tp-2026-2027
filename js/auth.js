/*
 * Connexion par email + mot de passe (Supabase Auth, API REST, sans dépendance).
 * Actif uniquement si js/config.js est renseigné.
 */
(function () {
  var cfg = window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url && window.SUPABASE_CONFIG.anonKey ? window.SUPABASE_CONFIG : null;
  var KEY = "salles-tp-session";
  var session = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { session = null; }

  function base() { return cfg.url.replace(/\/$/, "") + "/auth/v1"; }
  function call(path, body, method, token) {
    return fetch(base() + path, {
      method: method || "POST",
      headers: { apikey: cfg.anonKey, "Content-Type": "application/json", Authorization: "Bearer " + (token || cfg.anonKey) },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = t ? JSON.parse(t) : {};
        if (!r.ok) throw new Error(translate(data.error_description || data.msg || data.message || data.error || ("Erreur " + r.status)));
        return data;
      });
    });
  }
  function translate(m) {
    var map = {
      "Invalid login credentials": "Email ou mot de passe incorrect.",
      "Email not confirmed": "Email non confirmé : cliquez sur le lien reçu par email.",
      "User already registered": "Un compte existe déjà avec cet email.",
      "Password should be at least 6 characters.": "Le mot de passe doit contenir au moins 6 caractères."
    };
    return map[m] || m;
  }
  function save(data) {
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      email: (data.user && data.user.email) || (session && session.email) || ""
    };
    localStorage.setItem(KEY, JSON.stringify(session));
    return session;
  }

  window.Auth = {
    enabled: !!cfg,
    email: function () { return session ? session.email : ""; },
    hasSession: function () { return !!(session && session.refresh_token); },
    signIn: function (email, password) {
      return call("/token?grant_type=password", { email: email, password: password }).then(save);
    },
    signUp: function (email, password) {
      return call("/signup", { email: email, password: password }).then(function (d) {
        if (d.access_token) save(d);
        return d;
      });
    },
    recover: function (email) {
      return call("/recover", { email: email });
    },
    setPassword: function (password) {
      return Auth.token().then(function (t) { return call("/user", { password: password }, "PUT", t); });
    },
    signOut: function () {
      var t = session && session.access_token;
      session = null; localStorage.removeItem(KEY);
      if (t) call("/logout", null, "POST", t).catch(function () {});
    },
    /* Jeton d'accès valide (rafraîchi automatiquement avant expiration). */
    token: function () {
      if (!session) return Promise.reject(new Error("Non connecté"));
      if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(session.access_token);
      return call("/token?grant_type=refresh_token", { refresh_token: session.refresh_token })
        .then(save).then(function (s) { return s.access_token; })
        .catch(function (e) { Auth.signOut(); throw e; });
    },
    /* Liens reçus par email (confirmation d'inscription, réinitialisation du mot de passe). */
    consumeRedirect: function () {
      var h = location.hash.replace(/^#/, "");
      if (h.indexOf("access_token=") < 0 && h.indexOf("error=") < 0) return Promise.resolve(null);
      var p = {}; h.split("&").forEach(function (kv) { var a = kv.split("="); p[a[0]] = decodeURIComponent((a[1] || "").replace(/\+/g, " ")); });
      history.replaceState(null, "", location.pathname + location.search);
      if (p.error) return Promise.resolve({ error: p.error_description || p.error });
      save({ access_token: p.access_token, refresh_token: p.refresh_token, expires_in: +p.expires_in || 3600, expires_at: +p.expires_at || 0 });
      return call("/user", null, "GET", p.access_token).then(function (u) {
        session.email = u.email; localStorage.setItem(KEY, JSON.stringify(session));
        return { type: p.type };
      });
    }
  };
})();
