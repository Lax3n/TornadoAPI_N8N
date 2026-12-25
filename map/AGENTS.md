# Carte des concepts — TornadoAPI_N8N

Une ligne par concept du nœud communautaire n8n (`n8n-nodes-tornado-api`) qui appelle l'API publique TornadoAPI. Petit dépôt : la carte tient en deux fichiers, sans dossier de
fiches. Le code reste la référence ; chaque ligne cite `chemin:ligne`. L'entrée du
dépôt reste [README.md](../README.md).

## Selon la question

| Question | Aller à |
|---|---|
| Qu'est-ce que X ? | la ligne ci-dessous, puis la source citée |
| Ce nom désigne deux choses ? Quel chemin est encore actif ? | [CONTEXT.md](CONTEXT.md) |
| Que touche un changement de X ? | la source citée et ses appelants ; si la question revient, écrire une fiche (voir Règles) |

## Concepts

Relevés sur `main` le 2026-12-05. Univers : `live` actif, `leftover` résiduel, `ghost` non branché.

| Concept | Ce que c'est | Univers | Source |
|---|---|---|---|
| credential | Clé `x-api-key` et URL de base (défaut `https://api.tornadoapi.io`) | live | `credentials/TornadoApi.credentials.ts:8`, `:27`, `:43` |
| node-resource | Ressources Account, Batch, Dashboard, Job, Notification, Storage | live | `nodes/TornadoApi/TornadoApi.node.ts:58` |
| job-operation | Create, Create Bulk, Get Status, List, Retry, Cancel, Delete File, Get Metadata | live | `nodes/TornadoApi/TornadoApi.node.ts:93`, `:1232` |
| job-options | Options avancées d'un job (débit audio, découpe, résolution, live) | live | `nodes/TornadoApi/TornadoApi.node.ts:172` |
| batch-operation | Lots | live | `nodes/TornadoApi/TornadoApi.node.ts:1448` |
| dashboard-operation | Statistiques, usage, facturation | live | `nodes/TornadoApi/TornadoApi.node.ts:1495` |
| storage-operation | Destination de stockage | live | `nodes/TornadoApi/TornadoApi.node.ts:1581` |
| webhook-trigger | Déclencheur sur `completed`, `batch_completed`, `progress`, filtre `job_id` | live | `nodes/TornadoApi/TornadoApiTrigger.node.ts:17`, `:118` |
| package | Paquet npm, version, build | live | `package.json`, `index.ts` |
| local-n8n | n8n local avec le nœud monté | live | `docker-compose.yml`, `Dockerfile` |

## Règles

- Quand un concept demande plus qu'une ligne, créer `objects/<slug>.md` à partir du
  modèle de TornadoAPI (`internal-docs/map/_templates/object.md`) et lier la ligne.
- Ce fichier est la source ; `AGENTS.md` en est la copie générée par
  `python3 ../TornadoAPI/scripts/sync_map_entry.py --map-dir map`
  (depuis la racine du dépôt). Ne jamais éditer `AGENTS.md` à la main.
