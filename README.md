# 🌬️ Capteurs vent et vagues en direct, plugin Windy

Vent, rafales et vagues **mesurés** de la Manche à la Gascogne, affichés sur la carte Windy et comparés aux modèles.

## Sources

| Source | Données | Accès |
| --- | --- | --- |
| Windmorbihan | vent, rafales, direction (+ houlographes) | prioritaire sur sa zone, module `collector/windmorbihan.py` (à brancher) |
| Météo-France | stations côtières, pas de 6 min | secret `METEOFRANCE_API_KEY` |
| OpenWindMap (Pioupiou, Windbird) | balises des spots | open data, sans clé |
| NOAA NDBC | bouées Brittany, Gascogne, bateaux-feux de Manche | public, sans clé |
| CANDHIS (Cerema) | houlographes | secret `CANDHIS_API_KEY` (module à brancher) |
| Open-Meteo | modèles AROME HD et ECMWF au droit de chaque capteur | gratuit, non commercial, CC BY 4.0 |

## Dans le plugin

- **3 boutons** : Vent / Rafales / Vagues. Couleurs Beaufort, flèche = sens où va le vent (ou la houle).
- **Fiche du capteur** (clic) : mesures, tendance sur 1 h (forcit / mollit, tourne à droite / à gauche),
  comparaison avec la carte Windy affichée et avec AROME HD / ECMWF (écart actuel + biais moyen sur 24 h),
  courbe des 24 dernières heures, lien vers la page du capteur et la webcam la plus proche.
- **Rejeu** : remonter la frise Windy dans le passé (moins de 24 h) affiche les mesures de cette heure-là.
- **Priorité Windmorbihan** : les capteurs d'autres réseaux à moins de 1,5 km d'un capteur Windmorbihan sont masqués.
- Les capteurs proches se regroupent aux petits zooms et réapparaissent en zoomant.

## Fonctionnement

- `collector/collect.py` interroge les sources, garde 24 h d'historique, calcule tendances et biais, et écrit
  `stations.json` et `history.json`.
- `.github/workflows/collect.yml` tourne en relais : une passe toutes les 5 min, publication sur la branche `data`
  (un seul commit réécrit, pas d'historique qui gonfle). Le plugin lit `raw.githubusercontent.com/<dépôt>/data/…`.
- La publication sur Windy se fait depuis le dépôt `windy-plugin-route-du-rhum` (workflow `publish-capteurs`, clé Windy déjà présente) : chaque jour, ou en modifiant ce workflow,
  version à augmenter dans `src/pluginConfig.ts`).
- Zone, départements Météo-France, bouées, webcams : `collector/config.json`.

## Installer

windy.com/plugins → « Load plugin directly from URL » → coller la fin du lien de `PLUGIN_URL.txt`
(après `https://windy-plugins.com/`) → « Install untrusted plugin ». Ensuite : `windy.com/plugin/capteurs`.
