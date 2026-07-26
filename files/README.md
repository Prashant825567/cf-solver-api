# Zoya Backend

Production backend for the Zoya Android app. Uses **your own Telegram account's
Saved Messages** as unlimited file storage, **Turso** for file metadata, and
**Firestore** purely as an accessKey lookup table (no file data ever touches
Firestore).

```
Android App
   ↓ (sends accessKey + file)
Render Backend
   ↓ verify accessKey (Firestore)
   ↓ upload to Telegram Saved Messages (GramJS)
   ↓ save metadata (Turso)
   ↓ return { id, messageId, fileName }
```

Users of the Android app **never** touch Telegram directly — no login, no OTP.
Only your own Telegram account (via `STRING_SESSION`) is ever used.

---

## Folder structure

```
src/
  config/       env loading, Firebase init, Turso client
  telegram/     GramJS client, upload/fetch/stream/delete logic
  database/     Turso schema + parameterized query repository
  firestore/    accessKey verification
  middleware/   auth, rate limiting, multer, error handling, logging
  routes/       one file per endpoint group
  controllers/  HTTP request/response handling
  services/     business logic (orchestrates telegram + database)
  models/       file record shape builder
  utils/        logger, AppError, asyncHandler, mime helpers
  index.js      app entrypoint
```

---

## 1. Firestore setup

Single collection, **document ID = the accessKey itself**:

```
accessKeys (collection)
  └── "ZOYA_RAJ_001"        <- document ID
        ├── name:     "Prashant"
        ├── enabled:  true
        └── deviceId: ""
```

Firestore contains **nothing else** — no file metadata, ever.

## 2. Turso setup

```bash
turso db create zoya-db
turso db show zoya-db --url        # -> TURSO_DATABASE_URL
turso db tokens create zoya-db     # -> TURSO_AUTH_TOKEN
```

The `files` table is created automatically on first boot (`src/database/migrate.js`
runs `schema.sql`) — you don't need to run anything manually.

## 3. Get your GramJS STRING_SESSION

Run this **once, locally** (not on Render):

```js
const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");
const input = require("input"); // npm i input

(async () => {
  const client = new TelegramClient(new StringSession(""), API_ID, API_HASH, {
    connectionRetries: 5,
  });
  await client.start({
    phoneNumber: async () => await input.text("Phone: "),
    password: async () => await input.text("2FA Password: "),
    phoneCode: async () => await input.text("OTP: "),
    onError: (err) => console.log(err),
  });
  console.log("STRING_SESSION:");
  console.log(client.session.save());
})();
```

Copy the output into `STRING_SESSION`.

## 4. Firebase service account

Firebase Console → Project Settings → Service Accounts → Generate new private
key → paste the **entire JSON as a single-line string** into `FIREBASE_SERVICE_ACCOUNT`.

---

## Deploy to Render

1. Push this repo to GitHub
2. Render Dashboard → New + → Web Service → connect repo
   (or use the included `render.yaml` with "New + → Blueprint")
3. Add all environment variables from `.env.example` in the Render dashboard
4. Deploy — check **Logs** for:
   ```
   ✅ Telegram (GramJS) connected as: yourname (id: 123456789)
   ✅ Firebase Admin initialized
   ✅ Turso schema migrated (files table ready)
   🚀 Zoya backend running on port 10000 (production)
   ```

### ⚠️ Render free tier spin-down
Render's free Web Service sleeps after ~15 min of no HTTP traffic. Use a free
uptime pinger (e.g. https://cron-job.org, no card needed) to hit
`GET /health` every 5–10 minutes to keep it awake.

---

## API Reference

All endpoints except `/health` require `accessKey` — as a body field (POST/PATCH)
or query param (GET/DELETE), since streaming/image/pdf URLs are used directly
in `<video>`/`<img>` tags which can't send custom headers or JSON bodies.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health check (public) |
| POST | `/upload` | Upload a file |
| GET | `/files` | List files (paginated, folder filter) |
| GET | `/files/:id` | Get single file metadata |
| GET | `/download/:id` | Force-download a file |
| GET | `/stream/:id` | Stream video/audio (Range support) |
| GET | `/image/:id` | Inline image view |
| GET | `/pdf/:id` | Inline PDF view |
| DELETE | `/delete/:id` | Delete file (Telegram + Turso) |
| PATCH | `/rename/:id` | Rename (Turso metadata only) |
| PATCH | `/move/:id` | Move to a different folder |
| GET | `/search` | Search by filename |
| GET | `/recent` | Recently uploaded files |
| GET | `/stats` | Storage stats for this accessKey |

### POST /upload
`multipart/form-data`: `accessKey`, `file`, `folder` (optional, defaults to `"root"`)

```json
201 {
  "success": true,
  "id": "uuid",
  "messageId": 12345,
  "fileName": "Movie.mp4"
}
```

### GET /files?accessKey=ZY-8XK29A&folder=Movies&page=1&limit=20
```json
200 {
  "success": true,
  "files": [ { "id": "...", "fileName": "Movie.mp4", "folder": "Movies", ... } ],
  "pagination": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

### GET /stream/:id?accessKey=...
Standard `Range`-aware streaming. Use directly as a `<video src="...">` source.

### PATCH /rename/:id
Body: `{ "accessKey": "...", "newFileName": "NewName.mp4" }` — updates Turso only,
the file on Telegram is untouched.

### PATCH /move/:id
Body: `{ "accessKey": "...", "newFolder": "Documents" }`

### DELETE /delete/:id?accessKey=...
Deletes from Telegram Saved Messages **and** removes the Turso row.

### GET /search?accessKey=...&q=movie&page=1&limit=20
### GET /recent?accessKey=...&limit=10
### GET /stats?accessKey=...
```json
200 {
  "success": true,
  "stats": {
    "fileCount": 42,
    "totalSize": 5368709120,
    "byFolder": [ { "folder": "Movies", "count": 10, "size": 4294967296 } ],
    "byMimeType": [ { "mimeType": "video/mp4", "count": 8 } ]
  }
}
```

---

## How messageId lookup works (no history search)

When a file is uploaded, the Telegram `message.id` returned by GramJS is saved
as `telegramMessageId` in Turso, alongside the row's own `id` (UUID).

Every later operation (download, stream, image, pdf, delete) does:

```
GET /stream/:id
  → look up Turso row by (id, accessKey)
  → read telegramMessageId from that row
  → client.getMessages("me", { ids: [telegramMessageId] })   <- direct lookup
  → return the file
```

This is a **direct, indexed fetch** — the backend never scrolls or searches
through Telegram chat history, regardless of how many files exist.

---

## Security notes
- `API_ID` / `API_HASH` / `STRING_SESSION` / Firestore credentials never leave
  the server — the Android app only ever talks to your Render backend.
- Every route (except `/health`) verifies `accessKey` against Firestore before
  touching Telegram or Turso.
- All Turso queries are scoped to `accessKey` (users can only read/modify their
  own files) and fully parameterized (no SQL injection).
- Helmet + CORS + rate limiting are enabled globally.
- Multer enforces a max upload size (`MAX_FILE_SIZE_BYTES`, default 2GB).
