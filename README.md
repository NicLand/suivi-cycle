# Mon Cycle

Application web progressive (PWA) de suivi du cycle menstruel, **100 % locale** : aucune donnée n'est envoyée sur Internet, pas de compte, pas de traceur, pas de dépendance externe. Elle fonctionne hors ligne et s'installe sur l'écran d'accueil d'un téléphone comme une application.

<p align="center">
  <img src="docs/aujourdhui.png" width="200" alt="Écran Aujourd'hui pendant les règles">
  <img src="docs/calendrier.png" width="200" alt="Calendrier avec les règles prévues">
  <img src="docs/historique.png" width="200" alt="Historique">
  <img src="docs/rappels.png" width="200" alt="Réglages des rappels">
</p>

## Fonctionnalités

1. **Saisie des règles en un tap** : bouton « Début des règles », choix du flux du jour (léger, moyen, abondant), bouton « Fin des règles » (ou « Elles se sont arrêtées hier »). Chaque action peut être annulée. Une date passée se saisit depuis le calendrier.
2. **Calendrier** : jours de règles passés et prochaines règles prévues, calculées à partir de la moyenne des derniers cycles.
3. **Symptômes** : douleur, humeur, fatigue, maux de tête, cochés en un tap, plus une note libre.
4. **Rappels** : une alarme quelques jours avant les règles prévues et un rappel de saisie, via l'agenda du téléphone (voir ci-dessous).
5. **Historique** : durée moyenne du cycle et des règles, régularité, graphique et détail des derniers cycles.

Également : **choix de la couleur de base** (Framboise, Lavande, Océan, Menthe, Soleil, Prune ; les jours de règles restent en rouge corail), sauvegarde JSON avec chiffrement facultatif par mot de passe (AES-GCM 256, PBKDF2-SHA256, 310 000 itérations), thème clair / sombre automatique, fonctionnement hors ligne.

## Méthode de calcul

| Élément | Règle |
|---|---|
| Épisode de règles | Du jour « Début des règles » au jour « Fin des règles ». Les jours non saisis entre les deux comptent comme jours de règles. |
| Fin oubliée | Si seul le début est noté, l'épisode est clos au bout de 10 jours. Si des jours de flux sont saisis, il est clos après 3 jours sans flux. |
| Durée d'un cycle | Du 1er jour des règles au 1er jour des règles suivantes. Les cycles de moins de 15 jours ou de plus de 90 jours sont exclus. |
| Prévision | Début des dernières règles + durée moyenne des **6 derniers cycles** ; durée des règles = moyenne des 6 derniers épisodes. À défaut d'historique : valeurs des réglages (28 j / 5 j). En cas de retard, les règles sont attendues à partir du jour même. |
| Régularité | Écart-type des durées de cycle (≥ 3 cycles) : ≤ 2 j « régulier », ≤ 4 j « assez régulier », au-delà « irrégulier ». |

> ⚠️ Ces prévisions sont des estimations statistiques. Elles ne constituent **ni un moyen de contraception ni un avis médical**.

## Rappels

Sans serveur, une application web ne peut pas programmer une notification à heure fixe : c'est impossible sur iPhone, et sur Android le navigateur ne réveille l'application qu'au mieux deux fois par jour, à un moment qu'il choisit. Les rappels passent donc par **l'agenda du téléphone**, qui les déclenche à l'heure exacte.

Dans **Réglages → Rappels** : jours et heure du rappel avant les règles, rappel de saisie (aucun, pendant les règles, tous les jours) et son heure, textes discrets. Les réglages sont enregistrés à chaque modification. Puis **Ajouter à mon agenda**, avec le choix de l'agenda (présélectionné selon le téléphone) :

| Agenda | Fonctionnement |
|---|---|
| **Calendrier (iPhone)** | Un bouton ouvre un fichier `.ics` ; Safari propose « Ajouter tout ». Il contient les 6 prochaines règles prévues avec une alarme N jours avant à l'heure choisie, et le rappel de saisie avec son alarme. Aucun compte Google nécessaire. |
| **Google Agenda (Android)** | Un bouton par rappel ouvre Google Agenda avec l'événement prérempli (date, heure, répétition) : il suffit de toucher « Enregistrer ». Rappel avant les règles : événement à l'heure choisie, N jours avant les prochaines règles prévues. Rappel de saisie : événement répété chaque jour, ou chaque jour des prochaines règles (ou des règles en cours). La notification suit le réglage par défaut de Google Agenda. |

