# Garud Drishti — Evidence-Based Delay Tracking & Fault-Attribution Platform

Garud Drishti is an offline-first Progressive Web App (React + Tailwind + Leaflet + IndexedDB) and FastAPI backend designed for Indian MSME exporters, coastal logistics carriers, and mid-size ports (such as New Mangalore Port) using mobile phone cameras and zero extra hardware.

## Fast Split Deployment (GitHub + Render + Vercel — 5-Hour Sprint Guide)

Deploy the frontend over HTTPS on **Vercel** and the FastAPI backend on **Render** so your laptop and mobile phone can run live two-party QR handshakes, WebSocket alerts, and IndexedDB offline sync across **different Wi-Fi networks or mobile data**.

### 1. Push Repository to GitHub
Push the project (containing `backend/` and `frontend/`) to a GitHub repository.

### 2. Deploy Backend on Render
1. In **Render Dashboard**, click **New + -> Web Service** and connect your GitHub repo (reference config: `backend/render.yaml`).
2. Configure the service:
   - **Root Directory:** `backend`
   - **Runtime:** `Python 3`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/health`
3. Add **Environment Variables** in Render:
   - `PYTHON_VERSION`: `3.11.9`
   - `DATABASE_URL`: `sqlite:///./garud_drishti.db` (zero-config fast start; auto-seeds demo data on boot) **or** a PostgreSQL URL (`postgresql+psycopg2://...` / Render Managed Postgres `postgres://...`)
   - `CORS_ORIGINS`: `*` (or your Vercel URL once created, e.g. `https://garud-drishti.vercel.app`)
   - `SECRET_KEY`: random secret string
   - `QR_SIGNING_SECRET`: random HMAC signing secret
   - `UPLOAD_DIR`: `./uploads`
   - *(Optional)* `GEMINI_API_KEY` or `OPENAI_API_KEY` (leave blank to use the deterministic fallback explainer)
4. Deploy and copy your live Render backend URL (e.g., `https://garud-drishti-api.onrender.com`), verifying `https://<your-render-url>/health` returns `{"status":"ok"}`.

### 3. Deploy Frontend on Vercel
1. In **Vercel Dashboard**, click **Add New -> Project** and import the same GitHub repo.
2. Configure the project:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - SPA routing (`/(.*) -> /index.html`) is pre-configured in `frontend/vercel.json` so direct routes like `/shipments/:id` never 404.
3. Add **Environment Variables** in Vercel:
   - `VITE_API_URL`: `https://<your-render-service>.onrender.com`
   - `VITE_WS_URL`: `wss://<your-render-service>.onrender.com`
4. Deploy and open the Vercel `https://...` URL on both laptop and mobile phone!

### 4. Multi-Device Live Demo Flow (Laptop + Mobile Phone)
- **Different Networks / Mobile Data:** Open the Vercel `https://...` URL on your laptop (logged in as Exporter `exporter@garud.in` or Port Authority `port@garud.in`) and on your phone over mobile data (logged in as Logistics `logistics@garud.in`).
- **Instant Auto-Capture Camera QR Scan:** Because Vercel serves HTTPS, mobile browsers unlock the rear camera and GPS. Open **Phone Camera** inside **Scan Handover QR**—as soon as the signed QR code enters the capture box, it automatically captures, stops the camera, and submits the handover scan without extra clicks. (Use **Manual Token / Simulate** as fallback if camera permission is unavailable.)
- **Real-Time & Offline Sync:** Counterparty screens update automatically via `/ws/{user_id}` WebSocket with heartbeat keepalive. Toggle **Offline Mode** (or disable mobile data) to queue scans in IndexedDB and sync automatically once back online.

---

## Quick Start with Docker Compose

```bash
cp .env.example .env
docker-compose up --build
```

- **Frontend PWA:** http://localhost:5173
- **Backend API & OpenAPI Docs:** http://localhost:8000/docs

## Quick Local Run (Zero-Config SQLite Fallback & LAN Testing)

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
DATABASE_URL="sqlite:///./garud_drishti.db" uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```
*(When `VITE_API_URL` is unset locally, the frontend automatically falls back to `${window.location.protocol}//${window.location.hostname}:8000` and derives `ws://`/`wss://` for local LAN testing; Vite exposes `0.0.0.0:5173` with `allowedHosts: true`.)*

## Pre-Seeded Demo Accounts (`Password@123`)

- **Exporter:** `exporter@garud.in` (Mangalore Cashew & Spice Exports)
- **Importer:** `importer@garud.in` (Mumbai Coastal Foods Pvt Ltd)
- **Logistics:** `logistics@garud.in` (Konkan Express Cargo Movers)
- **Port Authority:** `port@garud.in` (New Mangalore Port Authority)

## Pre-Seeded Demo Shipments

- **`GD-NMP-2026-101`**: Active multi-stage coastal shipment ready for live two-party QR scans and offline queueing.
- **`GD-NMP-2026-102`**: Delayed stage in clear weather with an automated `NEGLIGENCE` verdict (`₹7,500.00` penalty), plain-language explanation, dispute workflow, and downloadable PDF audit report.
