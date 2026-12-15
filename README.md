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
- **Gestion** (administrateurs ; en mode local : code `2026`) : membres autorisés, professeurs, attributions (avec import par copier-coller), salles, créneaux, vacances, activités, paramètres de l'année, sauvegarde / restauration JSON, nettoyage.

## Mise en ligne privée (connexion par email)

La plateforme n'est accessible qu'aux collègues dont l'email a été autorisé. Les données sont partagées et protégées côté serveur (Supabase, règles de sécurité « row level security »). Le dépôt GitHub reste privé.

### 1. Base de données et comptes : Supabase (gratuit)
1. Créer un compte sur [supabase.com](https://supabase.com), puis *New project* (région Europe).
2. *SQL Editor → New query* : coller `supabase.sql`, **remplacer `VOTRE_EMAIL@exemple.com` par votre email**, puis *Run*.
3. *Project Settings → API* : copier la *Project URL* et la clé *anon public* dans `js/config.js`. Cette clé est publique par conception : sans compte autorisé, elle ne donne accès à rien.

### 2. Hébergement : Netlify (gratuit, accepte les dépôts privés)
1. Créer un compte sur [netlify.com](https://www.netlify.com) avec GitHub.
2. *Add new site → Import an existing project → GitHub* → choisir `salles-tp-2026-2027`. Aucun réglage à changer (`netlify.toml` est fourni) → *Deploy*.
3. Optionnel : *Site configuration → Change site name* (ex. `salles-tp-lm6e` → `https://salles-tp-lm6e.netlify.app`).
4. Dans Supabase, *Authentication → URL Configuration* : mettre cette adresse dans *Site URL* (pour que les liens de confirmation et de mot de passe oublié reviennent sur le site).

### 3. Ajouter les collègues
Se connecter (première fois : « Créer mon compte » avec l'email mis dans le SQL) → **Gestion → Membres** → saisir l'email du collègue, choisir son nom, *Autoriser*. Le collègue ouvre le site, clique « Créer mon compte », confirme l'email reçu, puis se connecte.

Droits : chaque enseignant réserve et annule **ses** séances ; les administrateurs gèrent tout (membres, salles, créneaux, vacances, activités, réservations des autres).

> Sans `js/config.js` renseigné, le site fonctionne en mode local (données dans le navigateur, code de gestion `2026`).

## À vérifier

Les dates des vacances et fêtes religieuses sont pré-remplies d'après les dates de début connues ; les fins de période et les fêtes lunaires sont **à confirmer** avec le calendrier officiel du ministère (onglet Gestion → Vacances et jours fériés).
