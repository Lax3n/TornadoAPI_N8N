# 🌪️ Tornado API for n8n

Every operation, parameter and event: [GUIDE.md](https://github.com/Lax3n/TornadoAPI_N8N/blob/main/GUIDE.md).

Download YouTube videos & Spotify podcasts directly in your n8n workflows.

Updating from an earlier version? Some saved workflows change behaviour: read the [changelog](https://github.com/Lax3n/TornadoAPI_N8N/blob/HEAD/CHANGELOG.md) first.

## What's New in v1.1.0

- **🎬 Video Clipping**: Extract segments with `clip_start` and `clip_end` timestamps
- **📺 Live Stream Recording**: Record live streams with `live_recording`, `live_from_start`, `max_duration`
- **📊 Resolution Selection**: Limit quality with `max_resolution` (4K, 1080p, 720p, etc.)
- **🔔 Enhanced Webhook Trigger**: New events (`batch_completed`, `progress`) and `job_id` filter
- **⚡ Progress Webhooks**: Get real-time updates during download/mux/upload stages

## Installation

### Via npm (recommended)
```bash
cd ~/.n8n/custom
npm install n8n-nodes-tornado-api
```

### Via Docker
```bash
docker run -it --rm -p 5678:5678 \
  -v n8n_data:/home/node/.n8n \
  -v /path/to/n8n-nodes-tornado-api:/home/node/.n8n/custom/n8n-nodes-tornado-api \
  n8nio/n8n
```

---

## Credentials Setup

1. Go to **Credentials** → **New**
2. Search for **Tornado API**
3. Enter your API Key (starts with `sk_`)
4. Base URL: `https://api.tornadoapi.io` (default)

---

## Operations

### Job → Create

Creates a download job. Returns immediately with a `job_id`.

**Input:**
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| URL | string | ✅ | YouTube or Spotify URL |
| Format | select | ❌ | mp4, mkv, webm, mov |
| Video Codec | select | ❌ | copy, h264, h265, vp9 |
| Audio Codec | select | ❌ | copy, aac, opus, mp3 |
| Audio Bitrate | select | ❌ | 64k to 320k |
| Video Quality | number | ❌ | CRF 0-51 (lower = better) |
| Filename | string | ❌ | Custom filename |
| Folder | string | ❌ | S3 folder prefix |
| Webhook URL | string | ❌ | Notification URL |
| Audio Only | boolean | ❌ | Extract audio only |
| Download Subtitles | boolean | ❌ | Download subtitles |
| Download Thumbnail | boolean | ❌ | Download thumbnail |
| Quality Preset | select | ❌ | highest, high, medium, low, lowest |
| Max Resolution | select | ❌ | best, 2160, 1440, 1080, 720, 480, 360 |
| Clip Start | string | ❌ | Start timestamp (HH:MM:SS or seconds) |
| Clip End | string | ❌ | End timestamp (HH:MM:SS or seconds) |
| Live Recording | boolean | ❌ | Enable live stream mode |
| Live From Start | boolean | ❌ | Record from stream beginning |
| Max Duration | number | ❌ | Max recording duration (seconds) |
| Wait for Live | boolean | ❌ | Wait for scheduled streams. Leave it off for ordinary videos |
| Enable Progress Webhook | boolean | ❌ | Receive progress updates |

**Output (YouTube):**
```json
{
  "job_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Output (Spotify Show):**
```json
{
  "batch_id": "550e8400-e29b-41d4-a716-446655440001",
  "total_episodes": 142,
  "episode_jobs": ["job-1", "job-2", "..."]
}
```

---

### Job → Get Status

Check the current status of a job.

**Input:**
| Field | Type | Required |
|-------|------|----------|
| Job ID | string | ✅ |

**Output:**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "url": "https://youtube.com/watch?v=...",
  "status": "Completed",
  "s3_url": "https://your-bucket.s3.amazonaws.com/videos/video.mp4?X-Amz-Algorithm=...",
  "step": "Finished",
  "error": null
}
```

---

### Usage and Dashboard

Use **Account → Get Usage** to read your usage with your API key.

The operations of the **Dashboard** resource do not work: the dashboard only answers a signed-in user, not an API key. They stay in the node so that saved workflows still open, and they fail with a message that names the operation to use instead: **Account → Get Usage**, **Job → List** or **Batch → Get Status**.

---

## 🔔 Webhook Trigger (NEW events in v1.1.0)

Listen for Tornado events in real-time.

| Event | Description |
|-------|-------------|
| Job Completed | When a job finishes successfully |
| Job Failed | When a job fails or its content is refused |
| Job Skipped | When a job is skipped because its content cannot be processed (protected Spotify episode) |
| Batch Completed | When all episodes in a batch are done |
| Progress Update | Real-time progress (downloading, muxing, uploading) |
| Any Event | Trigger on all events |

**Filter Options:**
- Filter by Job ID
- Filter by Batch ID

Give the URL of the trigger to Tornado in one of two ways:
- as the **Webhook URL** of a job: its notifications look like the example below;
- as an endpoint in the Tornado dashboard, for all the jobs of your organization. Its notifications look like `{ "event": "job.completed", "data": { "job_id": "..." } }`. The trigger adds the content of `data` and the matching `type` (`job_completed`) at the top level, so `{{ $json.job_id }}` works in both cases. It does not check the key or the signature of the endpoint. The dashboard sends no event for a skipped job.

The trigger answers 400 to any other body.

**Example Progress Webhook Payload:**
```json
{
  "type": "progress",
  "job_id": "550e8400-...",
  "stage": "muxing",
  "progress_percent": 33
}
```

---

## 📦 S3 Storage - How It Works

### Default Flow

```
1. You create a job → Tornado downloads the video
2. Video is uploaded to S3 → Tornado generates a presigned URL
3. You get the s3_url → Valid for 24 hours
```

### The `s3_url` Field

When a job completes, you receive a **presigned S3 URL**:

```json
{
  "s3_url": "https://bucket.s3.region.amazonaws.com/videos/my-video.mp4?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=...&X-Amz-Signature=..."
}
```

This URL:
- ✅ Can be downloaded directly (no auth needed)
- ✅ Works in browsers, wget, curl
- ✅ Valid for **24 hours**
- ❌ Expires after 24h (request new URL via Get Status)

### Using s3_url in n8n

**Download the file:**
```
HTTP Request node:
- Method: GET
- URL: {{ $json.s3_url }}
- Response: File
```

**Send to user:**
```
Telegram/Slack/Discord node:
- File URL: {{ $json.s3_url }}
```

**Save to Google Drive:**
```
Google Drive node:
- Upload from URL: {{ $json.s3_url }}
```

---

## 🔄 Workflow Examples

### Example 1: Simple YouTube Download with Polling

Use n8n's **Wait** and **IF** nodes to poll for job completion:

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   Trigger   │ →  │ Tornado API │ →  │    Wait     │ →  │ Tornado API │ →  │     IF      │
│  (Manual)   │    │ Job:Create  │    │  (5 sec)    │    │ Job:Status  │    │ Finished?   │
└─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘
                         │                                      ▲                  │
                         ▼                                      │                  ▼
                   { job_id: ... }                         Loop back         { status, s3_url }
```

**Node 1 - Tornado API (Create):**
- Resource: Job
- Operation: Create
- URL: `https://youtube.com/watch?v=dQw4w9WgXcQ`

**Node 2 - Wait:**
- Wait Time: 5 seconds

**Node 3 - Tornado API (Get Status):**
- Resource: Job
- Operation: Get Status
- Job ID: `{{ $('Tornado API').item.json.job_id }}`

**Node 4 - IF:**
- Condition: `{{ !['Pending', 'Processing'].includes($json.status) }}` is true
- True: The job is over. Use `s3_url` if `status` is `Completed`, handle the error otherwise
- False: Loop back to Wait node

Do not loop until the status is `Completed`: a failed job never reaches it, and the workflow would never stop.

---

### Example 2: Download + Send to Telegram

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│  Telegram   │ →  │ Tornado API │ →  │    Wait     │ →  │ Tornado API │ →  │  Telegram   │
│  Trigger    │    │ Job:Create  │    │  + Loop     │    │ Job:Status  │    │ Send Video  │
└─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘
```

**Telegram Trigger:** Receives YouTube URL from user
**Tornado Create:** URL = `{{ $json.message.text }}`
**Wait + Loop:** Poll every 5 seconds until the job is over, as in Example 1
**Telegram Send:** Video URL = `{{ $json.s3_url }}`

---

### Example 3: Batch Spotify Podcast

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   Trigger   │ →  │ Tornado API │ →  │  Split Out  │ →  │ Tornado API │
│             │    │ Job:Create  │    │             │    │ Job:Status  │
└─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘
                         │                                      │
                         ▼                                      ▼
                   { batch_id: ...,                    (with Wait + Loop
                     episode_jobs: [...] }              for each job)
```

**Tornado Create:**
- URL: `https://open.spotify.com/show/...`
- Folder: `my-podcast`

**Split Out:** (one item per episode)
- Fields To Split Out: `episode_jobs`

**Tornado Get Status (with Wait + Loop):**
- Job ID: `{{ $json.episode_jobs ?? $json.id }}` (`id` is the job ID on the next passes)
- Loop until the job is over, as in Example 1

---

### Example 4: Configure Custom S3 Bucket + Download

Use your own S3 bucket (AWS, Cloudflare R2, MinIO):

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   Manual    │ →  │ Tornado API │ →  │ Tornado API │ →  │    Wait     │
│   Trigger   │    │ Storage:    │    │ Job:Create  │    │  + Loop     │
│             │    │ Configure S3│    │             │    │             │
└─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘
                         │                                      │
                         ▼                                      ▼
                   Bucket linked!                    s3_url points to
                                                    YOUR bucket!
```

**Node 1 - Tornado API (Configure S3):**
- Resource: **Storage**
- Operation: **Configure S3**
- Endpoint URL: `https://s3.us-east-1.amazonaws.com`
- Bucket Name: `my-videos-bucket`
- Region: `us-east-1`
- Access Key ID: `AKIA...`
- Secret Access Key: `********`
- S3 Options → Folder Name (optional): base folder of your files, `videos` by default

**Node 2 - Tornado API (Create Job):**
- Resource: Job
- Operation: Create
- URL: `https://youtube.com/watch?v=...`

**Node 3 - Wait + Loop:**
- Use n8n Wait node (5 seconds) + Get Status + IF node to poll until completed

**Output (when completed):**
```json
{
  "status": "Completed",
  "s3_url": "https://my-videos-bucket.s3.us-east-1.amazonaws.com/videos/video.mp4?X-Amz-..."
}
```

---

### Example 5: Cloudflare R2 Setup

```
┌─────────────┐
│ Tornado API │
│ Storage:    │
│ Configure S3│
└─────────────┘
```

**Settings for R2:**
- Resource: **Storage**
- Operation: **Configure S3**
- Endpoint URL: `https://YOUR_ACCOUNT_ID.r2.cloudflarestorage.com`
- Bucket Name: `my-r2-bucket`
- Region: `auto`
- Access Key ID: (from R2 API Tokens)
- Secret Access Key: (from R2 API Tokens)

---

### Example 6: Reset to Default Storage

If you want to stop using your custom bucket:

```
┌─────────────┐
│ Tornado API │
│ Storage:    │
│ Delete S3   │
└─────────────┘
```

- Resource: **Storage**
- Operation: **Delete S3**

Files will be uploaded to Tornado's default storage again.

---

## 📊 Status Values

| Status | Description | s3_url |
|--------|-------------|--------|
| `Pending` | In queue | ❌ |
| `Processing` | Downloading/encoding | ❌ |
| `Completed` | Done! | ✅ |
| `Failed` | Error occurred | ❌ |
| `Warning` | Content refused (private, geo-blocked, etc.) | ❌ |
| `Skipped` | Content that cannot be processed | ❌ |
| `Cancelled`, `CancelledByAdmin` | Stopped before the end | ❌ |

Every status except `Pending` and `Processing` is final.

## 📍 Processing Steps

| Step | Description |
|------|-------------|
| `Queued` | Waiting in queue |
| `Downloading` | Fetching video/audio |
| `Muxing` | Combining with FFmpeg |
| `Uploading` | Sending to S3 |
| `Finished` | Complete |

---

## ⚠️ Error Handling

Use the **IF** node to handle errors:

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│ Tornado API │ →  │     IF      │ →  │   Success   │
│ Job:Status  │    │status=Done? │    │   Path      │
└─────────────┘    └─────────────┘    └─────────────┘
                         │
                         ▼ (else)
                   ┌─────────────┐
                   │   Error     │
                   │   Handler   │
                   └─────────────┘
```

**IF Condition:**
```
{{ $json.status }} == "Completed"
```

---

## 🛠️ Development

### Build from Source

```bash
git clone https://github.com/Lax3n/TornadoAPI_N8N
cd TornadoAPI_N8N
npm install
npm run build
```

### Local Testing

1. Build the node: `npm run build`
2. Link to n8n:
   ```bash
   # Windows
   mklink /D "%USERPROFILE%\.n8n\custom\n8n-nodes-tornado-api" "D:\path\to\n8n-nodes-tornado-api"

   # Linux/Mac
   ln -s /path/to/n8n-nodes-tornado-api ~/.n8n/custom/n8n-nodes-tornado-api
   ```
3. Start n8n: `n8n start`

### Watch Mode

```bash
npm run dev
```

Automatically rebuilds on file changes.

---

## 📦 Publishing to npm

To publish this node so others can install it via `npm install`:

### 1. Prerequisites

- npm account ([npmjs.com](https://www.npmjs.com/))
- Node.js 20+ installed

### 2. Login to npm

```bash
npm login
```

### 3. Update package.json

Ensure these fields are correct:
```json
{
  "name": "n8n-nodes-tornado-api",
  "version": "1.0.0",
  "description": "n8n node for Tornado API - Download YouTube videos & Spotify podcasts",
  "author": "Velys Software",
  "license": "MIT"
}
```

### 4. Publish

Describe the changes in `CHANGELOG.md`, then publish. `npm publish` first runs the lint, the build and the tests, and stops if one of them fails.

```bash
npm publish
```

### 5. Versioning

For updates:
```bash
npm version patch  # 1.0.0 → 1.0.1 (bug fixes)
npm version minor  # 1.0.0 → 1.1.0 (new features)
npm version major  # 1.0.0 → 2.0.0 (breaking changes)
npm publish
```

---

## ✅ n8n Community Verification (Optional)

To get your node listed in the official n8n integrations:

### 1. Requirements

- Node must be published on npm
- Must follow n8n node naming: `n8n-nodes-*`
- Include proper documentation
- Include icon (SVG or PNG)
- Pass basic functionality tests

### 2. Submit for Review

1. Go to [n8n Community Nodes](https://docs.n8n.io/integrations/community-nodes/)
2. Submit your node for review via their process
3. n8n team will review and potentially feature it

### 3. Benefits of Verification

- Listed in n8n's official integrations
- Discoverable in n8n node search
- Increased trust and visibility

---

## 🔗 Links

- [Tornado API](https://api.tornadoapi.io)
- [API Documentation](https://docs.tornadoapi.io)
- [Get API Key](https://api.tornadoapi.io/dashboard)
- [Support](mailto:support@velys.software)
