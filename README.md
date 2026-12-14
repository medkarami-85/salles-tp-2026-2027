# Plateforme de gestion des salles de TP · 2026-2027

Planning et réservation des laboratoires (Mécanique, Optique, Électronique, Chimie 1, Chimie 2, TP cours) pour les enseignants de Physique-Chimie.

Site statique (HTML, CSS, JavaScript), sans installation : il suffit d'ouvrir `index.html` ou de le publier sur GitHub Pages.

## Fonctionnalités

- **Planning** : la semaine entière (lundi → samedi) tient dans la fenêtre, jours fixes en colonnes, aucune barre de défilement. Salles × créneaux en lignes ; la taille s'adapte à l'écran.
  - Navigation semaine par semaine (boutons ou flèches ← →), retour à aujourd'hui, saut à une date ou à une période de vacances.
  - Clic sur une case libre → réservation pré-remplie ; clic sur une réservation → détails, modification, annulation.
  - Filtre par salle (affiche alors 4 grandes lignes), option « Mes réservations ».
  - Vacances / jours fériés hachurés, samedi après-midi fermé (paramétrable), dimanche exclu.
  - Indicateurs : réservations de la semaine, taux d'occupation, prochaine séance du professeur.
  - **Exporter PDF** : impression A4 paysage de la semaine.
- **Réservation** : professeur, classe (suggestions selon les attributions), salle, date, créneau, activité expérimentale, remarque. Vérification immédiate de disponibilité. **Réservation hebdomadaire** jusqu'à une date (les semaines de vacances ou déjà prises sont ignorées).
- **Chevauchements** : détecte la même salle réservée deux fois, un professeur dans deux salles ou une classe à deux endroits sur le même créneau.
- **Réservations** : liste filtrable (professeur, salle, période, recherche), export CSV (Excel).
- **Les salles** : équipement, capacité, taux d'occupation de la semaine, prochaine séance.
- **Activités expérimentales** : catalogue par niveau ; « Réserver pour cette activité » choisit automatiquement la salle conseillée.
- **Répartition** : professeurs et classes attribuées, accès direct au planning de chacun.
- **Gestion** (protégée par code, initialement `2026`, à changer dans Paramètres) : professeurs, attributions (avec import par copier-coller), salles, créneaux, vacances, activités, paramètres de l'année, sauvegarde / restauration JSON, nettoyage.

## Partager les données entre tous les enseignants

Par défaut, les données sont enregistrées **dans le navigateur** (chaque ordinateur a les siennes). Pour un planning commun :

1. Créer un projet gratuit sur [supabase.com](https://supabase.com).
2. Dans *SQL Editor*, exécuter le contenu de `supabase.sql`.
3. Dans *Project Settings → API*, copier l'URL du projet et la clé `anon public` dans `js/config.js`.
4. Pousser la modification : tout le monde voit les mêmes réservations (rafraîchissement automatique toutes les 30 s).

## À vérifier

Les dates des vacances et fêtes religieuses sont pré-remplies d'après les dates de début connues ; les fins de période et les fêtes lunaires sont **à confirmer** avec le calendrier officiel du ministère (onglet Gestion → Vacances et jours fériés).
