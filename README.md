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
4. **Rappels** : une notification quelques jours avant les règles prévues et un rappel de saisie (voir ci-dessous).
5. **Historique** : durée moyenne du cycle et des règles, régularité, graphique et détail des derniers cycles.

Également : sauvegarde JSON avec chiffrement facultatif par mot de passe (AES-GCM 256, PBKDF2-SHA256, 310 000 itérations), thème clair / sombre automatique, fonctionnement hors ligne.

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

Sans serveur, une application web ne peut pas programmer une notification à heure fixe sur tous les téléphones. Deux mécanismes complémentaires sont proposés dans **Réglages → Rappels** :

| | Notifications de l'application | Agenda du téléphone (.ics) |
|---|---|---|
| Fonctionne sur | Chrome ou Edge (Android, ordinateur), application **installée** | Tous les téléphones, iPhone compris |
| Principe | Le navigateur réveille l'application plusieurs fois par jour ([Periodic Background Sync](https://developer.mozilla.org/docs/Web/API/Web_Periodic_Background_Synchronization_API)) ; elle affiche les rappels dus. | Le fichier contient les 6 prochaines règles prévues, avec une alarme N jours avant, et les rappels de saisie. L'agenda déclenche les alarmes. |
| Précision | L'heure exacte n'est pas garantie (le navigateur décide du moment du réveil). | Exacte. |
| Mise à jour | Automatique. | Réimporter le fichier quand les prévisions changent (identifiants stables : la plupart des agendas mettent à jour les événements). |

Le rappel de saisie peut être désactivé, quotidien ou limité aux jours de règles. Il n'est pas envoyé si la journée a déjà été notée (notifications de l'application). L'option **Textes discrets** remplace le mot « règles » par « Mon Cycle » dans les notifications et l'agenda, utile pour l'écran verrouillé ou un agenda partagé.

Une vraie notification « push » à heure fixe sur iPhone nécessiterait un serveur qui connaisse les dates prévues, ce qui va à l'encontre du principe « données locales uniquement ».

## Confidentialité

- Les données sont enregistrées dans le `localStorage` du navigateur, sur l'appareil uniquement. Le planning des rappels (dates et heures, sans symptôme ni note) est copié dans le Cache Storage pour que le service worker puisse le lire.
- Une politique de sécurité du contenu (CSP) interdit tout chargement ou envoi vers un autre domaine.
- Effacer les données du site dans le navigateur, ou utiliser « Tout effacer » dans les réglages, supprime tout. **Pensez à exporter régulièrement une sauvegarde.**
- L'export agenda copie les dates prévues dans votre agenda : s'il est synchronisé (iCloud, Google…), elles le seront aussi. Utilisez les textes discrets ou un agenda local si besoin.

## Utilisation locale

Aucune installation ni compilation n'est nécessaire, il suffit d'un serveur HTTP statique (les modules ES ne se chargent pas en `file://`) :

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

Tests (Node.js 18 ou plus, sans dépendance) : logique de cycle, planning des rappels, logique du service worker et format iCalendar.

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
css/styles.css          Styles (clair / sombre)
js/cycle.js             Logique pure : épisodes de règles, prévisions, statistiques
js/reminders.js         Planning des rappels et export iCalendar
js/storage.js           Lecture / écriture locale et validation des données
js/backup.js            Export / import, chiffrement Web Crypto
js/app.js               Interface
sw.js                   Service worker (hors ligne, notifications)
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
    "reminders": {
      "periodNotice": true, "noticeDays": 2, "noticeTime": "09:00",
      "logReminder": "period", "logTime": "20:00", "discreet": false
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
