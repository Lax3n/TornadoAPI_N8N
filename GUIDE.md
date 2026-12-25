# Tornado API node for n8n: developer guide

Describes the code as of December 25, 2026 (commit `3337ef9`). It does not describe the package published on npm: npm also has a version 1.3.2, published on February 24, 2026, but that build is older than this code.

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
| `dashboardBaseUrl` | `https://dash.tornadoapi.io` | Dashboard operations |

The **Test** button calls `GET /usage` on `baseUrl`. It does not test `dashboardBaseUrl`.

Enter `baseUrl` without a trailing slash. The node removes a trailing slash from the dashboard URL only.

## Operations

### Job

| Operation | Request | Main parameters |
|---|---|---|
| Create (`create`) | `POST /jobs` | Video URL and options |
| Create Bulk (`createBulk`) | `POST /jobs/bulk` | List of URLs, optional filename for each |
| Get Status (`getStatus`) | `GET /jobs/{id}` | Job ID |
| List (`list`) | `GET /jobs` | `limit` (1 to 100, default 50), `offset`, `status` |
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

**These six operations do not work with an API key.** The dashboard routes require a signed-in dashboard session, and the node sends only `x-api-key`. Changing `dashboardBaseUrl` does not help. To read your usage, use **Account > `getUsage`** (`GET /usage`).

| Operation | Request |
|---|---|
| `getStats` | `GET /dashboard/stats` |
| `getDaily` | `GET /dashboard/daily` |
| `getCluster` | `GET /dashboard/cluster` |
| `getBilling` | `GET /dashboard/billing` |
| `getJobs` | `GET /dashboard/jobs` |
| `getBatches` | `GET /dashboard/batches` |

### Storage

| Provider | Configure | Delete | Path |
|---|---|---|---|
| S3-compatible | `configureS3` | `deleteS3` | `/user/s3` |
| Azure Blob | `configureBlob` | `deleteBlob` | `/user/blob` |
| Google Cloud Storage | `configureGcs` | `deleteGcs` | `/user/gcs` |
| Alibaba OSS | `configureOss` | `deleteOss` | `/user/oss` |

`configureBucket` and `resetBucket` are legacy operations. In this code they use `/user/s3`. In the package published on npm as 1.3.2 they still call `/user/bucket`, a route that the API no longer has, so they fail there. Their provider field has no effect. Use the S3 operations in new workflows.

These operations change the storage of the whole account, not of one job.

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
| `wait_for_live` | **No effect.** The API field is `wait_for_video`; the API ignores the name that the node sends |
| `download_subtitles`, `download_thumbnail` | Extra files. Do not rely on the thumbnail for YouTube |
| `folder`, `filename` | Destination path and name |
| `paused` | Create a Spotify show batch without starting it, so that you can rename its jobs first |
| `webhook_url`, `enable_progress_webhook` | Notifications to your URL |

- The storage field **Folder Name** has no effect either: the node sends `folder_name`, and the API reads `base_folder`.
- With `best`, the node sends no resolution and the API uses its default.
- Options that are off or empty are not sent. You cannot use the node to send an explicit `false`.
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
| `completed` (default) | `type` is `job_completed` and `status` is `Completed` |
| `failed` | **Never.** The node expects `job_completed` with the status `Failed`, but the API sends a failure as `job_failed`, and refused content as `job_warning` |
| `batch_completed` | `type` is `batch_completed` |
| `progress` | `type` is `progress` |

**To be told about failures, choose `all`** and add an **IF** node that keeps `job_failed`, `job_warning` and `job_skipped`. The [webhook documentation](https://docs.tornadoapi.io/features/webhooks) lists every event.

Two optional filters keep one job (`jobId`) or one batch (`batchId`). Only `batch_completed` carries a `batch_id`, so the batch filter drops every job event. The output is the received JSON body, unchanged.

**The trigger does not verify who sent the request.** Treat its content as untrusted. Before an important action, use **Get Status** with the received job ID and rely on that answer.

For an event that does not match, the node returns `noWebhookResponse: true` and sends no answer itself. Depending on the n8n version, the sender may wait until it times out. To avoid this, choose `all` and filter with an **IF** node.

## Output and errors

- Each input item gives one output item. A list is returned inside one item, so use **Split Out** to handle each entry.
- With **Continue On Fail**, a failed item gives `{ "error": "<message>" }`. The next items still run.
- Without it, the node stops with an n8n API error.
- The node does not retry. Use **Retry On Fail** in the node settings for read operations only. Never use it on **Create**, **Create Bulk** or **Retry**: n8n runs the whole node again, so the items that had already succeeded are created and billed a second time. Use **Continue On Fail**, look at **List**, then submit only the items in error.
- The action node does not wait for a download to finish. Use the trigger, or a loop with **Wait** and **Get Status**.

| Symptom | Check |
|---|---|
| Credential test fails | API key and `baseUrl` |
| Dashboard operations fail | Expected with an API key: use `getUsage` |
| Unexpected 404 | Trailing slash in `baseUrl`, or wrong ID |
| Trigger never runs | Workflow active, production URL used, URL reachable from the internet, event filter (`failed` never passes, see above) |
| Option has no effect | Its value is empty, off, or `best`; or it is `quality_preset`, `wait_for_live` or **Folder Name** |

## Compatibility

| Item | Value in the code |
|---|---|
| Package version | `1.3.2` |
| n8n nodes API version | `1` |
| Peer dependency | `n8n-workflow`, any version |
| Development version | `n8n-workflow` `^2.10.0`, TypeScript `^5.3.0` |
| AI agents | Both nodes set `usableAsTool: true` |

The peer dependency accepts any version, so npm will not warn about an old n8n. The repository does not state a minimum version. Test yours before an upgrade.

When a node is available to an AI agent, the agent may call operations that create jobs, delete files or change storage. Give it only the operation it needs.

## Build and test

```bash
npm ci
npm run lint
npm run build
```

| Script | Command | Effect |
|---|---|---|
| `build` | `n8n-node build` | Writes `dist/` |
| `dev` | `tsc --watch` | Recompiles TypeScript on change |
| `lint`, `lintfix` | `n8n-node lint` | Checks, or fixes, the rules for community nodes |
| `format` | `prettier` | Rewrites `nodes` and `credentials` |
| `test` | `n8n-node lint` | Same as `lint`. There are no unit tests |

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
2. Run the lint and the build.
3. Test in a local n8n: credential test, Get Metadata, one short Create, Get Status, and the trigger.
4. Run `npm pack --dry-run`. The archive should contain `dist/`, `package.json` and the README.
5. Run `npm publish`. The `prepublishOnly` script builds again.
6. Install the published version in a clean n8n.

npm does not let you reuse a version number. To fix a bad release, publish a new version.

## Change safely

| Change | Update together |
|---|---|
| New operation | Operation list, its parameters with `displayOptions`, the request in `execute`, and the README |
| New option for jobs | **Create** and **Create Bulk** if both support it |
| Rename an operation or parameter | Avoid it. Saved workflows store the internal names. Keep the old value and add a new one |
| Credential field | `credentials/TornadoApi.credentials.ts` and the nodes that read it |
| New node file | The `n8n.nodes` list in `package.json` |
| Trigger event | Event list and filter in `webhook` |
