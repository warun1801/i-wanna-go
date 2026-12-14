# I wanna go — BLR

A **Hi-Fi Rush** inspired dark-mode Bangalore spot tracker with:
- All **76** curated Bangalore spots pre-loaded with **194** optimized WebP photos (1–3 photo carousel per spot + **See All on Google Photos ↗**)
- Cel-shaded dark comic panels, tilted `VISITED` / `WANNA GO` stamps, area/category/My Rating/Google ★ filters, quick toggles, search, sort & **Random Pick**
- `0.5`-increment `/10` ratings (`1.0` to `10.0`) and auto-saving personal notes
- **Turso (Free Hosted SQLite)** backend via `/api/places` — auto-creates the schema and auto-seeds all 76 spots on first load, syncing ratings, notes, and `/admin` edits across all devices (gracefully falls back to `localStorage` when running locally without DB env vars)
- Dedicated **`/admin`** page with **Google Maps search & link pasting**, bulk import, and **Vercel Blob** (`+ Upload Photo`) support

---

## 1. Deploy to Vercel + Connect Free Turso SQLite (3 Minutes)

1. Push this repository to GitHub and import it at [vercel.com/new](https://vercel.com/new) (no build command or framework preset needed).
2. Create a free SQLite database at [turso.tech](https://turso.tech) (no credit card required, 5 GB free):
   - Create a database (e.g., `i-wanna-go-blr`, choose a nearby region like Mumbai `bom`).
   - Copy the **Database URL** (`libsql://...`) and generate an **Auth Token**.
3. In **Vercel → Project Settings → Environment Variables**, add:
   - `TURSO_DATABASE_URL` — your Turso `libsql://...` URL
   - `TURSO_AUTH_TOKEN` — your Turso auth token
   - `ADMIN_PIN` *(recommended)* — a short PIN so only you can edit ratings/notes or add/delete spots on your public site
   - `GOOGLE_PLACES_API_KEY` *(optional)* — powers live Google Maps search in `/admin`
4. *(Optional)* To enable **+ Upload Photo** in `/admin`, open **Vercel → Storage → Create Database → Blob** (free 1 GB on Hobby) and connect it to your project — Vercel auto-adds `BLOB_READ_WRITE_TOKEN`.
5. Redeploy! On the very first visit, `/api/places` automatically creates the `places` SQLite table and seeds all 76 spots. `/admin` will show **`SQLITE SYNC: LIVE`** in the header.

---

## 2. Local Development

```bash
npm install
npm run dev
# Opens http://localhost:8080 and http://localhost:8080/admin
```

To test the SQLite API locally against a local file database:

```bash
TURSO_DATABASE_URL=file:./local.db npm run dev
```

To re-sync `js/places-data.js` after editing `data/places-input.json`:

```bash
npm run sync-data
```
