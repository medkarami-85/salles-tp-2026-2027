# Gestion des salles de TP · 2026-2027

Planning et réservation des laboratoires de Physique-Chimie (Mécanique, Optique, Électronique, Chimie 1, Chimie 2, TP cours).
Le site **et** ses données sont hébergés sur GitHub uniquement : ni serveur, ni autre service.

- **Site** : https://medkarami-85.github.io/salles-tp-2026-2027/ (GitHub Pages, branche `main`)
- **Données** : `planning.json` et les PDF, branche `donnees` (chaque modification est un commit, donc réversible)

## Mise en service (une seule fois)

1. **Rendre le dépôt public** : *Settings → General → Danger Zone → Change visibility → Public*. Les noms des enseignants et le planning deviennent visibles par tous.
2. **Publier le site** : *Settings → Pages → Source : Deploy from a branch → `main` / `(root)` → Save*. Le site est en ligne après une ou deux minutes.
3. **Créer la clé de réservation** : [nouveau jeton « fine-grained »](https://github.com/settings/personal-access-tokens/new)
   - *Expiration* : après la fin de l'année scolaire (ex. 30/06/2027)
   - *Repository access* : **Only select repositories** → `salles-tp-2026-2027`
   - *Permissions → Repository permissions* : **Contents → Read and write**, rien d'autre
4. Sur le site, cliquer **🔑 Activer la réservation** et coller la clé.
5. **Gestion** (code `2026`) **→ Accès et partage → Copier le lien enseignant**, à envoyer en privé aux collègues. Ils l'ouvrent une fois par appareil.

## Qui peut faire quoi

| | Voir | Réserver / modifier |
|---|---|---|
| Visiteur | oui, sans compte | non |
| Enseignant avec le lien ou la clé | oui | oui |

**Limites à connaître.** La clé est commune : quiconque la possède peut modifier le planning et les fichiers du dépôt. Le choix du nom et le code de gestion évitent les erreurs, ce ne sont pas des protections. Ne jamais écrire la clé dans un fichier du dépôt. En cas de fuite : supprimer le jeton sur GitHub, en créer un autre, renvoyer le lien.

Sans clé, une réservation peut mettre jusqu'à 5 minutes à apparaître (cache de GitHub) ; avec la clé, environ 30 secondes.

## Fonctions

- **Planning** : semaine entière (lundi → samedi) dans la fenêtre, jours fixes, sans défilement, y compris sur téléphone. Recherche, filtre par salle, mes réservations, vacances.
- **Réservation** par demi-journée, avec titre du TP, fiche PDF (20 Mo max.), « occupation sans TP », salle de cours, répétition hebdomadaire.
- **Chevauchement** : signalé avec les salles libres, possible après confirmation. Si deux collègues prennent la même case au même instant, le second est prévenu et rien n'est écrasé.
- **Export PDF** : une page A4 paysage par semaine, une ou plusieurs semaines. Export CSV dans Réservations.
- **Activités expérimentales** : fiches PDF par filière et par semaine.
- **Gestion** : professeurs, classes, salles, créneaux, vacances, sauvegarde et restauration JSON.

## Origine des données

Les professeurs, classes, vacances, 10 fiches et 419 réservations ont été repris le 30/12/2026 de la plateforme précédente. Les PDF déjà déposés restent hébergés là-bas : ces liens cesseront de fonctionner si elle est fermée. Les nouveaux PDF sont enregistrés ici.
