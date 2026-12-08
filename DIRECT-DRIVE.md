# Spec Photo direct batch intake preview

After the final camera shot, tap Done, enter the mold or part as the folder name, then tap Done to submit. After the app has a valid Drive connection the photos upload without opening Android Share. The app confirms when the entire batch is queued; only then can you close the app while editing runs elsewhere. A connection can expire and ask for reconnect; a locally saved incomplete batch retries without re-creating copies in Drive.

Unconfigured builds retain the existing manual handoff. The existing production editor is not changed by this preview.

## Configure Google in a user-controlled project

1. Enable Google Drive API and Google Picker API. Configure consent for the named test user before testing.
2. Create a Web OAuth Client for the official GitHub Pages origin and a Picker API key restricted to the same website and the Picker API. Use the project number associated with that OAuth client and the per-file `drive.file` scope. See https://developers.google.com/workspace/drive/picker/guides/web-picker.
3. Put only the Web client ID, project number and restricted Picker key in `js/drive-config.js`. Never put OAuth client secrets, access tokens or refresh tokens into Git. This frontend stores access tokens in memory only and holds no refresh token.
4. In **Studio batch**, connect Drive and select **DCT → Spec Photos → Originals**. Verify the test on an owner-approved photo before promoting.

The worker checks for the exact ready marker in each named folder before reading any originals. The marker lists that batch's source IDs, not stamp text or image bytes. The agent stamps edited copies from the folder name; it does not alter the originals.

Local test: `node tests/spec-studio-batch.mjs`.
