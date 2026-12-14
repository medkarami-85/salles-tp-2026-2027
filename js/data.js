/* Données initiales de la plateforme (modifiables dans l'onglet Gestion). */
window.SEED = {
  version: 1,
  settings: {
    schoolName: "Lycée Mohammed VI d'Excellence",
    year: "2026-2027",
    yearStart: "2026-09-07",
    yearEnd: "2027-06-30",
    adminPin: "2026",
    saturdayAfternoon: false
  },
  rooms: [
    { id: "meca", name: "Mécanique", icon: "⚙", color: "#2563eb", capacity: 24, equipment: "Rails à coussin d'air, chronomètres, dynamomètres, capteurs de position" },
    { id: "opti", name: "Optique", icon: "◉", color: "#7c3aed", capacity: 24, equipment: "Bancs d'optique, lentilles, lasers, spectroscopes, fibres" },
    { id: "elec", name: "Électronique", icon: "⌁", color: "#0891b2", capacity: 24, equipment: "Oscilloscopes, GBF, multimètres, alimentations, cartes d'acquisition" },
    { id: "chim1", name: "Chimie 1", icon: "◒", color: "#16a34a", capacity: 24, equipment: "Paillasses, hotte, burettes, pH-mètres, conductimètres" },
    { id: "chim2", name: "Chimie 2", icon: "◓", color: "#ca8a04", capacity: 24, equipment: "Paillasses, hotte, verrerie, spectrophotomètre, balances" },
    { id: "tpc", name: "TP cours", icon: "▤", color: "#db2777", capacity: 36, equipment: "Salle mixte cours + manipulations de démonstration, vidéoprojecteur" }
  ],
  slots: [
    { id: "s1", label: "M1", start: "08:30", end: "10:30" },
    { id: "s2", label: "M2", start: "10:30", end: "12:30" },
    { id: "s3", label: "S1", start: "14:30", end: "16:30" },
    { id: "s4", label: "S2", start: "16:30", end: "18:30" }
  ],
  teachers: [
    "Abdellatif OUAHDANI", "Said ELOMRANI", "KOURRAD Hassan", "Hafid NOURELISLAM",
    "EL FARROUJI Amine", "Youssof ELBALLAL", "Mouhcine ALOUAH", "KARAMI Mohamed",
    "Bouchaib ED-DAIF", "Khalid EL FADILI", "MOUATARI F SAID", "Mohamed AIT TAIB",
    "LAGLIL Abdellah"
  ].map(function (name, i) { return { id: "t" + (i + 1), name: name, subject: "Physique-Chimie" }; }),
  attributions: [],
  /* Dates à vérifier avec le calendrier officiel : les fêtes religieuses dépendent de l'observation lunaire. */
  holidays: [
    { id: "h1", label: "1re période intermédiaire", start: "2026-10-18", end: "2026-10-25" },
    { id: "h2", label: "Fête de l'Unité", start: "2026-10-31", end: "2026-10-31" },
    { id: "h3", label: "Marche Verte", start: "2026-11-06", end: "2026-11-06" },
    { id: "h4", label: "Fête de l'Indépendance", start: "2026-11-18", end: "2026-11-18" },
    { id: "h5", label: "2e période intermédiaire", start: "2026-12-06", end: "2026-12-13" },
    { id: "h6", label: "Nouvel An", start: "2027-01-01", end: "2027-01-01" },
    { id: "h7", label: "Manifeste de l'Indépendance", start: "2027-01-11", end: "2027-01-11" },
    { id: "h8", label: "Nouvel An amazigh", start: "2027-01-14", end: "2027-01-14" },
    { id: "h9", label: "Vacances de mi-année", start: "2027-01-24", end: "2027-01-31" },
    { id: "h10", label: "Aïd Al-Fitr", start: "2027-03-07", end: "2027-03-12" },
    { id: "h11", label: "3e période intermédiaire", start: "2027-03-21", end: "2027-03-28" },
    { id: "h12", label: "Fête du Travail", start: "2027-05-01", end: "2027-05-01" },
    { id: "h13", label: "4e période intermédiaire", start: "2027-05-09", end: "2027-05-16" },
    { id: "h14", label: "Aïd Al-Adha", start: "2027-05-15", end: "2027-05-18" },
    { id: "h15", label: "Nouvel An de l'Hégire", start: "2027-06-05", end: "2027-06-05" }
  ],
  activities: [
    { id: "a1", title: "Chute libre et mouvement rectiligne", level: "1BAC", subject: "Physique", roomId: "meca", duration: 2, materials: "Capteur de position, logiciel d'acquisition" },
    { id: "a2", title: "Pendule pesant : période et amortissement", level: "2BAC", subject: "Physique", roomId: "meca", duration: 2, materials: "Pendule, chronomètre, capteur angulaire" },
    { id: "a3", title: "Diffraction et interférences de la lumière", level: "2BAC", subject: "Physique", roomId: "opti", duration: 2, materials: "Laser, fentes, écran" },
    { id: "a4", title: "Lentilles minces : relation de conjugaison", level: "TC", subject: "Physique", roomId: "opti", duration: 2, materials: "Banc d'optique, lentilles, objet lumineux" },
    { id: "a5", title: "Charge et décharge d'un condensateur (RC)", level: "2BAC", subject: "Physique", roomId: "elec", duration: 2, materials: "Oscilloscope, GBF, condensateurs" },
    { id: "a6", title: "Oscillations libres d'un circuit RLC", level: "2BAC", subject: "Physique", roomId: "elec", duration: 2, materials: "Bobine, condensateur, oscilloscope" },
    { id: "a7", title: "Dosage acido-basique par pH-métrie", level: "2BAC", subject: "Chimie", roomId: "chim1", duration: 2, materials: "pH-mètre, burette, solutions titrées" },
    { id: "a8", title: "Suivi cinétique d'une réaction", level: "2BAC", subject: "Chimie", roomId: "chim2", duration: 2, materials: "Spectrophotomètre, cuves" },
    { id: "a9", title: "Préparation d'une solution par dissolution et dilution", level: "TC", subject: "Chimie", roomId: "chim1", duration: 2, materials: "Fioles jaugées, pipettes, balance" },
    { id: "a10", title: "Conductimétrie : dosage par conductance", level: "1BAC", subject: "Chimie", roomId: "chim2", duration: 2, materials: "Conductimètre, burette" }
  ],
  reservations: []
};
