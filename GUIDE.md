# Tornado API node for n8n: developer guide

Describes version 1.4.0, as of December 26, 2026 (commit `cb2fb98`). This version is not on npm yet: npm still serves 1.3.2, published on February 24, 2026, which behaves differently. The [changelog](CHANGELOG.md) lists what changes for saved workflows.

This package adds two nodes to n8n: **Tornado API**, which calls the API, and **Tornado API Trigger**, which receives its webhooks. For a user-level introduction, read the [README](README.md).

## Files

| File | Role |
|---|---|
| `nodes/TornadoApi/TornadoApi.node.ts` | Action node: resources, operations, HTTP requests |
| `nodes/TornadoApi/TornadoApiTrigger.node.ts` | Webhook trigger node |
| `credentials/TornadoApi.credentials.ts` | API key and base URLs |
| `package.json` | Package name, version, build scripts, list of n8n nodes |
| `index.ts` | Package entry point. n8n loads the nodes from the `n8n` section of `package.json` |
| `eslint.config.mjs`, `tsconfig.json` | Lint and TypeScript settings |
| `Dockerfile`, `docker-compose.yml` | Local n8n with the node installed |
| `tests/nodes.test.cjs` | Unit tests of both nodes, run on the built files |
| `CHANGELOG.md` | Changes that affect saved workflows. Published with the package |
| `gulpfile.js` | Left over from an earlier build. The current scripts do not call it |

## Install

In n8n, open **Settings > Community Nodes**, choose **Install**, and enter:

```text
n8n-nodes-tornado-api
```

On a self-managed n8n folder, you can also run `npm install n8n-nodes-tornado-api` and restart n8n.

## Credentials

Create a credential of type **Tornado API** (`tornadoApi`).

| Field | Default | Purpose |
|---|---|---|
| `apiKey` | None | Sent in the `x-api-key` header |
| `baseUrl` | `https://api.tornadoapi.io` | Jobs, batches, storage, notifications, usage |
| `dashboardBaseUrl` | `https://dash.tornadoapi.io` | No longer used |

The **Test** button calls `GET /usage` on `baseUrl`.

## Operations

### Job

| Operation | Request | Main parameters |
|---|---|---|
| Create (`create`) | `POST /jobs` | Video URL and options |
| Create Bulk (`createBulk`) | `POST /jobs/bulk` | List of URLs, optional filename for each |
| Get Status (`getStatus`) | `GET /jobs/{id}` | Job ID |
| List (`list`) | `GET /jobs` | `limit` (1 to 100; the API returns 20 when you do not add the option), `offset`, `status` (also `cancelled` and `skipped`) |
| Cancel (`cancel`) | `DELETE /jobs/{id}` | Job ID |
| Retry (`retry`) | `POST /jobs/{id}/retry` | Job ID |
| Delete File (`deleteFile`) | `DELETE /jobs/{id}/file` | Job ID |
| Get Metadata (`getMetadata`) | `POST /metadata` | Video URL. No download is started |

Bulk creation is documented as 100 URLs at most. The node does not check this limit, so the API answers with an error above it.

### Batch

| Operation | Request |
|---|---|
| Get Status (`getStatus`) | `GET /batch/{id}` |
| Rename Jobs (`renameJobs`) | `PATCH /batch/{id}/jobs` |
| Start (`start`) | `POST /batch/{id}/start` |

Use **Start** for a batch whose jobs were created paused.

### Dashboard

**These six operations do not work.** The dashboard answers only a signed-in user, not an API key. They stay in the node so that saved workflows still open. They send no request and fail with a message that names the operations to use instead.

| Operation | Use instead |
|---|---|
| `getStats`, `getDaily`, `getCluster`, `getBilling` | **Account > `getUsage`** |
| `getJobs` | **Job > `list`** |
| `getBatches` | **Batch > `getStatus`** |

### Storage

| Provider | Configure | Delete | Path |
|---|---|---|---|
| S3-compatible | `configureS3` | `deleteS3` | `/user/s3` |
| Azure Blob | `configureBlob` | `deleteBlob` | `/user/blob` |
| Google Cloud Storage | `configureGcs` | `deleteGcs` | `/user/gcs` |
| Alibaba OSS | `configureOss` | `deleteOss` | `/user/oss` |