Pour un autre agenda, un lien permet de télécharger le fichier `.ics`.

Les prévisions évoluent : refaire « Ajouter à mon agenda » après chaque début de règles.

L'option **Textes discrets** remplace le mot « règles » par « Mon Cycle », utile pour un agenda partagé ou l'écran verrouillé. Les liens Google Agenda transmettent le titre et les dates de l'événement à Google ; le fichier `.ics` reste sur l'appareil jusqu'à l'import.

## Confidentialité

- Les données sont enregistrées dans le `localStorage` du navigateur, sur l'appareil uniquement.
- Une politique de sécurité du contenu (CSP) interdit tout chargement ou envoi vers un autre domaine.
- Effacer les données du site dans le navigateur, ou utiliser « Tout effacer » dans les réglages, supprime tout. **Pensez à exporter régulièrement une sauvegarde.**
- L'export agenda copie les dates prévues dans votre agenda : s'il est synchronisé (iCloud, Google…), elles le seront aussi. Utilisez les textes discrets ou un agenda local si besoin.

## Utilisation locale

Aucune installation ni compilation n'est nécessaire, il suffit d'un serveur HTTP statique (les modules ES ne se chargent pas en `file://`) :

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

Tests (Node.js 18 ou plus, sans dépendance) : logique de cycle, fichier iCalendar, liens Google Agenda et réglages.

```bash
npm test
```

## Publication sur GitHub Pages

Le workflow `.github/workflows/deploy.yml` lance les tests puis publie le site à chaque push sur `main`.

1. Pousser le dépôt sur GitHub.
2. Dans **Settings → Pages**, choisir **Source : GitHub Actions**.
3. L'application est ensuite disponible à l'adresse `https://<utilisateur>.github.io/<dépôt>/`.

Sur téléphone, ouvrir cette adresse puis « Ajouter à l'écran d'accueil » (Safari) ou « Installer l'application » (Chrome).

### Mises à jour

Le service worker va chercher la page, les scripts et les styles **en ligne d'abord**, en revalidant auprès du serveur. Il ne se sert du cache que hors ligne ou si le réseau met plus de 4 secondes à répondre. Une nouvelle version publiée est donc visible au rechargement suivant. Si l'application est restée ouverte, elle vérifie la présence d'une mise à jour à chaque retour au premier plan et se recharge d'elle-même. Si une saisie est en cours, elle propose « Recharger » au lieu de recharger.

À chaque nouvelle version, incrémenter la constante `CACHE` dans `sw.js` : cela renouvelle la copie hors ligne et déclenche le rechargement automatique. La version affichée en bas des Réglages (`APP_VERSION` dans `js/app.js`) permet de vérifier laquelle tourne.

## Structure

```
index.html              Page unique de l'application
css/styles.css          Styles (clair / sombre, thèmes de couleur)
js/cycle.js             Logique pure : épisodes de règles, prévisions, statistiques
js/reminders.js         Rappels : fichier iCalendar et liens Google Agenda
js/storage.js           Lecture / écriture locale et validation des données
js/backup.js            Export / import, chiffrement Web Crypto
js/themes.js            Liste des couleurs de base
js/theme-boot.js        Applique la couleur avant l'affichage (évite un flash)
js/app.js               Interface
sw.js                   Service worker (hors ligne, mises à jour)
manifest.webmanifest    Manifeste PWA
icons/                  Icônes
tests/                  Tests unitaires (node:test)
```

## Format des données

```json
{
  "version": 2,
  "settings": {
    "cycleLength": 28,
    "periodLength": 5,
    "theme": "framboise",
    "reminders": {
      "periodNotice": true, "noticeDays": 2, "noticeTime": "09:00",
      "logReminder": "period", "logTime": "20:00", "discreet": false,
      "calendarApp": "apple"
    }
  },
  "days": {
    "2026-11-26": { "flow": "heavy", "symptoms": ["Douleur"], "note": "…" },
    "2026-11-30": { "periodEnd": true }
  }
}
```

## Licence

[MIT](LICENSE)
