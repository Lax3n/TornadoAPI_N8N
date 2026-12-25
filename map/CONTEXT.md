# Lire la carte

[CLAUDE.md](CLAUDE.md) donne une ligne par concept. Ce fichier dit quels chemins
sont actifs et quels noms prêtent à confusion. La carte ne décrit ni la production
ni un déploiement.

## Univers

Tout est actif, sauf les opérations Dashboard, qui échouent toujours. Les options du nœud peuvent être en retard sur l'API publique ; comparer avec `TornadoAPI/docs/api-reference/` avant de les présenter comme complètes.

## Noms en double

| Nom | Sens 1 | Sens 2 |
|---|---|---|
| Dashboard | Ressource du nœud prévue pour lire le tableau de bord web ; ses six opérations échouent avec un message, car les routes `/dashboard/*` du backend demandent une session et refusent une clé d'API : `nodes/TornadoApi/TornadoApi.node.ts:1470` | Tableau de bord web (`Dashboard-TornadoAPI-Frontend`, routes dans `Dashboard-TornadoAPI-Backend`). Son seul lien avec ce dépôt : ses endpoints peuvent envoyer leurs notifications au déclencheur |

## Frontières

Le nœud appelle uniquement l'API publique TornadoAPI avec la clé de l'utilisateur. Un changement de route ou de champ public exige de mettre à jour ce nœud et de republier le paquet npm.