`configureBucket` and `resetBucket` are legacy operations. In this code they use `/user/s3`. In the package published on npm as 1.3.2 they still call `/user/bucket`, a route that the API no longer has, so they fail there. Their provider field has no effect. Use the S3 operations in new workflows.

These operations change the storage of every new job created with this API key, not of one job. Your other keys and the storage of your organization do not change.

### Notification and account

| Resource | Operation | Request |
|---|---|---|
| Notification | `configureSlack`, `deleteSlack` | `/user/slack` |
| Account | `getUsage` | `GET /usage` |

Slack levels are `all`, `errors_only` and `warnings_only`.

## Options for new jobs

| Option | Values or meaning |
|---|---|
| `format` | `mp4`, `mkv`, `webm`, `mov` |
| `max_resolution` | `best`, `2160`, `1440`, `1080`, `720`, `480`, `360` |
| `video_codec`, `video_quality` | Codec, and quality from 0 to 51 (lower is better). `video_quality` is used only when `video_codec` is set and is not `copy` |
| `audio_only`, `audio_codec`, `audio_bitrate` | Audio output |
| `quality_preset` | `highest`, `high`, `medium`, `low`, `lowest`. **No effect.** The API accepts the value but does not use it |
| `clip_start`, `clip_end` | Download only one part |
| `live_recording`, `live_from_start`, `max_duration` | Live streams. `max_duration` limits live recordings only: on-demand videos are delivered, and billed, in full |
| `wait_for_live` | Wait for a scheduled stream. Sent to the API as `wait_for_video`. Leave it off for ordinary videos: the API then treats them as streams too |
| `download_subtitles`, `download_thumbnail` | Extra files. Do not rely on the thumbnail for YouTube |
| `folder`, `filename` | Destination path and name |
| `paused` | Create a Spotify show batch without starting it, so that you can rename its jobs first |
| `webhook_url`, `enable_progress_webhook` | Notifications to your URL |

- The storage field **Folder Name** is sent to the API as `base_folder`, the base folder of your files.
- An expression can give a number for a text option, or text for a number or a checkbox: the node converts it. A value that it cannot convert is sent as it is, and the API refuses it.
- With `best`, the node sends no resolution and the API uses its default.
- Options that are off or empty are not sent, nor is a `max_duration` of 0. You cannot use the node to send an explicit `false`.
- Bulk creation has no `webhook_url`, `paused` or `enable_progress_webhook` option. The file name is set for each URL.

## Trigger node

The trigger receives `POST` requests from Tornado API.

1. Add **Tornado API Trigger** to a workflow and copy its production URL.
2. Activate the workflow.
3. Set this URL as `webhook_url` when you create a job.

The node does not register the URL for you.

| Event | Passes when |
|---|---|
| `all` | Always |
| `completed` (default) | `type` is `job_completed` |
| `failed` | `type` is `job_failed` or `job_warning` (refused content: private, geo-blocked) |
| `skipped` | `type` is `job_skipped` |
| `batch_completed` | `type` is `batch_completed` |
| `progress` | `type` is `progress` |

