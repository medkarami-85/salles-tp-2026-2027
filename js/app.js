/* Plateforme de gestion des salles de TP — logique de l'application. */
(function () {
  "use strict";

  var S = null;                      // état complet (settings, rooms, slots, teachers…)
  var weekStart = null;              // lundi de la semaine affichée (Date)
  var currentTeacher = localStorage.getItem("salles-tp-teacher") || "";
  var adminUnlocked = sessionStorage.getItem("salles-tp-admin") === "1";
  var SHARED = Store.mode === "github";          // planning partagé, stocké dans GitHub
  var DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  var MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

  var COURS = { id: "cours", name: "Salle de cours", icon: "▭", color: "#64748b" }; // séance hors laboratoire
  var LEVELS = [["tcs", "TCS"], ["1sm", "1SM"], ["1stem", "1STEM"], ["1sexp", "1S.EXP"], ["2smab", "2SMAB"], ["2pc", "2PC"], ["2stem", "2STEM"]];
  var MAX_PDF = 20 * 1048576;

  /* ---------------- utilitaires ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid(p) { return (p || "id") + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function monday(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); var wd = (x.getDay() + 6) % 7; return addDays(x, -wd); }
  function fmt(d) { if (typeof d === "string") d = parse(d); return pad(d.getDate()) + " " + MONTHS[d.getMonth()]; }
  function fmtLong(d) { if (typeof d === "string") d = parse(d); return DAYS[(d.getDay() + 6) % 7] + " " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function todayIso() { return iso(new Date()); }
  function weekNumber(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
    var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / 86400000 + 1) / 7);
  }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function roomOf(id) { return id === COURS.id ? COURS : byId(S.rooms, id) || { id: id, name: "Salle retirée", icon: "?", color: "#94a3b8" }; }
  function topicOf(r) { return r.withoutTp ? "Occupation de la salle sans TP" : r.topic || (r.roomId === COURS.id ? "Salle de cours" : "TP non précisé"); }
  function fold(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function hay(r) { return fold([teacherName(r.teacherId), r.className, topicOf(r), r.note, roomOf(r.roomId).name].join(" ")); }
  function fileLink(f, label) {
    if (!f || !/^https:\/\//.test(f.url)) return "";
    return '<a class="pdf" target="_blank" rel="noopener noreferrer" href="' + esc(f.url) + '" title="' + esc(f.name) + '">📄 ' + esc(label || f.name) + "</a>";
  }
  function levelName(id) { var l = LEVELS.filter(function (x) { return x[0] === id; })[0]; return l ? l[1] : id; }
  function fileSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " Mo" : Math.max(1, Math.round(n / 1024)) + " Ko"; }
  function pdfError(f) {
    if (!/\.pdf$/i.test(f.name)) return "Seuls les fichiers PDF sont acceptés.";
    return f.size > MAX_PDF ? "Le PDF dépasse 20 Mo." : null;
  }
  function teacherName(id) { var t = byId(S.teachers, id); return t ? t.name : "?"; }
  function shortName(id) {
    var n = teacherName(id).split(/\s+/);
    var up = n.filter(function (w) { return w.length > 1 && w === w.toUpperCase(); });
    return (up.length ? up.join(" ") : n[n.length - 1]);
  }
  function slotById(id) { return byId(S.slots, id); }
  function toast(msg, isErr) {
    var t = $("#toast"); t.textContent = msg; t.classList.toggle("err", !!isErr); t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, isErr ? 6000 : 2600);
  }
  function holidayOn(dateIso, tentative) { // fermé seulement si la date est confirmée
    for (var i = 0; i < S.holidays.length; i++) {
      var h = S.holidays[i];
      if (!!h.tentative === !!tentative && dateIso >= h.start && dateIso <= (h.end || h.start)) return h;
    }
    return null;
  }
  function slotDisabled(dateIso, slot) {
    var wd = (parse(dateIso).getDay() + 6) % 7;
    return wd === 5 && !S.settings.saturdayAfternoon && slot.start >= "13:00";
  }
  function inYear(dateIso) { return dateIso >= S.settings.yearStart && dateIso <= S.settings.yearEnd; }
  function sortRes(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    var sa = slotById(a.slotId), sb = slotById(b.slotId);
    return (sa ? sa.start : "") < (sb ? sb.start : "") ? -1 : 1;
  }
  function activeRes() { return S.reservations.filter(function (r) { return r.status !== "annulée"; }); }

  /* ---------------- persistance ---------------- */
  function persistConfig() { return Store.saveConfig(S); }
  function onErr(e) {
    console.error(e); toast("Non enregistré : " + e.message, true);
    if (e.code === 401) { Store.setKey(""); renderAccess(); }
    if (SHARED) refreshFromStore(true); // réaffiche l'état réellement enregistré
  }
  function saved(p, msg) { return p.then(function () { if (msg) toast(msg); }).catch(onErr); }

  /* ---------------- accès : lecture publique, écriture avec la clé ---------------- */
  function renderAccess() {
    var b = $("#access"), ok = Store.canWrite();
    b.hidden = !SHARED;
    b.classList.toggle("on", ok);
    b.textContent = ok ? "✓ Réservation activée" : "🔑 Activer la réservation";
    b.title = ok ? "Clé enregistrée dans ce navigateur (cliquez pour la gérer)" : "Consultation libre ; une clé est nécessaire pour réserver";
  }
  function needKey(then) {
    if (Store.canWrite()) return false;
    openKeyForm(then); return true;
  }
  function openKeyForm(then) {
    var has = Store.canWrite();
    openModal("<h3>Clé d'accès enseignant</h3>" +
      '<p class="muted" style="margin:0">Le planning est consultable par tous. Pour réserver ou modifier, collez la clé fournie par l\'administrateur : une seule fois par appareil.</p>' +
      '<label class="field"><span>Clé d\'accès</span><input type="password" name="key" autocomplete="off" placeholder="github_pat_…"></label>' +
      '<div id="key-msg" class="alert info">' + (has ? "Une clé est déjà enregistrée sur cet appareil." : "La clé reste dans ce navigateur.") + "</div>" +
      '<div class="modal-actions">' + (has ? '<button class="danger" value="forget">Oublier la clé</button>' : "") +
      '<button value="cancel">Fermer</button><button class="primary" value="save">Activer</button></div>', function (val, form) {
      if (val === "forget") { Store.setKey(""); renderAccess(); toast("Clé retirée de cet appareil"); return true; }
      var k = form.elements.key.value.trim(), m = $("#key-msg");
      if (!k) { m.className = "alert err"; m.textContent = "Collez la clé d'accès."; return false; }
      m.className = "alert info"; m.textContent = "Vérification…";
      activateKey(k).then(function () { $("#modal").close(); if (then) then(); })
        .catch(function (e) { m.className = "alert err"; m.textContent = e.message; });
      return false;
    });
  }
  function activateKey(k) {
    return Store.checkKey(k).then(function () {
      Store.setKey(k); renderAccess(); toast("Réservation activée sur cet appareil");
      return refreshFromStore(true);
    });
  }

  /* ---------------- chevauchements ---------------- */
  function computeConflicts() {
    var groups = {}, out = [];
    activeRes().forEach(function (r) {
      if (r.roomId === COURS.id) return;
      var key = r.date + "|" + r.slotId + "|" + r.roomId;
      (groups[key] = groups[key] || []).push(r);
    });
    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      if (g.length > 1) {
        out.push({ date: g[0].date, slotId: g[0].slotId, items: g });
      }
    });
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return out;
  }
  function conflictIds() {
    var set = {};
    computeConflicts().forEach(function (c) { c.items.forEach(function (r) { set[r.id] = true; }); });
    return set;
  }
  function findClash(cand, ignoreId) {
    if (cand.roomId === COURS.id) return [];
    return activeRes().filter(function (r) { return r.id !== ignoreId && r.date === cand.date && r.slotId === cand.slotId && r.roomId === cand.roomId; });
  }

  /* ---------------- navigation ---------------- */
  function showView(name) {
    $all(".tabs button").forEach(function (b) { b.classList.toggle("active", b.dataset.view === name); });
    $all(".view").forEach(function (v) { v.classList.toggle("active", v.id === "view-" + name); });
    location.hash = name === "planning" ? "" : name;
    render(name);
  }
  function render(name) {
    name = name || ($(".tabs button.active") || {}).dataset.view || "planning";
    var tIso = todayIso(), n = computeConflicts().filter(function (c) { return c.date >= tIso; }).length, b = $("#conflict-badge");
    b.hidden = n === 0; b.textContent = n; b.title = "Chevauchements à venir";
    ({ planning: renderPlanning, conflicts: renderConflicts, reservations: renderReservations, rooms: renderRooms,
      activities: renderActivities, teachers: renderTeachers, admin: renderAdmin })[name]();
  }

  function fillTeacherSelect() {
    var sel = $("#teacher-select");
    sel.innerHTML = '<option value="">— Choisir —</option>' + S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>"; }).join("");
    if (!byId(S.teachers, currentTeacher)) currentTeacher = "";
    sel.value = currentTeacher;
  }
  function fillFilters() {
    var rf = $("#room-filter"), v = rf.value;
    rf.innerHTML = '<option value="">Toutes les salles</option>' + S.rooms.map(function (r) {
      return '<option value="' + esc(r.id) + '">' + esc(r.icon + " " + r.name) + "</option>";
    }).join("");
    rf.value = byId(S.rooms, v) ? v : "";
    var hj = $("#holiday-jump");
    hj.innerHTML = '<option value="">Vacances et jours fériés…</option>' + S.holidays.slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; })
      .map(function (h) {
        return '<option value="' + h.start + '">' + esc(fmt(h.start) + (h.end && h.end !== h.start ? " → " + fmt(h.end) : "") + " · " + h.label) + "</option>";
      }).join("");
    $("#brand-sub").textContent = S.settings.schoolName + " · " + S.settings.year;
  }

  /* ---------------- PLANNING (plein écran, sans défilement) ---------------- */
  function sortedSlots() { return S.slots.slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; }); }

  /* Remplit une grille pour la semaine du lundi donné ; renvoie les statistiques. */
  function buildGrid(grid, start, o) {
    var rooms = o.room ? S.rooms.filter(function (r) { return r.id === o.room; }) : S.rooms;
    var rows = o.room ? rooms : rooms.concat([COURS]);
    var slots = sortedSlots();
    var days = DAYS.map(function (n, i) { return iso(addDays(start, i)); });
    var tIso = todayIso(), q = fold(o.q), idx = {}, weekCount = 0;
    activeRes().forEach(function (r) {
      if (r.date < days[0] || r.date > days[5]) return;
      weekCount++;
      var k = r.date + "|" + r.slotId + "|" + r.roomId;
      (idx[k] = idx[k] || []).push(r);
    });

    // Lignes : en-tête + salles × créneaux, à parts égales de la hauteur disponible.
    grid.style.gridTemplateRows = "auto repeat(" + (rows.length * slots.length) + ", minmax(0, 1fr))";
    var html = ['<div class="corner" style="grid-column: span 2">Salle / créneau</div>'];
    days.forEach(function (d, i) {
      var h = holidayOn(d), t = h ? null : holidayOn(d, true);
      html.push('<div class="gh' + (d === tIso ? " today" : "") + (h ? " off" : "") + '"><span>' + DAYS[i].slice(0, 3) + "<i>" + DAYS[i].slice(3) + "</i></span> <small>" + fmt(d) + "</small>" +
        (h ? '<span class="hol" title="' + esc(h.label) + '">' + esc(h.label) + "</span>" : "") +
        (t ? '<span class="hol maybe" title="Date à confirmer : les réservations restent ouvertes">' + esc(t.label) + " (à confirmer)</span>" : "") + "</div>");
    });
    var total = 0, used = 0;
    rows.forEach(function (room) {
      slots.forEach(function (slot, si) {
        var first = si === 0 ? " first" : "";
        if (si === 0) html.push('<div class="room-label" style="grid-row: span ' + slots.length + "; --rc:" + esc(room.color) + '" title="' + esc(room.name) + '">' +
          '<span class="ri">' + esc(room.icon) + '</span><span class="rn">' + esc(room.name) + "</span></div>");
        html.push('<div class="slot-label' + first + '" title="' + esc(slot.start + " – " + slot.end) + '"><b>' + esc(slot.label) + "</b><small>" + esc(slot.start + "–" + slot.end) + "</small></div>");
        days.forEach(function (d) {
          var hol = holidayOn(d), dis = slotDisabled(d, slot);
          var list = idx[d + "|" + slot.id + "|" + room.id] || [];
          if (!hol && !dis && room !== COURS) { total++; if (list.length) used++; }
          var inner = list.map(function (r) {
            var mine = r.teacherId === currentTeacher;
            var dim = (o.mine && !mine) || (q && hay(r).indexOf(q) < 0);
            return '<div class="res' + (mine ? " mine" : "") + (list.length > 1 && room !== COURS ? " conflict" : "") + (r.withoutTp ? " notp" : "") + (dim ? " dim" : "") +
              '" style="--rc:' + esc(room.color) + '" title="' + esc(teacherName(r.teacherId) + (r.className ? " · " + r.className : "") + "\n" + topicOf(r) + (r.note ? "\n" + r.note : "") + (r.file ? "\n📄 " + r.file.name : "")) + '">' +
              '<div class="l1"><span class="rc">' + esc(r.className) + '</span> <span class="rt">' + esc(shortName(r.teacherId)) + "</span>" + (r.file ? '<span class="att">📄</span>' : "") + "</div>" +
              '<div class="l2">' + esc(topicOf(r)) + "</div></div>";
          }).join("");
          html.push('<div class="cell' + first + (hol ? " holiday" : "") + (dis ? " disabled" : "") + (d < tIso ? " past" : "") + (d === tIso ? " today-col" : "") + (room === COURS ? " cours" : "") +
            '" data-date="' + d + '" data-slot="' + esc(slot.id) + '" data-room="' + esc(room.id) + '"' + (hol ? ' title="' + esc(hol.label) + '"' : "") + ">" + inner + "</div>");
        });
      });
    });
    grid.innerHTML = html.join("");
    return { days: days, count: weekCount, total: total, used: used };
  }

  function weekTitle(days) { return "Semaine du " + fmt(days[0]) + " au " + fmt(days[5]) + " " + parse(days[5]).getFullYear(); }

  function renderPlanning() {
    var g = buildGrid($("#week-grid"), weekStart, { room: $("#room-filter").value, mine: $("#mine-only").checked && currentTeacher, q: $("#search").value.trim() });
    var days = g.days, weekCount = g.count, total = g.total, used = g.used, tIso = todayIso();

    $("#week-label").textContent = weekTitle(days);
    $("#week-number").textContent = "S" + weekNumber(weekStart);
    $("#goto-date").value = days[0];
    $("#stat-week").textContent = weekCount;
    $("#stat-rate").textContent = total ? Math.round(100 * used / total) + "%" : "—";
    var next = currentTeacher ? activeRes().filter(function (r) { return r.teacherId === currentTeacher && r.date >= tIso; }).sort(sortRes)[0] : null;
    $("#stat-next").innerHTML = currentTeacher
      ? (next ? "Prochaine : <b>" + esc(fmt(next.date) + " " + (slotById(next.slotId) || {}).start + " · " + roomOf(next.roomId).name) + "</b>" : "Aucune réservation à venir")
      : "Choisissez votre nom en haut à droite";
  }

  /* ---------------- export PDF : une page A4 paysage par semaine ---------------- */
  function openPrint() {
    openModal('<h3>Exporter en PDF</h3><p class="muted" style="margin:0">Une page A4 paysage par semaine. Dans la fenêtre d\'impression, choisissez « Enregistrer au format PDF ».</p>' +
      '<div class="grid2"><label class="field"><span>À partir de la semaine du</span><input type="date" name="from" value="' + iso(weekStart) + '"></label>' +
      '<label class="field"><span>Nombre de semaines</span><input type="number" name="n" min="1" max="45" value="1"></label></div>' +
      '<div class="modal-actions"><button value="cancel" formnovalidate>Annuler</button><button class="primary" value="ok">Exporter</button></div>', function (v, form) {
      var start = form.elements.from.value ? monday(parse(form.elements.from.value)) : weekStart, n = +form.elements.n.value || 1, area = $("#print-area");
      area.innerHTML = "";
      for (var i = 0; i < n; i++) {
        var w = addDays(start, 7 * i);
        if (i && iso(w) > S.settings.yearEnd) break;
        var page = document.createElement("div"), grid = document.createElement("div");
        page.className = "print-page"; grid.className = "week-grid";
        var g = buildGrid(grid, w, { room: $("#room-filter").value });
        page.innerHTML = '<div class="print-head"><img src="img/lm6e-logo.png" alt=""><div><b>Répartition des salles de TP</b><br>' + esc(weekTitle(g.days) + " · " + S.settings.schoolName + " · " + S.settings.year) + '</div><img src="img/apee-logo.png" alt=""></div>';
        page.appendChild(grid); area.appendChild(page);
      }
      Promise.all($all("img", area).map(function (im) { return im.decode().catch(function () {}); })).then(function () { window.print(); });
    });
  }

  function onGridClick(e) {
    var cell = e.target.closest(".cell");
    if (!cell) return;
    var d = cell.dataset.date, slotId = cell.dataset.slot, roomId = cell.dataset.room;
    var list = activeRes().filter(function (r) { return r.date === d && r.slotId === slotId && r.roomId === roomId; });
    if (list.length) return openDetails(list);
    if (cell.classList.contains("holiday")) return toast("Jour férié / vacances : " + holidayOn(d).label);
    if (cell.classList.contains("disabled")) return toast("Créneau fermé (samedi après-midi)");
    openReservationForm({ date: d, slotId: slotId, roomId: roomId });
  }

  /* ---------------- fenêtre modale ---------------- */
  function openModal(html, onSubmit) {
    var dlg = $("#modal"), form = $("#modal-form");
    form.oninput = null; form._sent = form._file = null;
    form.innerHTML = html;
    form.onsubmit = function (e) {
      var btn = e.submitter;
      if (btn && btn.value === "cancel") return;
      e.preventDefault();
      if (onSubmit(btn ? btn.value : "ok", form) !== false) dlg.close();
    };
    dlg.showModal();
  }

  function openDetails(list) {
    var html = "<h3>Réservation" + (list.length > 1 ? "s" + (list[0].roomId !== COURS.id ? " (chevauchement)" : "") : "") + "</h3>";
    list.forEach(function (r) {
      var slot = slotById(r.slotId) || {};
      var canEdit = adminUnlocked || r.teacherId === currentTeacher;
      html += '<div class="card"><div><b>' + esc(teacherName(r.teacherId)) + "</b>" + (r.className ? " · " + esc(r.className) : "") + "</div>" +
        '<div class="muted">' + esc(fmtLong(r.date)) + " · " + esc(slot.start + " – " + slot.end) + " · " + esc(roomOf(r.roomId).name) + "</div>" +
        "<div>🧪 " + esc(topicOf(r)) + "</div>" + (r.file ? "<div>" + fileLink(r.file) + "</div>" : "") + (r.note ? "<div>📝 " + esc(r.note) + "</div>" : "") +
        (r.seriesId ? '<div class="muted">Réservation hebdomadaire</div>' : "") +
        (canEdit ? '<div class="modal-actions"><button value="edit:' + r.id + '">Modifier</button><button class="danger" value="del:' + r.id + '">Annuler cette séance</button>' +
          (r.seriesId ? '<button class="danger" value="delseries:' + r.seriesId + '">Annuler toute la série</button>' : "") + "</div>"
          : '<div class="muted" style="font-size:12px">Seul l\'enseignant concerné (ou la gestion) peut modifier.</div>') + "</div>";
    });
    var at = list[0], open = !holidayOn(at.date) && inYear(at.date);
    html += '<div class="modal-actions">' + (open ? '<button value="add">+ Ajouter une réservation sur ce créneau</button>' : "") + '<button value="cancel">Fermer</button></div>';
    openModal(html, function (val) {
      var p = val.split(":"), op = p[0], id = p[1];
      if (op === "add") { setTimeout(function () { openReservationForm({ date: at.date, slotId: at.slotId, roomId: at.roomId }); }, 0); return true; }
      if (op === "edit") { setTimeout(function () { openReservationForm(byId(S.reservations, id)); }, 0); return true; }
      if (op === "del") { if (!confirm("Annuler cette réservation ?")) return false; removeRes([id]); return true; }
      if (op === "delseries") {
        var ids = S.reservations.filter(function (r) { return r.seriesId === id && r.date >= todayIso(); }).map(function (r) { return r.id; });
        if (!confirm("Annuler les " + ids.length + " séances à venir de cette série ?")) return false;
        removeRes(ids); return true;
      }
    });
  }

  function removeRes(ids) {
    if (needKey()) return;
    S.reservations = S.reservations.filter(function (r) { return ids.indexOf(r.id) < 0; });
    render();
    return saved(Promise.all(ids.map(function (id) { return Store.deleteReservation(S, id); })), ids.length > 1 ? ids.length + " réservations annulées" : "Réservation annulée");
  }

  function classesFor(teacherId) {
    var set = {};
    S.attributions.forEach(function (a) { if (!teacherId || a.teacherId === teacherId) set[a.className] = true; });
    return Object.keys(set).sort();
  }

  function openReservationForm(pre) {
    pre = pre || {};
    if (needKey(function () { openReservationForm(pre.id ? byId(S.reservations, pre.id) : pre); })) return;
    var editing = !!pre.id;
    var tId = pre.teacherId || currentTeacher;
    var opt = function (list, val, label) {
      return list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === val ? " selected" : "") + ">" + esc(label(x)) + "</option>"; }).join("");
    };
    var html = "<h3>" + (editing ? "Modifier la réservation" : "Nouvelle réservation") + "</h3>" +
      '<label class="field"><span>Professeur *</span><select name="teacherId" required><option value="">— Choisir —</option>' +
      opt(S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }), tId, function (t) { return t.name; }) + "</select></label>" +
      '<div class="grid2"><label class="field"><span>Classe *</span><select name="className" required></select></label>' +
      '<label class="field"><span>Lieu *</span><select name="roomId" required>' + opt(S.rooms.concat([COURS]), pre.roomId, function (r) { return r.icon + " " + r.name; }) + "</select></label></div>" +
      '<div class="grid2"><label class="field"><span>Date *</span><input type="date" name="date" required value="' + esc(pre.date || todayIso()) + '" min="' + S.settings.yearStart + '" max="' + S.settings.yearEnd + '"></label>' +
      '<label class="field"><span>Créneau *</span><select name="slotId" required>' + opt(S.slots, pre.slotId, function (s) { return s.label + " · " + s.start + " – " + s.end; }) + "</select></label></div>" +
      '<label class="check"><input type="checkbox" name="withoutTp"' + (pre.withoutTp ? " checked" : "") + "> Occupation de la salle sans TP</label>" +
      '<label class="field"><span>Titre du TP</span><input name="topic" list="topic-list" placeholder="Ex. Étude du mouvement rectiligne" value="' + esc(pre.topic || "") + '"></label><datalist id="topic-list">' +
      S.fiches.map(function (f) { return '<option value="' + esc(f.title.replace(/^Fiche\s*TP\s*[-_]?\s*/i, "")) + '">'; }).join("") + "</datalist>" +
      '<label class="field"><span>Fiche de TP (PDF, 20 Mo max., facultatif)</span><input type="file" name="pdf" accept=".pdf,application/pdf"></label>' +
      (pre.file ? '<label class="check"><input type="checkbox" name="dropFile"> Retirer la fiche jointe : ' + esc(pre.file.name) + "</label>" : "") +
      '<label class="field"><span>Remarque (matériel, groupe…)</span><input name="note" value="' + esc(pre.note || "") + '"></label>' +
      (editing ? "" : '<div class="grid2"><label class="check"><input type="checkbox" name="repeat"> Répéter chaque semaine</label>' +
        '<label class="field"><span>jusqu\'au</span><input type="date" name="until" value="' + S.settings.yearEnd + '"></label></div>') +
      '<div id="clash" class="alert info">Vérification de disponibilité…</div>' +
      '<div class="modal-actions"><button value="cancel" formnovalidate>Annuler</button><button class="primary" value="save">' + (editing ? "Enregistrer" : "Réserver") + "</button></div>";

    openModal(html, function (val, form) {
      var f = form.elements;
      var cand = {
        teacherId: f.teacherId.value, className: f.className.value, roomId: f.roomId.value,
        date: f.date.value, slotId: f.slotId.value, withoutTp: f.withoutTp.checked, topic: f.withoutTp.checked ? "" : f.topic.value.trim(), note: f.note.value.trim()
      };
      var err = validate(cand, pre.id);
      if (err) { check(); return false; }
      var clash = findClash(cand, pre.id).length > 0, pdf = f.pdf.files[0];
      if (clash && !confirm("Cette salle est déjà réservée sur ce créneau. Confirmer le chevauchement ?")) return false;
      if (pdf && (err = pdfError(pdf))) { toast(err, true); return false; }
      if (pdf && pdf !== form._sent) { // déposer d'abord la fiche, puis enregistrer la réservation
        var btn = form.querySelector('[value="save"]'); btn.disabled = true; btn.textContent = "Envoi de la fiche…";
        Store.uploadFile(pdf, "reservations").then(function (file) { form._sent = pdf; form._file = file; btn.disabled = false; form.requestSubmit(btn); })
          .catch(function (e) { btn.disabled = false; btn.textContent = "Réessayer"; toast("Fiche non envoyée : " + e.message, true); });
        return false;
      }
      if (pdf) cand.file = form._file;
      else if (pre.file && !(f.dropFile && f.dropFile.checked) && editing) cand.file = pre.file;
      if (editing) {
        if (!cand.file) delete pre.file;
        Object.assign(pre, cand, { updatedAt: new Date().toISOString() });
        saved(Store.upsertReservation(S, pre, clash), "Réservation modifiée");
      } else {
        var dates = [cand.date], skipped = [];
        if (f.repeat && f.repeat.checked) {
          for (var d = addDays(parse(cand.date), 7); iso(d) <= (f.until.value || S.settings.yearEnd); d = addDays(d, 7)) dates.push(iso(d));
        }
        var seriesId = dates.length > 1 ? uid("serie") : null, jobs = [];
        dates.forEach(function (d, i) {
          var c = Object.assign({}, cand, { date: d });
          if (i > 0 && (validate(c) || findClash(c).length)) { skipped.push(fmt(d)); return; }
          var r = Object.assign(c, { id: uid("r"), status: "confirmée", createdAt: new Date().toISOString(), seriesId: seriesId });
          S.reservations.push(r); jobs.push(Store.upsertReservation(S, r, i === 0 && clash));
        });
        if (cand.teacherId && !currentTeacher) setTeacher(cand.teacherId);
        var made = jobs.length;
        saved(Promise.all(jobs), made + " réservation" + (made > 1 ? "s" : "") + " enregistrée" + (made > 1 ? "s" : "") + (skipped.length ? " · " + skipped.length + " semaine(s) ignorée(s) (vacances ou déjà pris)" : ""));
      }
      render();
    });

    var form = $("#modal-form");
    function refreshClasses() {
      var t = form.elements.teacherId.value, list = classesFor(t), cur = form.elements.className.value || pre.className || "";
      if (!list.length) list = classesFor("");
      if (pre.className && t === pre.teacherId && list.indexOf(pre.className) < 0) list.push(pre.className);
      form.elements.className.innerHTML = '<option value="">— Choisir —</option>' + list.map(function (c) { return "<option" + (c === cur ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("");
    }
    function check() {
      var f = form.elements, c = { teacherId: f.teacherId.value, className: f.className.value, roomId: f.roomId.value, date: f.date.value, slotId: f.slotId.value };
      var el = $("#clash"), err = validate(c, pre.id), clash = err ? [] : findClash(c, pre.id), maybe = c.date && holidayOn(c.date, true);
      f.topic.disabled = f.withoutTp.checked;
      f.withoutTp.disabled = c.roomId === COURS.id; if (f.withoutTp.disabled) f.withoutTp.checked = false;
      el.className = "alert " + (err ? "err" : clash.length || maybe ? "warn" : "ok");
      el.textContent = err || (clash.length ? "⚠ Salle déjà prise : " + clash.map(function (r) { return teacherName(r.teacherId) + " (" + r.className + ")"; }).join(", ") +
        ". Vous pouvez tout de même confirmer." : (maybe ? maybe.label + " : date à confirmer, réservation possible." : "✓ Créneau disponible"));
      if (clash.length) {
        var free = S.rooms.filter(function (r) { return !findClash(Object.assign({}, c, { roomId: r.id }), pre.id).length; }).map(function (r) { return r.name; });
        el.textContent += " Salles libres : " + (free.join(", ") || "aucune") + ".";
      }
    }
    form.oninput = check;
    form.elements.teacherId.addEventListener("change", function () { refreshClasses(); check(); });
    refreshClasses(); check();
  }

  function validate(c, ignoreId) {
    if (!c.teacherId) return "Choisissez le professeur.";
    if (!c.className) return "Choisissez la classe.";
    if (!c.date) return "Choisissez une date.";
    if (!inYear(c.date)) return "La date est hors de l'année scolaire " + S.settings.year + ".";
    if (parse(c.date).getDay() === 0) return "Le dimanche est exclu du planning.";
    var h = holidayOn(c.date); if (h) return "Jour non travaillé : " + h.label + ".";
    var slot = slotById(c.slotId); if (slot && slotDisabled(c.date, slot)) return "Le samedi après-midi est fermé.";
    return null;
  }
  function setTeacher(id) {
    currentTeacher = id; localStorage.setItem("salles-tp-teacher", id);
    $("#teacher-select").value = id; render();
  }

  /* ---------------- CHEVAUCHEMENTS ---------------- */
  function renderConflicts() {
    var list = computeConflicts();
    var html = "<h2>Chevauchements</h2><p class='muted'>Plusieurs réservations pour la même salle sur la même demi-journée, sur toute l'année. Vérifiez que les horaires sont compatibles entre collègues.</p>";
    if (!list.length) html += '<div class="card empty">✓ Aucun chevauchement détecté.</div>';
    else {
      html += '<table class="data"><thead><tr><th>Salle</th><th>Date</th><th>Créneau</th><th>Réservations en conflit</th></tr></thead><tbody>';
      list.forEach(function (c) {
        var s = slotById(c.slotId) || {};
        html += '<tr><td><span class="pill red">' + esc(roomOf(c.items[0].roomId).name) + "</span></td><td>" + esc(fmtLong(c.date)) + "</td><td>" + esc(s.start + "–" + s.end) + "</td><td>" +
          c.items.map(function (r) {
            return '<div class="row" style="margin:2px 0">' + esc(teacherName(r.teacherId)) + (r.className ? " · " + esc(r.className) : "") + " · " + esc(topicOf(r)) +
              ((adminUnlocked || r.teacherId === currentTeacher) ? ' <button class="danger" data-del="' + r.id + '">Supprimer</button>' : "") + "</div>";
          }).join("") + "</td></tr>";
      });
      html += "</tbody></table>";
    }
    var v = $("#view-conflicts"); v.innerHTML = html;
    $all("[data-del]", v).forEach(function (b) {
      b.onclick = function () { if (confirm("Supprimer cette réservation ?")) removeRes([b.dataset.del]); };
    });
  }

  /* ---------------- RÉSERVATIONS (liste) ---------------- */
  var resFilter = { teacher: "", room: "", from: "", to: "", q: "" };
  function renderReservations() {
    var v = $("#view-reservations");
    if (!v.dataset.ready) {
      resFilter.teacher = currentTeacher; resFilter.from = todayIso();
    }
    var list = activeRes().filter(function (r) {
      if (resFilter.teacher && r.teacherId !== resFilter.teacher) return false;
      if (resFilter.room && r.roomId !== resFilter.room) return false;
      if (resFilter.from && r.date < resFilter.from) return false;
      if (resFilter.to && r.date > resFilter.to) return false;
      if (resFilter.q) {
        if (hay(r).indexOf(fold(resFilter.q)) < 0) return false;
      }
      return true;
    }).sort(sortRes);
    var conf = conflictIds();
    var html = "<h2>Réservations</h2>" +
      '<div class="row"><select id="rf-teacher"><option value="">Tous les professeurs</option>' +
      S.teachers.map(function (t) { return '<option value="' + t.id + '"' + (t.id === resFilter.teacher ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select>" +
      '<select id="rf-room"><option value="">Toutes les salles</option>' +
      S.rooms.concat([COURS]).map(function (r) { return '<option value="' + r.id + '"' + (r.id === resFilter.room ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("") + "</select>" +
      'du <input type="date" id="rf-from" value="' + resFilter.from + '"> au <input type="date" id="rf-to" value="' + resFilter.to + '">' +
      '<input id="rf-q" placeholder="Rechercher (classe, activité…)" value="' + esc(resFilter.q) + '">' +
      '<span class="muted">' + list.length + " résultat(s)</span>" +
      '<span style="margin-left:auto"></span><button id="rf-csv">Exporter CSV</button><button class="primary" id="rf-new">+ Nouvelle réservation</button></div>';
    if (!list.length) html += '<div class="card empty">Aucune réservation pour ces critères.</div>';
    else {
      html += '<table class="data"><thead><tr><th>Date</th><th>Créneau</th><th>Salle</th><th>Professeur</th><th>Classe</th><th>Activité</th><th>Remarque</th><th></th></tr></thead><tbody>';
      list.forEach(function (r) {
        var s = slotById(r.slotId) || {}, room = roomOf(r.roomId);
        var can = adminUnlocked || r.teacherId === currentTeacher;
        html += "<tr><td>" + esc(fmtLong(r.date)) + (conf[r.id] ? ' <span class="pill red">conflit</span>' : "") + "</td><td>" + esc(s.start + "–" + s.end) + "</td><td>" +
          esc(room.icon + " " + room.name) + "</td><td>" + esc(teacherName(r.teacherId)) + "</td><td>" + esc(r.className || "") + "</td><td>" +
          esc(topicOf(r)) + " " + fileLink(r.file, "Fiche") + "</td><td>" + esc(r.note || "") + '</td><td class="narrow">' +
          (can ? '<button data-edit="' + r.id + '">Modifier</button> <button class="danger" data-del="' + r.id + '">Annuler</button>' : "") + "</td></tr>";
      });
      html += "</tbody></table>";
    }
    v.innerHTML = html; v.dataset.ready = "1";
    var bind = function (id, key) { $("#" + id).onchange = function () { resFilter[key] = this.value; renderReservations(); }; };
    bind("rf-teacher", "teacher"); bind("rf-room", "room"); bind("rf-from", "from"); bind("rf-to", "to");
    $("#rf-q").oninput = function () { resFilter.q = this.value; clearTimeout(this._t); var el = this; this._t = setTimeout(function () { renderReservations(); var q = $("#rf-q"); q.focus(); q.setSelectionRange(el.value.length, el.value.length); }, 250); };
    $("#rf-new").onclick = function () { openReservationForm(); };
    $("#rf-csv").onclick = function () { exportCsv(list); };
    $all("[data-edit]", v).forEach(function (b) { b.onclick = function () { openReservationForm(byId(S.reservations, b.dataset.edit)); }; });
    $all("[data-del]", v).forEach(function (b) { b.onclick = function () { if (confirm("Annuler cette réservation ?")) removeRes([b.dataset.del]); }; });
  }

  function exportCsv(list) {
    var rows = [["Date", "Début", "Fin", "Salle", "Professeur", "Classe", "Activité", "Remarque"]];
    list.forEach(function (r) {
      var s = slotById(r.slotId) || {};
      rows.push([r.date, s.start, s.end, roomOf(r.roomId).name, teacherName(r.teacherId), r.className || "", topicOf(r), r.note || ""]);
    });
    var csv = "﻿" + rows.map(function (row) { return row.map(function (c) { return '"' + String(c == null ? "" : c).replace(/^([=+@-])/, "'$1").replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n");
    download("reservations-salles-tp.csv", csv, "text/csv");
  }
  function download(name, content, type) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: type }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------------- LES SALLES ---------------- */
  function renderRooms() {
    var tIso = todayIso(), from = iso(monday(new Date())), to = iso(addDays(monday(new Date()), 5));
    var html = "<h2>Les salles de TP</h2><p class='muted'>" + S.rooms.length + " laboratoires · occupation calculée sur la semaine en cours.</p><div class='cards'>";
    S.rooms.forEach(function (room) {
      var weekRes = activeRes().filter(function (r) { return r.roomId === room.id && r.date >= from && r.date <= to; });
      var capacity = 0;
      for (var i = 0; i < 6; i++) {
        var d = iso(addDays(parse(from), i));
        if (holidayOn(d)) continue;
        S.slots.forEach(function (s) { if (!slotDisabled(d, s)) capacity++; });
      }
      var busy = {}; weekRes.forEach(function (r) { busy[r.date + r.slotId] = true; });
      var usedN = Object.keys(busy).length, rate = capacity ? Math.min(100, Math.round(100 * usedN / capacity)) : 0;
      var next = activeRes().filter(function (r) { return r.roomId === room.id && r.date >= tIso; }).sort(sortRes)[0];
      html += '<div class="card room-card" style="border-top: 4px solid ' + esc(room.color) + '"><h4><span style="color:' + esc(room.color) + '">' + esc(room.icon) + "</span>" + esc(room.name) + "</h4>" +
        '<div class="muted" style="font-size:13px">Capacité : ' + esc(room.capacity || "—") + " élèves</div>" +
        '<p style="font-size:13px">' + esc(room.equipment || "") + "</p>" +
        '<div style="font-size:13px">Occupation cette semaine : <b>' + rate + "%</b> (" + usedN + "/" + capacity + ')</div><div class="bar"><i style="width:' + rate + "%;background:" + esc(room.color) + '"></i></div>' +
        '<p style="font-size:13px">Prochaine séance : ' + (next ? "<b>" + esc(fmtLong(next.date) + " " + (slotById(next.slotId) || {}).start) + "</b> · " + esc(teacherName(next.teacherId)) : "aucune") + "</p>" +
        '<div class="row" style="margin-top:8px"><button data-plan="' + room.id + '">Voir le planning</button><button class="primary" data-book="' + room.id + '">Réserver</button></div></div>';
    });
    html += "</div>";
    var v = $("#view-rooms"); v.innerHTML = html;
    $all("[data-plan]", v).forEach(function (b) { b.onclick = function () { $("#room-filter").value = b.dataset.plan; showView("planning"); }; });
    $all("[data-book]", v).forEach(function (b) { b.onclick = function () { openReservationForm({ roomId: b.dataset.book }); }; });
  }

  /* ---------------- ACTIVITÉS EXPÉRIMENTALES : fiches PDF par filière et par semaine ---------------- */
  var actFilter = { level: "", week: "", q: "" };
  function ficheWeeks(f) { return Array.from({ length: f.weekCount || 1 }, function (_, i) { return iso(addDays(monday(parse(f.weekStart)), 7 * i)); }); }
  function renderActivities() {
    var wk = actFilter.week ? iso(monday(parse(actFilter.week))) : "";
    var list = S.fiches.filter(function (f) {
      return (!actFilter.level || f.levels.indexOf(actFilter.level) >= 0) && (!wk || ficheWeeks(f).indexOf(wk) >= 0) && (!actFilter.q || fold(f.title).indexOf(fold(actFilter.q)) >= 0);
    }).sort(function (a, b) { return a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : a.title.localeCompare(b.title); });
    var html = "<h2>Activités expérimentales</h2><div class='row'><button data-lv=''" + (actFilter.level ? "" : ' class="primary"') + ">Toutes les filières (" + S.fiches.length + ")</button>" +
      LEVELS.map(function (l) {
        var n = S.fiches.filter(function (f) { return f.levels.indexOf(l[0]) >= 0; }).length;
        return '<button data-lv="' + l[0] + '"' + (actFilter.level === l[0] ? ' class="primary"' : "") + ">" + l[1] + " (" + n + ")</button>";
      }).join("") + '</div><div class="row">Semaine du <input type="date" id="af-week" value="' + esc(actFilter.week) + '"><input id="af-q" placeholder="Rechercher…" value="' + esc(actFilter.q) + '"><span class="muted">' + list.length + ' fiche(s)</span>' +
      '<button class="primary" id="af-add" style="margin-left:auto">+ Déposer une fiche PDF</button></div>';
    html += list.length ? '<div class="cards">' + list.map(function (f) {
      return '<div class="card"><div class="row" style="margin:0 0 6px">' + f.levels.map(function (l) { return '<span class="pill">' + esc(levelName(l)) + "</span>"; }).join("") + "</div><b>" + esc(f.title) + "</b>" +
        '<div class="muted" style="font-size:13px;margin:4px 0 8px">' + (f.weekCount > 1 ? f.weekCount + " semaines à partir du " : "Semaine du ") + esc(fmtLong(f.weekStart)) + " · " + fileSize(f.file.size || 0) + "</div>" +
        '<div class="row" style="margin:0">' + fileLink(f.file, "Télécharger le PDF") + '<button data-book="' + esc(f.id) + '">Réserver pour ce TP</button>' +
        (adminUnlocked ? '<button class="danger" data-fd="' + esc(f.id) + '">Supprimer</button>' : "") + "</div></div>";
    }).join("") + "</div>" : '<div class="card empty">Aucune fiche pour ces critères.</div>';
    var v = $("#view-activities"); v.innerHTML = html;
    $all("[data-lv]", v).forEach(function (b) { b.onclick = function () { actFilter.level = b.dataset.lv; renderActivities(); }; });
    $("#af-week").onchange = function () { actFilter.week = this.value; renderActivities(); };
    $("#af-q").onchange = function () { actFilter.q = this.value; renderActivities(); };
    $("#af-add").onclick = openFicheForm;
    $all("[data-book]", v).forEach(function (b) { b.onclick = function () { openReservationForm({ topic: byId(S.fiches, b.dataset.book).title }); }; });
    $all("[data-fd]", v).forEach(function (b) {
      b.onclick = function () {
        if (!confirm("Retirer cette fiche de la liste ?")) return;
        S.fiches = S.fiches.filter(function (f) { return f.id !== b.dataset.fd; });
        saved(persistConfig(), "Fiche retirée"); renderActivities();
      };
    });
  }
  function openFicheForm() {
    if (needKey(openFicheForm)) return;
    openModal('<h3>Déposer une fiche de TP</h3><label class="field"><span>Fichier PDF * (20 Mo max.)</span><input type="file" name="pdf" accept=".pdf,application/pdf" required></label>' +
      '<label class="field"><span>Titre (nom du fichier si vide)</span><input name="title"></label>' +
      '<div class="field"><span>Filières concernées *</span><div class="row" style="margin:0">' + LEVELS.map(function (l) { return '<label class="check"><input type="checkbox" name="lv" value="' + l[0] + '"> ' + l[1] + "</label>"; }).join("") + "</div></div>" +
      '<div class="grid2"><label class="field"><span>Semaine du *</span><input type="date" name="week" required value="' + iso(weekStart) + '"></label>' +
      '<label class="field"><span>Durée</span><select name="n"><option value="1">1 semaine</option><option value="2" selected>2 semaines</option></select></label></div>' +
      '<div class="modal-actions"><button value="cancel" formnovalidate>Annuler</button><button class="primary" value="ok">Déposer</button></div>', function (val, form) {
      var f = form.elements, pdf = f.pdf.files[0], btn = form.querySelector('[value="ok"]');
      var levels = $all('[name="lv"]:checked', form).map(function (x) { return x.value; });
      var err = !levels.length ? "Choisissez au moins une filière." : pdfError(pdf);
      if (err) { toast(err, true); return false; }
      var fiche = { id: uid("f"), title: f.title.value.trim() || pdf.name.replace(/\.pdf$/i, ""), levels: levels, weekStart: iso(monday(parse(f.week.value))), weekCount: +f.n.value };
      btn.disabled = true; btn.textContent = "Envoi…";
      Store.uploadFile(pdf, "fiches").then(function (file) {
        fiche.file = file; S.fiches.push(fiche); $("#modal").close(); render();
        return saved(persistConfig(), "Fiche publiée");
      }).catch(function (e) { btn.disabled = false; btn.textContent = "Réessayer"; toast("Fiche non envoyée : " + e.message, true); });
      return false;
    });
  }

  /* ---------------- RÉPARTITION (enseignants ↔ classes) ---------------- */
  function renderTeachers() {
    var html = "<h2>Liste de répartition</h2><p class='muted'>" + S.teachers.length + " professeurs · " + S.attributions.length + " attributions. Cliquez un nom pour afficher son planning.</p>";
    html += '<table class="data"><thead><tr><th>Professeur</th><th>Matière</th><th>Classes attribuées</th><th>Réservations à venir</th><th></th></tr></thead><tbody>';
    var tIso = todayIso();
    S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (t) {
      var cls = S.attributions.filter(function (a) { return a.teacherId === t.id; });
      var n = activeRes().filter(function (r) { return r.teacherId === t.id && r.date >= tIso; }).length;
      html += "<tr><td><b>" + esc(t.name) + "</b>" + (t.id === currentTeacher ? ' <span class="pill green">vous</span>' : "") + "</td><td>" + esc(t.subject || "") + "</td><td>" +
        (cls.length ? cls.map(function (a) { return '<span class="pill">' + esc(a.className) + (a.subject ? " · " + esc(a.subject) : "") + "</span>"; }).join(" ") : '<span class="muted">—</span>') +
        "</td><td>" + n + '</td><td class="narrow"><button data-me="' + t.id + '">Voir son planning</button></td></tr>';
    });
    html += "</tbody></table>";
    var v = $("#view-teachers"); v.innerHTML = html;
    $all("[data-me]", v).forEach(function (b) {
      b.onclick = function () { setTeacher(b.dataset.me); $("#mine-only").checked = true; showView("planning"); };
    });
  }

  /* ---------------- GESTION ---------------- */
  var EDITORS = {
    teachers: { title: "Professeurs", cols: [{ f: "name", l: "Nom" }, { f: "subject", l: "Matière" }], blank: function () { return { id: uid("t"), name: "Nouveau professeur", subject: "Physique-Chimie" }; } },
    attributions: { title: "Attributions (professeur → classe)", cols: [{ f: "teacherId", l: "Professeur", t: "teacher" }, { f: "className", l: "Classe" }, { f: "subject", l: "Matière" }], blank: function () { return { id: uid("at"), teacherId: (S.teachers[0] || {}).id, className: "", subject: "" }; } },
    rooms: { title: "Salles", cols: [{ f: "icon", l: "Icône", w: 60 }, { f: "name", l: "Nom" }, { f: "color", l: "Couleur", t: "color", w: 70 }, { f: "capacity", l: "Capacité", t: "number", w: 90 }, { f: "equipment", l: "Équipement" }], blank: function () { return { id: uid("room"), icon: "▣", name: "Nouvelle salle", color: "#64748b", capacity: 24, equipment: "" }; } },
    slots: { title: "Créneaux horaires", cols: [{ f: "label", l: "Libellé", w: 90 }, { f: "start", l: "Début", t: "time" }, { f: "end", l: "Fin", t: "time" }], blank: function () { return { id: uid("s"), label: "Nouveau", start: "12:30", end: "13:30" }; } },
    holidays: { title: "Vacances et jours fériés", cols: [{ f: "label", l: "Libellé" }, { f: "start", l: "Du", t: "date" }, { f: "end", l: "Au", t: "date" }, { f: "tentative", l: "À confirmer (reste ouvert)", t: "bool", w: 120 }], blank: function () { return { id: uid("h"), label: "Nouveau congé", start: todayIso(), end: todayIso() }; } },
  };
  var adminTab = "teachers";

  function renderAdmin() {
    var v = $("#view-admin");
    if (!Store.canWrite()) {
      v.innerHTML = '<h2>Gestion</h2><div class="card" style="max-width:480px"><p>La gestion nécessite la clé d\'accès enseignant.</p><button class="primary" id="ad-key">🔑 Saisir la clé</button></div>';
      $("#ad-key").onclick = function () { openKeyForm(renderAdmin); };
      return;
    }
    if (!adminUnlocked) {
      v.innerHTML = '<h2>Gestion</h2><div class="card" style="max-width:420px"><p>Espace réservé à l\'administration de la plateforme.</p>' +
        '<div class="row"><input type="password" id="pin" placeholder="Code de gestion" autocomplete="off"><button class="primary" id="unlock">Déverrouiller</button></div>' +
        '<p class="muted" style="font-size:12px">Code initial : voir le README. Changez-le dans Paramètres après la première connexion.</p></div>';
      var go = function () {
        if ($("#pin").value === String(S.settings.adminPin)) { adminUnlocked = true; sessionStorage.setItem("salles-tp-admin", "1"); renderAdmin(); }
        else toast("Code incorrect");
      };
      $("#unlock").onclick = go; $("#pin").onkeydown = function (e) { if (e.key === "Enter") go(); };
      return;
    }
    var tabs = Object.keys(EDITORS).concat(SHARED ? ["access"] : [], ["settings", "data"]);
    var names = { settings: "Paramètres", data: "Données", access: "Accès et partage" };
    var html = '<h2>Gestion' +  ' <button id="lock" style="font-size:13px;margin-left:8px">Verrouiller</button>'  + '</h2><div class="row">' +
      tabs.map(function (k) { return '<button data-at="' + k + '"' + (k === adminTab ? ' class="primary"' : "") + ">" + esc(names[k] || EDITORS[k].title) + "</button>"; }).join("") + "</div>";
    if (adminTab === "access") html += accessHtml();
    else if (EDITORS[adminTab]) html += editorHtml(adminTab);
    else if (adminTab === "settings") html += settingsHtml();
    else html += dataHtml();
    v.innerHTML = html;
    $("#lock").onclick = function () { adminUnlocked = false; sessionStorage.removeItem("salles-tp-admin"); renderAdmin(); };
    $all("[data-at]", v).forEach(function (b) { b.onclick = function () { adminTab = b.dataset.at; renderAdmin(); }; });
    if (adminTab === "access") bindAccess();
    else if (EDITORS[adminTab]) bindEditor(adminTab);
    else if (adminTab === "settings") bindSettings();
    else bindData();
  }

  function siteUrl() { return location.origin + location.pathname; }
  function accessHtml() {
    return '<div class="card" style="max-width:640px"><h3 style="margin-top:0">Lien public (consultation)</h3>' +
      '<p class="muted">Tout le monde peut voir le planning, sans compte.</p><div class="row"><code>' + esc(siteUrl()) + '</code><button id="ac-pub">Copier</button></div>' +
      '<h3>Lien enseignant (réservation)</h3><p class="muted">Ce lien contient la clé : le collègue l\'ouvre une fois et peut réserver. ' +
      "À envoyer en privé seulement. Toute personne qui le possède peut modifier le planning.</p>" +
      '<div class="row"><button class="primary" id="ac-key">Copier le lien enseignant</button></div>' +
      '<h3>Clé divulguée ?</h3><p class="muted">Supprimez-la dans GitHub (Settings → Developer settings → Fine-grained tokens), créez-en une autre, puis renvoyez le lien. ' +
      "Chaque modification reste dans l'historique de la branche de données : on peut revenir en arrière.</p></div>";
  }
  function bindAccess() {
    var copy = function (txt) { navigator.clipboard.writeText(txt).then(function () { toast("Lien copié"); }, function () { prompt("Copiez ce lien :", txt); }); };
    $("#ac-pub").onclick = function () { copy(siteUrl()); };
    $("#ac-key").onclick = function () { copy(siteUrl() + "#cle=" + encodeURIComponent(Store.key())); };
  }

  function editorHtml(key) {
    var ed = EDITORS[key], list = S[key];
    var html = '<div class="row"><b>' + esc(ed.title) + "</b><span class='muted'>" + list.length + " élément(s) · les modifications sont enregistrées automatiquement</span>" +
      '<button class="primary" id="ed-add" style="margin-left:auto">+ Ajouter</button></div>';
    if (key === "attributions") html += '<div class="row"><span class="muted">Import rapide : une ligne par attribution « Nom du professeur ; Classe ; Matière »</span></div>' +
      '<div class="row"><textarea id="bulk" rows="3" style="flex:1" placeholder="KARAMI Mohamed ; TCS1 ; Physique-Chimie"></textarea><button id="bulk-go">Importer</button></div>';
    html += '<table class="data"><thead><tr>' + ed.cols.map(function (c) { return "<th" + (c.w ? ' style="width:' + c.w + 'px"' : "") + ">" + esc(c.l) + "</th>"; }).join("") + "<th></th></tr></thead><tbody>";
    list.forEach(function (item, i) {
      html += "<tr>" + ed.cols.map(function (c) {
        var val = item[c.f] == null ? "" : item[c.f], inp;
        if (c.t === "teacher") inp = '<select data-i="' + i + '" data-f="' + c.f + '">' + S.teachers.map(function (t) { return '<option value="' + t.id + '"' + (t.id === val ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select>";
        else if (c.t === "room") inp = '<select data-i="' + i + '" data-f="' + c.f + '"><option value="">—</option>' + S.rooms.map(function (r) { return '<option value="' + r.id + '"' + (r.id === val ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("") + "</select>";
        else if (c.t === "bool") inp = '<input type="checkbox" data-i="' + i + '" data-f="' + c.f + '"' + (val ? " checked" : "") + ">";
        else inp = '<input type="' + (c.t || "text") + '" data-i="' + i + '" data-f="' + c.f + '" value="' + esc(val) + '">';
        return "<td>" + inp + "</td>";
      }).join("") + '<td class="narrow"><button class="danger" data-rm="' + i + '">Supprimer</button></td></tr>';
    });
    return html + "</tbody></table>";
  }
  function bindEditor(key) {
    var ed = EDITORS[key], v = $("#view-admin");
    $all("[data-f]", v).forEach(function (inp) {
      inp.onchange = function () {
        var item = S[key][+inp.dataset.i], col = ed.cols.filter(function (c) { return c.f === inp.dataset.f; })[0];
        item[inp.dataset.f] = col.t === "bool" ? inp.checked : col.t === "number" ? Number(inp.value) : inp.value;
        saved(persistConfig(), "Enregistré"); afterConfigChange();
      };
    });
    $all("[data-rm]", v).forEach(function (b) {
      b.onclick = function () {
        var item = S[key][+b.dataset.rm];
        var used = (key === "teachers" && S.reservations.some(function (r) { return r.teacherId === item.id; })) ||
          (key === "rooms" && S.reservations.some(function (r) { return r.roomId === item.id; })) ||
          (key === "slots" && S.reservations.some(function (r) { return r.slotId === item.id; }));
        if (used) return toast("Impossible : des réservations utilisent cet élément.");
        if (!confirm("Supprimer cet élément ?")) return;
        S[key].splice(+b.dataset.rm, 1); saved(persistConfig()); afterConfigChange(); renderAdmin();
      };
    });
    $("#ed-add").onclick = function () { S[key].push(ed.blank()); saved(persistConfig()); afterConfigChange(); renderAdmin(); };
    var bulk = $("#bulk-go");
    if (bulk) bulk.onclick = function () {
      var added = 0, unknown = [];
      $("#bulk").value.split(/\n/).forEach(function (line) {
        var p = line.split(/[;\t]/).map(function (x) { return x.trim(); });
        if (!p[0] || !p[1]) return;
        var t = S.teachers.filter(function (t) { return t.name.toLowerCase() === p[0].toLowerCase(); })[0];
        if (!t) { unknown.push(p[0]); return; }
        S.attributions.push({ id: uid("at"), teacherId: t.id, className: p[1], subject: p[2] || "" }); added++;
      });
      afterConfigChange(); renderAdmin();
      saved(persistConfig(), added + " attribution(s) importée(s)" + (unknown.length ? " · inconnus : " + unknown.join(", ") : ""));
    };
  }

  function settingsHtml() {
    var s = S.settings;
    return '<div class="card" style="max-width:560px">' +
      '<label class="field"><span>Établissement</span><input id="st-school" value="' + esc(s.schoolName) + '"></label>' +
      '<div class="grid2"><label class="field"><span>Année scolaire</span><input id="st-year" value="' + esc(s.year) + '"></label>' +
       '<label class="field"><span>Code de gestion (évite les erreurs, n\'est pas secret)</span><input id="st-pin" value="' + esc(s.adminPin) + '"></label>'  + '</div>' +
      '<div class="grid2"><label class="field"><span>Début de l\'année</span><input type="date" id="st-start" value="' + s.yearStart + '"></label>' +
      '<label class="field"><span>Fin de l\'année</span><input type="date" id="st-end" value="' + s.yearEnd + '"></label></div>' +
      '<label class="check" style="margin:8px 0"><input type="checkbox" id="st-sat"' + (s.saturdayAfternoon ? " checked" : "") + "> Ouvrir le samedi après-midi</label>" +
      '<div class="modal-actions"><button class="primary" id="st-save">Enregistrer</button></div></div>' +
      '<p class="muted">Mode de stockage : <b>' + (SHARED ? "partagé (GitHub)" : "local (ce navigateur uniquement)") + "</b></p>";
  }
  function bindSettings() {
    $("#st-save").onclick = function () {
      Object.assign(S.settings, {
        schoolName: $("#st-school").value, year: $("#st-year").value, adminPin: $("#st-pin").value || S.settings.adminPin,
        yearStart: $("#st-start").value, yearEnd: $("#st-end").value, saturdayAfternoon: $("#st-sat").checked
      });
      saved(persistConfig(), "Paramètres enregistrés"); afterConfigChange();
    };
  }

  function dataHtml() {
    return '<div class="card" style="max-width:640px"><h3 style="margin-top:0">Sauvegarde</h3>' +
      '<p class="muted">Téléchargez régulièrement une sauvegarde complète (salles, professeurs, réservations…).</p>' +
      '<div class="row"><button id="dt-export">Télécharger la sauvegarde (JSON)</button><button id="dt-csv">Exporter toutes les réservations (CSV)</button></div>' +
      '<h3>Restaurer</h3><div class="row"><input type="file" id="dt-file" accept=".json,application/json"><button id="dt-import">Importer</button></div>' +
      '<h3>Nettoyage</h3><div class="row"><button class="danger" id="dt-past">Supprimer les réservations passées</button>' +
      '<button class="danger" id="dt-reset">Réinitialiser toute la plateforme</button></div></div>';
  }
  function bindData() {
    $("#dt-export").onclick = function () { download("salles-tp-sauvegarde-" + todayIso() + ".json", JSON.stringify(S, null, 2), "application/json"); };
    $("#dt-csv").onclick = function () { exportCsv(activeRes().sort(sortRes)); };
    $("#dt-import").onclick = function () {
      var file = $("#dt-file").files[0]; if (!file) return toast("Choisissez un fichier");
      file.text().then(function (txt) {
        var data = JSON.parse(txt);
        if (!data.rooms || !data.slots || !data.reservations) throw new Error("fichier non reconnu");
        if (!confirm("Remplacer toutes les données par celles du fichier ?")) return;
        S = data; return Store.saveAll(S).then(function () { afterConfigChange(); toast("Données restaurées"); });
      }).catch(function (e) { toast("Import impossible : " + e.message); });
    };
    $("#dt-past").onclick = function () {
      var ids = S.reservations.filter(function (r) { return r.date < todayIso(); }).map(function (r) { return r.id; });
      if (!ids.length) return toast("Aucune réservation passée");
      if (confirm("Supprimer définitivement " + ids.length + " réservation(s) passée(s) ?")) removeRes(ids);
    };
    $("#dt-reset").onclick = function () {
      if (!confirm("Tout effacer et revenir aux données initiales ? Cette action est définitive.")) return;
      S = JSON.parse(JSON.stringify(window.SEED));
      afterConfigChange(); saved(Store.saveAll(S), "Plateforme réinitialisée");
    };
  }

  function afterConfigChange() { fillTeacherSelect(); fillFilters(); render(); }

  /* ---------------- démarrage ---------------- */
  function goWeek(d) {
    var m = monday(d);
    var min = monday(parse(S.settings.yearStart)), max = monday(parse(S.settings.yearEnd));
    if (m < min) m = min; if (m > max) m = max;
    weekStart = m; renderPlanning();
  }
  function initialWeek() {
    var t = todayIso();
    var d = t < S.settings.yearStart ? parse(S.settings.yearStart) : t > S.settings.yearEnd ? parse(S.settings.yearEnd) : new Date();
    if (d.getDay() === 0) d = addDays(d, 1); // le dimanche, afficher la semaine suivante
    return d;
  }

  function bind() {
    $all(".tabs button").forEach(function (b) { b.onclick = function () { showView(b.dataset.view); }; });
    $("#teacher-select").onchange = function () { setTeacher(this.value); };
    $("#prev-week").onclick = function () { goWeek(addDays(weekStart, -7)); };
    $("#next-week").onclick = function () { goWeek(addDays(weekStart, 7)); };
    $("#today-week").onclick = function () { goWeek(initialWeek()); };
    $("#goto-date").onchange = function () { if (this.value) goWeek(parse(this.value)); };
    $("#room-filter").onchange = renderPlanning;
    $("#mine-only").onchange = renderPlanning;
    $("#search").oninput = renderPlanning;
    $("#holiday-jump").onchange = function () { if (this.value) goWeek(parse(this.value)); this.value = ""; };
    $("#new-res").onclick = function () { openReservationForm({ date: iso(weekStart) < todayIso() && todayIso() <= iso(addDays(weekStart, 5)) ? todayIso() : iso(weekStart) }); };
    $("#access").onclick = function () { openKeyForm(); };
    $("#print-week").onclick = function () { openPrint(); };
    $("#week-grid").addEventListener("click", onGridClick);
    document.addEventListener("keydown", function (e) {
      if ($("#modal").open || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (!$("#view-planning").classList.contains("active")) return;
      if (e.key === "ArrowLeft") goWeek(addDays(weekStart, -7));
      if (e.key === "ArrowRight") goWeek(addDays(weekStart, 7));
    });
  }

  /* force : après une écriture refusée ou l'activation de la clé. */
  function refreshFromStore(force) {
    var busy = function () { return $("#modal").open || ($("main").contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)); };
    if (!force && (document.hidden || busy())) return Promise.resolve();
    var w = Store.writes;
    return Store.load().then(function (data) {
      if (!force && (w !== Store.writes || busy())) return; // lecture périmée ou saisie en cours
      if (JSON.stringify(data) === JSON.stringify(S)) return;
      S = data; afterConfigChange();
    }).catch(function (e) { if (e.code === 401) { Store.setKey(""); renderAccess(); toast(e.message, true); } });
  }

  function start() {
    return Store.load().catch(function (e) {
      if (e.code !== 401) throw e;
      Store.setKey(""); setTimeout(function () { toast(e.message, true); }, 0); // clé expirée : la consultation reste possible
      return Store.load();
    }).then(function (data) {
      S = data; S.fiches = S.fiches || [];
      bind(); renderAccess();
      fillTeacherSelect(); fillFilters();
      weekStart = monday(initialWeek());
      var h = location.hash.replace("#", "");
      showView(EDITORS[h] || !h || !$("#view-" + h) ? "planning" : h);
      if (SHARED) {
        setInterval(function () { refreshFromStore(); }, 30000);
        document.addEventListener("visibilitychange", function () { refreshFromStore(); });
        window.addEventListener("beforeunload", function (e) { if (Store.pending()) e.preventDefault(); });
      } else window.addEventListener("storage", function () { refreshFromStore(); });
      if (!currentTeacher && Store.canWrite()) toast("Choisissez votre nom en haut à droite pour réserver plus vite");
    }).catch(function (e) {
      document.body.innerHTML = '<div class="card" style="margin:40px auto;max-width:520px"><h3>Impossible de charger les données</h3><p>' + esc(e.message) + "</p></div>";
    });
  }

  /* Lien enseignant : …/#cle=XXXX. La clé est retirée aussitôt de la barre d'adresse. */
  var linkKey = /^#cle=(.+)$/.exec(location.hash);
  if (linkKey) history.replaceState(null, "", location.pathname + location.search);
  start().then(function () {
    if (linkKey && SHARED && S) activateKey(decodeURIComponent(linkKey[1])).catch(function (e) { toast(e.message, true); });
  });
})();
