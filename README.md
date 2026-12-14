<p align="center">
  <img src="assets/brand/logo-512.png" alt="I wanna go — BLR Logo" width="132" />
</p>

<h1 align="center">I wanna go — BLR</h1>

<p align="center">
  A dark-mode, <strong>Hi-Fi Rush</strong> cel-shaded personal spot tracker for cafes, eateries, bakeries, ramen bars, and hangouts across Bengaluru.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/BLR%20Spots-76-FF6B1A?style=for-the-badge&labelColor=131620" alt="76 BLR Spots" />
  <img src="https://img.shields.io/badge/Photos-194%20WebP-C6FF00?style=for-the-badge&labelColor=131620" alt="194 Photos" />
  <img src="https://img.shields.io/badge/DB-Turso%20SQLite-00E5FF?style=for-the-badge&labelColor=131620" alt="Turso SQLite" />
  <img src="https://img.shields.io/badge/Deploy-Vercel%20Ready-FFFFFF?style=for-the-badge&labelColor=131620" alt="Vercel Ready" />
</p>

---

## Live Demo Walkthrough

<p align="center">
  <img src="assets/brand/demo.gif" alt="I wanna go — BLR animated walkthrough" width="900" />
</p>

---

## Screenshots

### Main Grid & Filters
Cel-shaded dark comic cards with tilted `VISITED` / `WANNA GO` stamps, `0.5`-step `/10` ratings, quick vibe chips, neighborhood & Google ★ filters, `WITH VIDEO` toggle, and **Random Pick**.

<p align="center">
  <img src="assets/brand/preview-grid.png" alt="I wanna go — BLR Main Grid" width="900" />
</p>

### Spot Detail Drawer & Google Maps `/admin`

| Spot Detail Drawer (Carousel, Reviews Vibe & Reels) | `/admin` (Google Maps Finder & Bulk Feed) |
| :---: | :---: |
| <img src="assets/brand/preview-drawer.png" alt="Spot Detail Drawer with Photo Carousel" width="440" /> | <img src="assets/brand/preview-admin.png" alt="Admin Page with Google Maps Search" width="440" /> |

---

## Features

- **76 Curated Bengaluru Spots (`194` Real Photos)** — Optimized `420×280` WebP photos split for instant loading, with a **1–3 photo carousel** per spot and a one-click **See All on Google Photos ↗** link.
- **Videos & Reels Support** — Attach up to 3 videos per spot directly from the drawer or `/admin` (YouTube, YouTube Shorts, Instagram Reels, direct `.mp4`/`.webm` URLs, or **+ Upload Video** via Vercel Blob), plus a `▶ VID` card badge and `WITH VIDEO` filter.
- **Half-Step `/10` Ratings & Auto-Saving Notes** — Rate visited spots in `0.5` increments (`1.0` to `10.0`), flip `VISITED` / `WANNA GO` status, and jot down dish recommendations.
- **Fast Multi-Filter Search & Random Pick** — Filter by neighborhood (`Indiranagar`, `Koramangala`, `Whitefield`, etc.), vibe category, your rating, Google ★ rating, `HAS NOTES`, `TOP RATED (8.5+)`, `WITH PHOTO`, or `WITH VIDEO`.
- **Google Maps `/admin` Panel** — Search any Bangalore spot or paste a `maps.app.goo.gl` link to auto-fill photos, address, description, and Google rating, or paste a whole list into **Bulk Feed**.
- **Free Turso SQLite + Vercel Blob Sync** — `/api/places` auto-creates the SQLite table and seeds all 76 spots on first load, syncing ratings, notes, videos, and `/admin` edits across all devices (and gracefully falls back to `localStorage` when running locally without DB credentials).

---

## 1. Deploy to Vercel + Connect Free Turso SQLite (3 Minutes)

1. Import this repository at [vercel.com/new](https://vercel.com/new) (no build command or framework preset needed).
2. Create a free SQLite database at [turso.tech](https://turso.tech) (no credit card required, 5 GB free):
   - Create a database (e.g. `i-wanna-go-blr`, choose a nearby region like Mumbai `bom`).
   - Copy the **Database URL** (`libsql://...`) and generate an **Auth Token**.
3. In **Vercel → Project Settings → Environment Variables**, add:
   - `TURSO_DATABASE_URL` — your Turso `libsql://...` URL
   - `TURSO_AUTH_TOKEN` — your Turso auth token
   - `ADMIN_PIN` *(recommended)* — a short PIN so only you can edit ratings/notes or add/delete spots on your public site
   - `GOOGLE_PLACES_API_KEY` *(optional)* — powers live Google Maps search in `/admin`
4. *(Optional)* To enable **+ Upload Photo** and **+ Upload Video** in `/admin`, open **Vercel → Storage → Create Database → Blob** (free 1 GB on Hobby) and connect it to your project — Vercel auto-adds `BLOB_READ_WRITE_TOKEN`.
5. Redeploy! On the first visit, `/api/places` automatically creates the `places` SQLite table and seeds all 76 spots. `/admin` will show **`SQLITE SYNC: LIVE`** in the header.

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
