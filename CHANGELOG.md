# Changelog

## 1.4.0 (unreleased)

No parameter, option or operation is removed or renamed. Some saved workflows change behaviour.

### Check your saved workflows

- **Folder Name** (Configure S3, Azure Blob, GCS and OSS) is now applied. It was sent under a name that
  the API ignores, so files went to the default base folder. The next time the operation runs, new files
  go to the folder you entered.
- **Job Failed** in the trigger now starts the workflow. It never did before. It also starts for a refused
  content (private, geo-blocked).
- **Wait for Live** is now applied. A box that is already ticked had no effect; the API now treats every
  job of that node as a scheduled stream, even an ordinary video, and downloads it another way. Untick
  it if the node does not wait for streams.
- A **Clip End** of `0`, from an expression, is now sent and refused by the API. It used to be dropped,
  so the clip had no end.
- A **Max Duration** that is negative or that the node cannot read (`2h`), from an expression, is now sent
  and refused by the API. It used to be dropped, so the recording had no limit.
- **Dashboard** operations fail with a message that names the operation to use instead. They never worked:
  the dashboard does not accept an API key.
- The trigger answers 400 to a body that is not a Tornado notification, also with **Any Event**.

### Fixed

- **Configure Bucket (Legacy)** and **Reset Bucket (Legacy)** use `/user/s3`. The `/user/bucket` route that
  version 1.3.2 calls is removed from the API. Select **Configure S3** and **Delete S3** in new workflows.
- Expressions can give a number for a text option, or text for a number or a checkbox.
- An API refusal shows its explanation.
- The trigger answers 200 to a notification that its filters exclude. It gave no answer before, and the API
  sent the notification again.

### Added

- **Job Skipped** in the trigger.
- The trigger reads the notifications of the endpoints created in the Tornado dashboard.
- **Cancelled** and **Skipped** in the status filter of Job: List.