To receive several of these events in one workflow, choose `all` and filter on `type` with an **IF** node. The [webhook documentation](https://docs.tornadoapi.io/features/webhooks) describes the main events. With `all`, the workflow also starts on `job_processing`, and on `alert_retry_failure`, sent when an attempt fails and the job continues. Keep the types you want: do not treat every other type as a failure.

**Endpoint created in the Tornado dashboard.** You can also give the URL of the trigger to such an endpoint, for all the jobs of your organization. Its notifications look like `{ "event": "job.completed", "data": { "job_id": "..." } }`. The trigger copies the content of `data` to the top level and adds the matching `type` (`job_completed`), so `{{ $json.job_id }}` works in both cases. The dashboard sends no event for a skipped job or a finished batch: for a batch, use `webhook_url`.

Two optional filters keep one job (`jobId`) or one batch (`batchId`). Among the notifications sent to the `webhook_url` of a job, only `batch_completed` carries a `batch_id`, so the batch filter drops the others. Apart from the additions above, the output is the received JSON body.

**The trigger does not verify who sent the request**: neither the key nor the signature of an endpoint is checked. Treat its content as untrusted. Before an important action, use **Get Status** with the received job ID and rely on that answer.

The trigger answers 200 to a notification that the filters exclude, without starting the workflow. It answers 400 to a body that is not a Tornado notification, even with `all`.

## Output and errors

- Each input item gives one output item. A list is returned inside one item, so use **Split Out** to handle each entry.
- With **Continue On Fail**, a failed item gives `{ "error": "<message>", "message": "<explanation of the API>" }`. `message` is absent when the API gave no explanation. The next items still run.
- Without it, the node stops with an n8n error that shows the explanation of the API.
- The node does not retry. Use **Retry On Fail** in the node settings for read operations only. Never use it on **Create**, **Create Bulk** or **Retry**: n8n runs the whole node again, so the items that had already succeeded are created and billed a second time. Use **Continue On Fail**, look at **List** (set `limit` to 100, and use `offset` to read further), then submit only the items in error.
- The action node does not wait for a download to finish. Use the trigger, or a loop with **Wait** and **Get Status**.

| Symptom | Check |
|---|---|
| Credential test fails | API key and `baseUrl` |
| Dashboard operations fail | Expected: see [Dashboard](#dashboard) |
| Unexpected 404 | Wrong ID |
| Trigger never runs | Workflow active, production URL used, URL reachable from the internet, event and ID filters |
| Option has no effect | Its value is empty, off, or `best`; or it is `quality_preset` |

## Compatibility

| Item | Value in the code |
|---|---|
| Package version | `1.4.0` |
| n8n nodes API version | `1` |
| Peer dependency | `n8n-workflow`, any version |
| Development version | `n8n-workflow` `^2.10.0`, TypeScript `^5.3.0` |
| AI agents | Both nodes set `usableAsTool: true` |

The peer dependency accepts any version, so npm will not warn about an old n8n. The repository does not state a minimum version. Test yours before an upgrade.

When a node is available to an AI agent, the agent may call operations that create jobs, delete files or change storage. Give it only the operation it needs.

## Build and test

```bash
npm ci
npm test
```

| Script | Command | Effect |
|---|---|---|
| `build` | `n8n-node build` | Writes `dist/` |
| `dev` | `tsc --watch` | Recompiles TypeScript on change |
| `lint`, `lintfix` | `n8n-node lint` | Checks, or fixes, the rules for community nodes |
| `format` | `prettier` | Rewrites `nodes` and `credentials` |
| `test` | lint, build, then `node --test` | Everything above, and the unit tests. They call neither n8n nor the API |

To try the node in a container, build first:

```bash
npm ci
npm run build
docker compose up --build
```

The `Dockerfile` copies the folder and installs production dependencies. It does not compile the code, and `dist/` is not in Git. Without the build step, n8n finds no node. The base image is `n8nio/n8n:latest`, so its version can change between builds.

`docker-compose.yml` keeps `/home/node/.n8n` in a named volume, and the node is installed under that folder. Docker fills the volume from the image only when the volume is empty. After a change to the node, remove the test volume (`docker compose down -v`) before you build again. This deletes the test workflows and credentials. This setup turns off secure cookies, so use it on your own machine only.

## Publish

The repository has no automated release.

1. Update `version` in `package.json` and refresh `package-lock.json`.
2. Date the version in `CHANGELOG.md`, then run `npm test`.
3. Test in a local n8n: credential test, Get Metadata, one short Create, Get Status, and the trigger.
4. Run `npm pack --dry-run`. The archive should contain `dist/`, `package.json`, the README and the changelog.
5. Run `npm publish`. The `prepublishOnly` script runs `npm test` again and stops the publication if it fails.
6. Install the published version in a clean n8n.

npm does not let you reuse a version number. To fix a bad release, publish a new version.

## Change safely

| Change | Update together |
|---|---|
| New operation | Operation list, its parameters with `displayOptions`, the request in `execute`, and the README |
| New option for jobs | `JOB_OPTIONS`, with its type and its API name if different, then **Create** and **Create Bulk** if both support it |
| Rename an operation or parameter | Avoid it. Saved workflows store the internal names. Keep the old value and add a new one |
| Credential field | `credentials/TornadoApi.credentials.ts` and the nodes that read it |
| New node file | The `n8n.nodes` list in `package.json` |
| Trigger event | `EVENTS`, with the `type` values that it accepts |
| Any change that alters a saved workflow | `CHANGELOG.md` |
