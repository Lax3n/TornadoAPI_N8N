# Changelog

## 1.4.0 (unreleased)

- Saved workflows using the deprecated **Configure Bucket** and **Reset Bucket**
  operations keep their field names and now share the **Configure S3** and
  **Delete S3** request code. Both use `/user/s3`. Select the S3 operations
  for new workflows.
- Configure S3 now sends the saved Folder Name as `base_folder`, the field expected by the API.
