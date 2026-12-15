/* Plateforme de gestion des salles de TP — logique de l'application. */
(function () {
  "use strict";

  var S = null;                      // état complet (settings, rooms, slots, teachers…)
  var weekStart = null;              // lundi de la semaine affichée (Date)
  var currentTeacher = localStorage.getItem("salles-tp-teacher") || "";
  var adminUnlocked = sessionStorage.getItem("salles-tp-admin") === "1";
  var AUTH = !!(window.Auth && Auth.enabled);   // mode connecté (Supabase)
  var member = null;                             // { email, teacher_id, is_admin }
  if (AUTH) adminUnlocked = false;
  var DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  var MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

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
  function teacherName(id) { var t = byId(S.teachers, id); return t ? t.name : "?"; }
  function shortName(id) {
    var n = teacherName(id).split(/\s+/);
    var up = n.filter(function (w) { return w.length > 1 && w === w.toUpperCase(); });
    return (up.length ? up.join(" ") : n[n.length - 1]);
  }
  function slotById(id) { return byId(S.slots, id); }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }
  function holidayOn(dateIso) {
    for (var i = 0; i < S.holidays.length; i++) {
      var h = S.holidays[i];
      if (dateIso >= h.start && dateIso <= (h.end || h.start)) return h;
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
  function persistConfig() { return Store.saveConfig(S).catch(onErr); }
  function persistRes(r) { return Store.upsertReservation(S, r).catch(onErr); }
  function persistDelete(id) { return Store.deleteReservation(S, id).catch(onErr); }
  function onErr(e) { console.error(e); toast("Erreur d'enregistrement : " + e.message); }

  /* ---------------- chevauchements ---------------- */
  function computeConflicts() {
    var groups = {}, out = [];
    activeRes().forEach(function (r) {
      ["room:" + r.roomId, "teacher:" + r.teacherId, r.className ? "class:" + r.className.trim().toLowerCase() : null]
        .forEach(function (k) {
          if (!k) return;
          var key = r.date + "|" + r.slotId + "|" + k;
          (groups[key] = groups[key] || []).push(r);
        });
    });
    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      if (g.length > 1) {
        var kind = key.split("|")[2].split(":")[0];
        out.push({ kind: kind, date: g[0].date, slotId: g[0].slotId, items: g });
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
    var msgs = [];
    activeRes().forEach(function (r) {
      if (r.id === ignoreId || r.date !== cand.date || r.slotId !== cand.slotId) return;
      if (r.roomId === cand.roomId) msgs.push("La salle " + byId(S.rooms, r.roomId).name + " est déjà prise par " + teacherName(r.teacherId) + (r.className ? " (" + r.className + ")" : ""));
      else if (r.teacherId === cand.teacherId) msgs.push(teacherName(r.teacherId) + " a déjà une réservation en " + byId(S.rooms, r.roomId).name);
      else if (cand.className && r.className && r.className.trim().toLowerCase() === cand.className.trim().toLowerCase())
        msgs.push("La classe " + r.className + " est déjà en " + byId(S.rooms, r.roomId).name + " avec " + teacherName(r.teacherId));
    });
    return msgs;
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
    var n = computeConflicts().length, b = $("#conflict-badge");
    b.hidden = n === 0; b.textContent = n;
    ({ planning: renderPlanning, conflicts: renderConflicts, reservations: renderReservations, rooms: renderRooms,
      activities: renderActivities, teachers: renderTeachers, admin: renderAdmin })[name]();
  }

  function fillTeacherSelect() {
    var sel = $("#teacher-select");
    sel.innerHTML = '<option value="">— Choisir —</option>' + S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
      .map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + "</option>"; }).join("");
    if (!byId(S.teachers, currentTeacher)) currentTeacher = "";
    sel.value = currentTeacher;
    sel.disabled = AUTH && !adminUnlocked;
    sel.title = sel.disabled ? "Lié à votre compte (modifiable par l'administrateur)" : "";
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
  function renderPlanning() {
    var grid = $("#week-grid");
    var roomFilter = $("#room-filter").value;
    var mineOnly = $("#mine-only").checked && currentTeacher;
    var rooms = roomFilter ? S.rooms.filter(function (r) { return r.id === roomFilter; }) : S.rooms;
    var slots = S.slots.slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; });
    var days = DAYS.map(function (n, i) { return iso(addDays(weekStart, i)); });
    var tIso = todayIso();
    var conflicts = conflictIds();

    // Index des réservations de la semaine
    var idx = {}, weekCount = 0;
    activeRes().forEach(function (r) {
      if (r.date < days[0] || r.date > days[5]) return;
      weekCount++;
      var k = r.date + "|" + r.slotId + "|" + r.roomId;
      (idx[k] = idx[k] || []).push(r);
    });

    // Gabarit : 2 colonnes d'étiquettes + 6 jours ; 1 ligne d'en-tête + salles × créneaux
    grid.style.gridTemplateColumns = "minmax(90px, 9%) 52px repeat(6, minmax(0, 1fr))";
    grid.style.gridTemplateRows = "auto repeat(" + (rooms.length * slots.length) + ", minmax(0, 1fr))";

    var html = ['<div class="corner" style="grid-column: span 2">Salle / créneau</div>'];
    days.forEach(function (d) {
      var h = holidayOn(d);
      var cls = "gh" + (d === tIso ? " today" : "") + (h ? " off" : "");
      html.push('<div class="' + cls + '">' + DAYS[(parse(d).getDay() + 6) % 7] + " <small>" + fmt(d) + "</small>" +
        (h ? '<span class="hol" title="' + esc(h.label) + '">' + esc(h.label) + "</span>" : "") + "</div>");
    });

    var total = 0, used = 0;
    rooms.forEach(function (room) {
      slots.forEach(function (slot, si) {
        var first = si === 0 ? " first" : "";
        if (si === 0) {
          html.push('<div class="room-label" style="grid-row: span ' + slots.length + '; border-left: 4px solid ' + esc(room.color) + '">' +
            '<span class="ri" style="color:' + esc(room.color) + '">' + esc(room.icon) + '</span><span class="rn">' + esc(room.name) +
            '<span class="rs">Salle de TP</span></span></div>');
        }
        html.push('<div class="slot-label' + first + '" title="' + esc(slot.start + " – " + slot.end) + '">' + esc(slot.start) + "</div>");
        days.forEach(function (d) {
          var hol = holidayOn(d), dis = slotDisabled(d, slot);
          var list = idx[d + "|" + slot.id + "|" + room.id] || [];
          var cls = "cell" + first + (hol ? " holiday" : "") + (dis ? " disabled" : "") + (d < tIso ? " past" : "") + (d === tIso ? " today-col" : "");
          if (!hol && !dis) { total++; if (list.length) used++; }
          var inner = "";
          if (list.length) {
            var r = list[0];
            var mine = r.teacherId === currentTeacher;
            var act = r.activityId ? byId(S.activities, r.activityId) : null;
            var tip = teacherName(r.teacherId) + (r.className ? " · " + r.className : "") + (act ? "\n" + act.title : "") + (r.note ? "\n" + r.note : "");
            inner = '<div class="res' + (mine ? " mine" : "") + (conflicts[r.id] ? " conflict" : "") + (mineOnly && !mine ? " dim" : "") +
              '" style="--rc:' + esc(room.color) + '" title="' + esc(tip) + '">' +
              (r.className ? '<span class="rc">' + esc(r.className) + "</span>" : "") +
              '<span class="rt">' + esc(shortName(r.teacherId)) + "</span>" +
              (list.length > 1 ? '<span class="more">+' + (list.length - 1) + "</span>" : "") + "</div>";
          }
          html.push('<div class="' + cls + '" data-date="' + d + '" data-slot="' + esc(slot.id) + '" data-room="' + esc(room.id) + '"' +
            (hol ? ' title="' + esc(hol.label) + '"' : "") + ">" + inner + "</div>");
        });
      });
    });
    grid.innerHTML = html.join("");

    $("#week-label").textContent = "Semaine du " + fmt(days[0]) + " au " + fmt(days[5]) + " " + parse(days[5]).getFullYear();
    $("#week-number").textContent = "S" + weekNumber(weekStart);
    $("#goto-date").value = days[0];
    $("#stat-week").textContent = weekCount;
    $("#stat-rate").textContent = total ? Math.round(100 * used / total) + "%" : "—";
    var next = currentTeacher ? activeRes().filter(function (r) { return r.teacherId === currentTeacher && r.date >= tIso; }).sort(sortRes)[0] : null;
    $("#stat-next").innerHTML = currentTeacher
      ? (next ? "Prochaine : <b>" + esc(fmt(next.date) + " " + (slotById(next.slotId) || {}).start + " · " + byId(S.rooms, next.roomId).name) + "</b>" : "Aucune réservation à venir")
      : "Choisissez votre nom en haut à droite";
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
    var html = "<h3>Réservation" + (list.length > 1 ? "s (chevauchement !)" : "") + "</h3>";
    list.forEach(function (r) {
      var act = r.activityId ? byId(S.activities, r.activityId) : null, slot = slotById(r.slotId) || {};
      var canEdit = adminUnlocked || r.teacherId === currentTeacher;
      html += '<div class="card"><div><b>' + esc(teacherName(r.teacherId)) + "</b>" + (r.className ? " · " + esc(r.className) : "") + "</div>" +
        '<div class="muted">' + esc(fmtLong(r.date)) + " · " + esc(slot.start + " – " + slot.end) + " · " + esc(byId(S.rooms, r.roomId).name) + "</div>" +
        (act ? "<div>🧪 " + esc(act.title) + "</div>" : "") + (r.note ? "<div>📝 " + esc(r.note) + "</div>" : "") +
        (r.seriesId ? '<div class="muted">Réservation hebdomadaire</div>' : "") +
        (canEdit ? '<div class="modal-actions"><button value="edit:' + r.id + '">Modifier</button><button class="danger" value="del:' + r.id + '">Annuler cette séance</button>' +
          (r.seriesId ? '<button class="danger" value="delseries:' + r.seriesId + '">Annuler toute la série</button>' : "") + "</div>"
          : '<div class="muted" style="font-size:12px">Seul l\'enseignant concerné (ou la gestion) peut modifier.</div>') + "</div>";
    });
    html += '<div class="modal-actions"><button value="cancel">Fermer</button></div>';
    openModal(html, function (val) {
      var p = val.split(":"), op = p[0], id = p[1];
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
    S.reservations = S.reservations.filter(function (r) { return ids.indexOf(r.id) < 0; });
    ids.forEach(persistDelete);
    toast(ids.length > 1 ? ids.length + " réservations annulées" : "Réservation annulée");
    render();
  }

  function classesFor(teacherId) {
    var set = {};
    S.attributions.forEach(function (a) { if (!teacherId || a.teacherId === teacherId) set[a.className] = true; });
    return Object.keys(set).sort();
  }

  function openReservationForm(pre) {
    pre = pre || {};
    var editing = !!pre.id;
    var tId = pre.teacherId || currentTeacher;
    var opt = function (list, val, label) {
      return list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === val ? " selected" : "") + ">" + esc(label(x)) + "</option>"; }).join("");
    };
    var html = "<h3>" + (editing ? "Modifier la réservation" : "Nouvelle réservation") + "</h3>" +
      '<label class="field"><span>Professeur *</span><select name="teacherId" required' + (AUTH && !adminUnlocked ? " disabled" : "") + '><option value="">— Choisir —</option>' +
      opt(S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }), tId, function (t) { return t.name; }) + "</select></label>" +
      '<div class="grid2"><label class="field"><span>Classe</span><input name="className" list="class-list" placeholder="ex. 2BAC PC 1" value="' + esc(pre.className || "") + '">' +
      '<datalist id="class-list"></datalist></label>' +
      '<label class="field"><span>Salle *</span><select name="roomId" required>' + opt(S.rooms, pre.roomId, function (r) { return r.icon + " " + r.name; }) + "</select></label></div>" +
      '<div class="grid2"><label class="field"><span>Date *</span><input type="date" name="date" required value="' + esc(pre.date || todayIso()) + '" min="' + S.settings.yearStart + '" max="' + S.settings.yearEnd + '"></label>' +
      '<label class="field"><span>Créneau *</span><select name="slotId" required>' + opt(S.slots, pre.slotId, function (s) { return s.label + " · " + s.start + " – " + s.end; }) + "</select></label></div>" +
      '<label class="field"><span>Activité expérimentale</span><select name="activityId"><option value="">— Aucune / autre —</option>' +
      opt(S.activities, pre.activityId, function (a) { return "[" + a.level + "] " + a.title; }) + "</select></label>" +
      '<label class="field"><span>Remarque (matériel, groupe…)</span><input name="note" value="' + esc(pre.note || "") + '"></label>' +
      (editing ? "" : '<div class="grid2"><label class="check"><input type="checkbox" name="repeat"> Répéter chaque semaine</label>' +
        '<label class="field"><span>jusqu\'au</span><input type="date" name="until" value="' + S.settings.yearEnd + '"></label></div>') +
      '<div id="clash" class="alert info">Vérification de disponibilité…</div>' +
      '<div class="modal-actions"><button value="cancel" formnovalidate>Annuler</button><button class="primary" value="save">' + (editing ? "Enregistrer" : "Réserver") + "</button></div>";

    openModal(html, function (val, form) {
      var f = form.elements;
      var cand = {
        teacherId: (AUTH && !adminUnlocked) ? (editing ? pre.teacherId : currentTeacher) : f.teacherId.value, className: f.className.value.trim(), roomId: f.roomId.value,
        date: f.date.value, slotId: f.slotId.value, activityId: f.activityId.value, note: f.note.value.trim()
      };
      var err = validate(cand, pre.id);
      if (err) { showClash([err], true); return false; }
      if (editing) {
        Object.assign(pre, cand, { updatedAt: new Date().toISOString() });
        persistRes(pre); toast("Réservation modifiée");
      } else {
        var dates = [cand.date], skipped = [];
        if (f.repeat && f.repeat.checked) {
          for (var d = addDays(parse(cand.date), 7); iso(d) <= (f.until.value || S.settings.yearEnd); d = addDays(d, 7)) dates.push(iso(d));
        }
        var seriesId = dates.length > 1 ? uid("serie") : null, made = 0;
        dates.forEach(function (d, i) {
          var c = Object.assign({}, cand, { date: d });
          if (i > 0 && validate(c)) { skipped.push(fmt(d)); return; }
          var r = Object.assign(c, { id: uid("r"), status: "confirmée", createdAt: new Date().toISOString(), seriesId: seriesId });
          S.reservations.push(r); persistRes(r); made++;
        });
        if (cand.teacherId && !currentTeacher) setTeacher(cand.teacherId);
        toast(made + " réservation" + (made > 1 ? "s" : "") + " enregistrée" + (made > 1 ? "s" : "") + (skipped.length ? " · " + skipped.length + " semaine(s) ignorée(s) (vacances ou déjà pris)" : ""));
      }
      render();
    });

    var form = $("#modal-form");
    function refreshClasses() {
      $("#class-list").innerHTML = classesFor(form.elements.teacherId.value).map(function (c) { return '<option value="' + esc(c) + '">'; }).join("");
    }
    function check() {
      var f = form.elements;
      var cand = { teacherId: f.teacherId.value, className: f.className.value, roomId: f.roomId.value, date: f.date.value, slotId: f.slotId.value };
      var err = validate(cand, pre.id);
      if (err) showClash([err], true);
      else showClash([], false);
    }
    form.addEventListener("input", check);
    form.elements.teacherId.addEventListener("change", refreshClasses);
    form.elements.activityId.addEventListener("change", function () {
      var a = byId(S.activities, this.value);
      if (a && a.roomId) { form.elements.roomId.value = a.roomId; check(); }
    });
    refreshClasses(); check();
  }

  function validate(c, ignoreId) {
    if (!c.teacherId) return AUTH && !adminUnlocked ? "Votre compte n'est lié à aucun professeur : demandez à l'administrateur." : "Choisissez le professeur.";
    if (!c.date) return "Choisissez une date.";
    if (!inYear(c.date)) return "La date est hors de l'année scolaire " + S.settings.year + ".";
    if (parse(c.date).getDay() === 0) return "Le dimanche est exclu du planning.";
    var h = holidayOn(c.date); if (h) return "Jour non travaillé : " + h.label + ".";
    var slot = slotById(c.slotId); if (slot && slotDisabled(c.date, slot)) return "Le samedi après-midi est fermé.";
    var clash = findClash(c, ignoreId);
    if (clash.length) return clash.join(" · ");
    return null;
  }
  function showClash(msgs, isErr) {
    var el = $("#clash"); if (!el) return;
    el.className = "alert " + (isErr ? "err" : "ok");
    el.textContent = isErr ? msgs.join(" ") : "✓ Créneau disponible";
  }

  function setTeacher(id) {
    currentTeacher = id; localStorage.setItem("salles-tp-teacher", id);
    $("#teacher-select").value = id; render();
  }

  /* ---------------- CHEVAUCHEMENTS ---------------- */
  function renderConflicts() {
    var list = computeConflicts();
    var label = { room: "Même salle", teacher: "Même professeur", class: "Même classe" };
    var html = "<h2>Chevauchements</h2><p class='muted'>Réservations qui se superposent sur un même créneau : même salle, même professeur dans deux salles, ou même classe à deux endroits.</p>";
    if (!list.length) html += '<div class="card empty">✓ Aucun chevauchement détecté.</div>';
    else {
      html += '<table class="data"><thead><tr><th>Type</th><th>Date</th><th>Créneau</th><th>Réservations en conflit</th></tr></thead><tbody>';
      list.forEach(function (c) {
        var s = slotById(c.slotId) || {};
        html += '<tr><td><span class="pill red">' + label[c.kind] + "</span></td><td>" + esc(fmtLong(c.date)) + "</td><td>" + esc(s.start + "–" + s.end) + "</td><td>" +
          c.items.map(function (r) {
            return '<div class="row" style="margin:2px 0">' + esc(teacherName(r.teacherId)) + " · " + esc(byId(S.rooms, r.roomId).name) + (r.className ? " · " + esc(r.className) : "") +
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
        var a = r.activityId ? byId(S.activities, r.activityId) : null;
        var hay = [teacherName(r.teacherId), r.className, r.note, a ? a.title : ""].join(" ").toLowerCase();
        if (hay.indexOf(resFilter.q.toLowerCase()) < 0) return false;
      }
      return true;
    }).sort(sortRes);
    var conf = conflictIds();
    var html = "<h2>Réservations</h2>" +
      '<div class="row"><select id="rf-teacher"><option value="">Tous les professeurs</option>' +
      S.teachers.map(function (t) { return '<option value="' + t.id + '"' + (t.id === resFilter.teacher ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select>" +
      '<select id="rf-room"><option value="">Toutes les salles</option>' +
      S.rooms.map(function (r) { return '<option value="' + r.id + '"' + (r.id === resFilter.room ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("") + "</select>" +
      'du <input type="date" id="rf-from" value="' + resFilter.from + '"> au <input type="date" id="rf-to" value="' + resFilter.to + '">' +
      '<input id="rf-q" placeholder="Rechercher (classe, activité…)" value="' + esc(resFilter.q) + '">' +
      '<span class="muted">' + list.length + " résultat(s)</span>" +
      '<span style="margin-left:auto"></span><button id="rf-csv">Exporter CSV</button><button class="primary" id="rf-new">+ Nouvelle réservation</button></div>';
    if (!list.length) html += '<div class="card empty">Aucune réservation pour ces critères.</div>';
    else {
      html += '<table class="data"><thead><tr><th>Date</th><th>Créneau</th><th>Salle</th><th>Professeur</th><th>Classe</th><th>Activité</th><th>Remarque</th><th></th></tr></thead><tbody>';
      list.forEach(function (r) {
        var s = slotById(r.slotId) || {}, a = r.activityId ? byId(S.activities, r.activityId) : null, room = byId(S.rooms, r.roomId) || {};
        var can = adminUnlocked || r.teacherId === currentTeacher;
        html += "<tr><td>" + esc(fmtLong(r.date)) + (conf[r.id] ? ' <span class="pill red">conflit</span>' : "") + "</td><td>" + esc(s.start + "–" + s.end) + "</td><td>" +
          esc(room.icon + " " + room.name) + "</td><td>" + esc(teacherName(r.teacherId)) + "</td><td>" + esc(r.className || "") + "</td><td>" +
          esc(a ? a.title : "") + "</td><td>" + esc(r.note || "") + '</td><td class="narrow">' +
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
      var s = slotById(r.slotId) || {}, a = r.activityId ? byId(S.activities, r.activityId) : null;
      rows.push([r.date, s.start, s.end, (byId(S.rooms, r.roomId) || {}).name, teacherName(r.teacherId), r.className || "", a ? a.title : "", r.note || ""]);
    });
    var csv = "﻿" + rows.map(function (row) { return row.map(function (c) { return '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n");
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
      var rate = capacity ? Math.round(100 * weekRes.length / capacity) : 0;
      var next = activeRes().filter(function (r) { return r.roomId === room.id && r.date >= tIso; }).sort(sortRes)[0];
      var acts = S.activities.filter(function (a) { return a.roomId === room.id; });
      html += '<div class="card room-card" style="border-top: 4px solid ' + esc(room.color) + '"><h4><span style="color:' + esc(room.color) + '">' + esc(room.icon) + "</span>" + esc(room.name) + "</h4>" +
        '<div class="muted" style="font-size:13px">Capacité : ' + esc(room.capacity || "—") + " élèves</div>" +
        '<p style="font-size:13px">' + esc(room.equipment || "") + "</p>" +
        '<div style="font-size:13px">Occupation cette semaine : <b>' + rate + "%</b> (" + weekRes.length + "/" + capacity + ')</div><div class="bar"><i style="width:' + rate + "%;background:" + esc(room.color) + '"></i></div>' +
        '<p style="font-size:13px">Prochaine séance : ' + (next ? "<b>" + esc(fmtLong(next.date) + " " + (slotById(next.slotId) || {}).start) + "</b> · " + esc(teacherName(next.teacherId)) : "aucune") + "</p>" +
        (acts.length ? '<div style="font-size:12px" class="muted">' + acts.length + " activité(s) expérimentale(s) associée(s)</div>" : "") +
        '<div class="row" style="margin-top:8px"><button data-plan="' + room.id + '">Voir le planning</button><button class="primary" data-book="' + room.id + '">Réserver</button></div></div>';
    });
    html += "</div>";
    var v = $("#view-rooms"); v.innerHTML = html;
    $all("[data-plan]", v).forEach(function (b) { b.onclick = function () { $("#room-filter").value = b.dataset.plan; showView("planning"); }; });
    $all("[data-book]", v).forEach(function (b) { b.onclick = function () { openReservationForm({ roomId: b.dataset.book }); }; });
  }

  /* ---------------- ACTIVITÉS EXPÉRIMENTALES ---------------- */
  var actFilter = { level: "", q: "" };
  function renderActivities() {
    var levels = {}; S.activities.forEach(function (a) { levels[a.level] = true; });
    var list = S.activities.filter(function (a) {
      return (!actFilter.level || a.level === actFilter.level) &&
        (!actFilter.q || (a.title + " " + a.subject + " " + a.materials).toLowerCase().indexOf(actFilter.q.toLowerCase()) >= 0);
    });
    var html = "<h2>Activités expérimentales</h2>" +
      '<div class="row"><select id="af-level"><option value="">Tous les niveaux</option>' +
      Object.keys(levels).sort().map(function (l) { return '<option' + (l === actFilter.level ? " selected" : "") + ">" + esc(l) + "</option>"; }).join("") + "</select>" +
      '<input id="af-q" placeholder="Rechercher…" value="' + esc(actFilter.q) + '"><span class="muted">' + list.length + " activité(s)</span>" +
      (adminUnlocked ? '<span class="muted" style="margin-left:auto">Modifiables dans Gestion</span>' : "") + "</div><div class='cards'>";
    list.forEach(function (a) {
      var room = byId(S.rooms, a.roomId);
      var count = activeRes().filter(function (r) { return r.activityId === a.id; }).length;
      html += '<div class="card"><div class="row" style="margin:0 0 6px"><span class="pill">' + esc(a.level) + '</span><span class="pill">' + esc(a.subject) + "</span>" +
        (count ? '<span class="pill green">' + count + " séance(s)</span>" : "") + "</div><b>" + esc(a.title) + "</b>" +
        '<div class="muted" style="font-size:13px;margin-top:4px">Salle conseillée : ' + esc(room ? room.icon + " " + room.name : "—") + " · " + esc(a.duration || 2) + " h</div>" +
        '<div style="font-size:13px;margin-top:4px">Matériel : ' + esc(a.materials || "—") + "</div>" +
        '<div class="row" style="margin-top:8px"><button class="primary" data-book="' + a.id + '">Réserver pour cette activité</button></div></div>';
    });
    html += "</div>";
    var v = $("#view-activities"); v.innerHTML = html;
    $("#af-level").onchange = function () { actFilter.level = this.value; renderActivities(); };
    $("#af-q").onchange = function () { actFilter.q = this.value; renderActivities(); };
    $all("[data-book]", v).forEach(function (b) {
      b.onclick = function () { var a = byId(S.activities, b.dataset.book); openReservationForm({ activityId: a.id, roomId: a.roomId }); };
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
    holidays: { title: "Vacances et jours fériés", cols: [{ f: "label", l: "Libellé" }, { f: "start", l: "Du", t: "date" }, { f: "end", l: "Au", t: "date" }], blank: function () { return { id: uid("h"), label: "Nouveau congé", start: todayIso(), end: todayIso() }; } },
    activities: { title: "Activités expérimentales", cols: [{ f: "title", l: "Titre" }, { f: "level", l: "Niveau", w: 80 }, { f: "subject", l: "Matière", w: 110 }, { f: "roomId", l: "Salle", t: "room" }, { f: "duration", l: "Durée (h)", t: "number", w: 80 }, { f: "materials", l: "Matériel" }], blank: function () { return { id: uid("a"), title: "Nouvelle activité", level: "TC", subject: "Physique", roomId: (S.rooms[0] || {}).id, duration: 2, materials: "" }; } }
  };
  var adminTab = AUTH ? "members" : "teachers";

  /* Membres autorisés (mode connecté) */
  function renderMembers() {
    var box = $("#members-box");
    Store.listMembers().then(function (list) {
      var tOpts = function (val) {
        return '<option value="">— aucun —</option>' + S.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
          .map(function (t) { return '<option value="' + t.id + '"' + (t.id === val ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("");
      };
      var html = '<div class="alert info" style="margin-bottom:10px">Seules les adresses de cette liste peuvent se connecter et voir la plateforme. ' +
        "Ajoutez l'email d'un collègue, liez-le à son nom, puis envoyez-lui l'adresse du site : il crée son mot de passe avec « Créer mon compte ».</div>" +
        '<div class="row"><input id="mb-email" type="email" placeholder="email@exemple.com" style="min-width:240px"><select id="mb-teacher">' + tOpts("") + "</select>" +
        '<label class="check"><input type="checkbox" id="mb-admin"> Administrateur</label><button class="primary" id="mb-add">+ Autoriser</button></div>' +
        '<table class="data"><thead><tr><th>Email</th><th>Professeur lié</th><th>Admin</th><th></th></tr></thead><tbody>' +
        list.map(function (m, i) {
          return "<tr><td>" + esc(m.email) + (m.email === Auth.email().toLowerCase() ? ' <span class="pill green">vous</span>' : "") + '</td><td><select data-mt="' + i + '">' + tOpts(m.teacher_id) + "</select></td>" +
            '<td class="narrow"><input type="checkbox" data-ma="' + i + '"' + (m.is_admin ? " checked" : "") + '></td><td class="narrow"><button class="danger" data-md="' + i + '">Retirer</button></td></tr>';
        }).join("") + "</tbody></table>";
      box.className = ""; box.innerHTML = html;
      var save = function (m, msg) { return Store.upsertMember(m).then(function () { toast(msg || "Enregistré"); renderMembers(); }).catch(onErr); };
      $("#mb-add").onclick = function () {
        var email = $("#mb-email").value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Email invalide");
        save({ email: email, teacher_id: $("#mb-teacher").value, is_admin: $("#mb-admin").checked }, email + " autorisé");
      };
      $all("[data-mt]", box).forEach(function (el) { el.onchange = function () { var m = list[+el.dataset.mt]; m.teacher_id = el.value; save(m); }; });
      $all("[data-ma]", box).forEach(function (el) { el.onchange = function () { var m = list[+el.dataset.ma]; m.is_admin = el.checked; save(m); }; });
      $all("[data-md]", box).forEach(function (el) {
        el.onclick = function () {
          var m = list[+el.dataset.md];
          if (m.email === Auth.email().toLowerCase()) return toast("Vous ne pouvez pas retirer votre propre accès.");
          if (confirm("Retirer l'accès de " + m.email + " ?")) Store.deleteMember(m.email).then(function () { toast("Accès retiré"); renderMembers(); }).catch(onErr);
        };
      });
    }).catch(function (e) { box.textContent = "Impossible de charger les membres : " + e.message; });
  }

  function renderAdmin() {
    var v = $("#view-admin");
    if (AUTH && !adminUnlocked) {
      v.innerHTML = '<h2>Gestion</h2><div class="card" style="max-width:480px">Espace réservé aux administrateurs de la plateforme.</div>';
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
    var tabs = (AUTH ? ["members"] : []).concat(Object.keys(EDITORS), ["settings", "data"]);
    if (!AUTH && adminTab === "members") adminTab = "teachers";
    var names = { settings: "Paramètres", data: "Données", members: "Membres (accès)" };
    var html = '<h2>Gestion' + (AUTH ? "" : ' <button id="lock" style="font-size:13px;margin-left:8px">Verrouiller</button>') + '</h2><div class="row">' +
      tabs.map(function (k) { return '<button data-at="' + k + '"' + (k === adminTab ? ' class="primary"' : "") + ">" + esc(names[k] || EDITORS[k].title) + "</button>"; }).join("") + "</div>";
    if (adminTab === "members") html += '<div id="members-box" class="muted">Chargement des membres…</div>';
    else if (EDITORS[adminTab]) html += editorHtml(adminTab);
    else if (adminTab === "settings") html += settingsHtml();
    else html += dataHtml();
    v.innerHTML = html;
    if ($("#lock")) $("#lock").onclick = function () { adminUnlocked = false; sessionStorage.removeItem("salles-tp-admin"); renderAdmin(); };
    $all("[data-at]", v).forEach(function (b) { b.onclick = function () { adminTab = b.dataset.at; renderAdmin(); }; });
    if (adminTab === "members") renderMembers();
    else if (EDITORS[adminTab]) bindEditor(adminTab);
    else if (adminTab === "settings") bindSettings();
    else bindData();
  }

  function editorHtml(key) {
    var ed = EDITORS[key], list = S[key];
    var html = '<div class="row"><b>' + esc(ed.title) + "</b><span class='muted'>" + list.length + " élément(s) · les modifications sont enregistrées automatiquement</span>" +
      '<button class="primary" id="ed-add" style="margin-left:auto">+ Ajouter</button></div>';
    if (key === "attributions") html += '<div class="row"><span class="muted">Import rapide : une ligne par attribution « Nom du professeur ; Classe ; Matière »</span></div>' +
      '<div class="row"><textarea id="bulk" rows="3" style="flex:1" placeholder="KARAMI Mohamed ; 2BAC PC 1 ; Physique-Chimie"></textarea><button id="bulk-go">Importer</button></div>';
    html += '<table class="data"><thead><tr>' + ed.cols.map(function (c) { return "<th" + (c.w ? ' style="width:' + c.w + 'px"' : "") + ">" + esc(c.l) + "</th>"; }).join("") + "<th></th></tr></thead><tbody>";
    list.forEach(function (item, i) {
      html += "<tr>" + ed.cols.map(function (c) {
        var val = item[c.f] == null ? "" : item[c.f], inp;
        if (c.t === "teacher") inp = '<select data-i="' + i + '" data-f="' + c.f + '">' + S.teachers.map(function (t) { return '<option value="' + t.id + '"' + (t.id === val ? " selected" : "") + ">" + esc(t.name) + "</option>"; }).join("") + "</select>";
        else if (c.t === "room") inp = '<select data-i="' + i + '" data-f="' + c.f + '"><option value="">—</option>' + S.rooms.map(function (r) { return '<option value="' + r.id + '"' + (r.id === val ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("") + "</select>";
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
        item[inp.dataset.f] = col.t === "number" ? Number(inp.value) : inp.value;
        persistConfig(); afterConfigChange(); toast("Enregistré");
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
        S[key].splice(+b.dataset.rm, 1); persistConfig(); afterConfigChange(); renderAdmin();
      };
    });
    $("#ed-add").onclick = function () { S[key].push(ed.blank()); persistConfig(); afterConfigChange(); renderAdmin(); };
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
      persistConfig(); afterConfigChange(); renderAdmin();
      toast(added + " attribution(s) importée(s)" + (unknown.length ? " · inconnus : " + unknown.join(", ") : ""));
    };
  }

  function settingsHtml() {
    var s = S.settings;
    return '<div class="card" style="max-width:560px">' +
      '<label class="field"><span>Établissement</span><input id="st-school" value="' + esc(s.schoolName) + '"></label>' +
      '<div class="grid2"><label class="field"><span>Année scolaire</span><input id="st-year" value="' + esc(s.year) + '"></label>' +
      (AUTH ? '<span></span>' : '<label class="field"><span>Code de gestion</span><input id="st-pin" value="' + esc(s.adminPin) + '"></label>') + '</div>' +
      '<div class="grid2"><label class="field"><span>Début de l\'année</span><input type="date" id="st-start" value="' + s.yearStart + '"></label>' +
      '<label class="field"><span>Fin de l\'année</span><input type="date" id="st-end" value="' + s.yearEnd + '"></label></div>' +
      '<label class="check" style="margin:8px 0"><input type="checkbox" id="st-sat"' + (s.saturdayAfternoon ? " checked" : "") + "> Ouvrir le samedi après-midi</label>" +
      '<div class="modal-actions"><button class="primary" id="st-save">Enregistrer</button></div></div>' +
      '<p class="muted">Mode de stockage : <b>' + (Store.mode === "supabase" ? "partagé (Supabase), accès par connexion email" : "local (ce navigateur uniquement)") + "</b></p>";
  }
  function bindSettings() {
    $("#st-save").onclick = function () {
      Object.assign(S.settings, {
        schoolName: $("#st-school").value, year: $("#st-year").value, adminPin: ($("#st-pin") && $("#st-pin").value) || S.settings.adminPin,
        yearStart: $("#st-start").value, yearEnd: $("#st-end").value, saturdayAfternoon: $("#st-sat").checked
      });
      persistConfig(); afterConfigChange(); toast("Paramètres enregistrés");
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
      Store.saveAll(S).then(function () { afterConfigChange(); toast("Plateforme réinitialisée"); });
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
    $("#holiday-jump").onchange = function () { if (this.value) goWeek(parse(this.value)); this.value = ""; };
    $("#new-res").onclick = function () { openReservationForm({ date: iso(weekStart) < todayIso() && todayIso() <= iso(addDays(weekStart, 5)) ? todayIso() : iso(weekStart) }); };
    $("#print-week").onclick = function () { window.print(); };
    $("#week-grid").addEventListener("click", onGridClick);
    document.addEventListener("keydown", function (e) {
      if ($("#modal").open || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (!$("#view-planning").classList.contains("active")) return;
      if (e.key === "ArrowLeft") goWeek(addDays(weekStart, -7));
      if (e.key === "ArrowRight") goWeek(addDays(weekStart, 7));
    });
  }

  function refreshFromStore() {
    if ($("#modal").open) return;
    Store.load().then(function (data) { S = data; afterConfigChange(); }).catch(function () {});
  }

  function start() {
    return Store.load().then(function (data) {
      S = data;
      if (!start.bound) { bind(); start.bound = true; }
      fillTeacherSelect(); fillFilters();
      weekStart = monday(initialWeek());
      var h = location.hash.replace("#", "");
      showView(EDITORS[h] || !h || !$("#view-" + h) ? "planning" : h);
      if (Store.mode === "supabase") setInterval(refreshFromStore, 30000);
      else window.addEventListener("storage", refreshFromStore);
      if (!currentTeacher) toast(AUTH ? "Votre compte n'est lié à aucun professeur : demandez à l'administrateur" : "Choisissez votre nom en haut à droite pour réserver plus vite");
    }).catch(function (e) {
      document.body.innerHTML = '<div class="card" style="margin:40px auto;max-width:520px"><h3>Impossible de charger les données</h3><p>' + esc(e.message) + "</p></div>";
    });
  }

  /* ---------------- connexion par email ---------------- */
  function authScreen(mode, msg, isErr) {
    var el = $("#auth");
    var titles = { login: "Connexion", signup: "Créer mon compte", forgot: "Mot de passe oublié", reset: "Nouveau mot de passe", denied: "Accès non autorisé" };
    var html = '<div class="auth-card"><div class="auth-logo">🧪</div><h2>Salles de TP</h2><p class="muted">Plateforme réservée aux enseignants autorisés</p><h3>' + titles[mode] + "</h3>";
    if (msg) html += '<div class="alert ' + (isErr ? "err" : "ok") + '">' + esc(msg) + "</div>";
    if (mode === "denied") {
      html += "<p>Le compte <b>" + esc(Auth.email()) + "</b> n'est pas (encore) dans la liste des membres. Demandez à l'administrateur d'ajouter votre email dans Gestion → Membres, puis reconnectez-vous.</p>" +
        '<div class="modal-actions"><button id="au-retry" class="primary">Réessayer</button><button id="au-out">Se déconnecter</button></div>';
    } else {
      html += '<form id="au-form">' +
        (mode !== "reset" ? '<label class="field"><span>Email</span><input type="email" name="email" required autocomplete="email"></label>' : "") +
        (mode !== "forgot" ? '<label class="field"><span>' + (mode === "login" ? "Mot de passe" : "Choisissez un mot de passe (6 caractères min.)") + '</span><input type="password" name="password" required minlength="6" autocomplete="' + (mode === "login" ? "current-password" : "new-password") + '"></label>' : "") +
        '<button class="primary" style="width:100%;margin-top:6px">' + { login: "Se connecter", signup: "Créer mon compte", forgot: "Recevoir un lien par email", reset: "Enregistrer" }[mode] + "</button></form>" +
        '<div class="auth-links">' +
        (mode === "login" ? '<a href="#" data-m="signup">Première visite ? Créer mon compte</a><a href="#" data-m="forgot">Mot de passe oublié</a>' : "") +
        (mode === "signup" || mode === "forgot" ? '<a href="#" data-m="login">J\'ai déjà un compte</a>' : "") + "</div>";
    }
    el.innerHTML = html + "</div>"; el.hidden = false;
    $all("[data-m]", el).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); authScreen(a.dataset.m); }; });
    if (mode === "denied") {
      $("#au-retry").onclick = afterLogin;
      $("#au-out").onclick = function () { Auth.signOut(); authScreen("login"); };
      return;
    }
    var f = $("#au-form");
    f.onsubmit = function (e) {
      e.preventDefault();
      var email = f.email ? f.email.value.trim().toLowerCase() : "", pw = f.password ? f.password.value : "";
      var btn = f.querySelector("button"); btn.disabled = true;
      var p = mode === "login" ? Auth.signIn(email, pw).then(afterLogin)
        : mode === "signup" ? Auth.signUp(email, pw).then(function (d) {
          if (d.access_token) return afterLogin();
          authScreen("login", "Compte créé. Ouvrez l'email de confirmation reçu, cliquez sur le lien, puis connectez-vous.");
        })
        : mode === "forgot" ? Auth.recover(email).then(function () { authScreen("login", "Si ce compte existe, un email avec un lien de réinitialisation a été envoyé."); })
        : Auth.setPassword(pw).then(function () { toast("Mot de passe modifié"); return afterLogin(); });
      p.catch(function (err) { btn.disabled = false; authScreen(mode, err.message, true); });
    };
  }

  function afterLogin() {
    return Store.me().then(function (m) {
      if (!m) return authScreen("denied");
      member = m;
      adminUnlocked = !!m.is_admin;
      currentTeacher = m.teacher_id || "";
      if (adminUnlocked && localStorage.getItem("salles-tp-teacher")) currentTeacher = localStorage.getItem("salles-tp-teacher");
      $("#auth").hidden = true;
      $("#user-box").hidden = false;
      $("#user-email").textContent = m.email + (m.is_admin ? " · admin" : "");
      return start();
    }).catch(function (e) { authScreen("login", e.message, true); });
  }

  if (!AUTH) { start(); return; }
  $("#logout").onclick = function () { Auth.signOut(); location.reload(); };
  Auth.consumeRedirect().then(function (r) {
    if (r && r.error) return authScreen("login", r.error, true);
    if (r && r.type === "recovery") return authScreen("reset");
    if (Auth.hasSession()) return afterLogin();
    authScreen("login");
  }).catch(function (e) { authScreen("login", e.message, true); });
})();
