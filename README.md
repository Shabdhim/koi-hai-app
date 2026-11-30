# कोई है · Koi Hai

**Koi Hai** ("Is anyone there?") is a voice-first, multilingual emergency help web app designed for India.

- **Caller Screen:** People in distress tap one large button (**बोलो / Bolo / Speak**) to record their voice in any Indian language (or type instead). The app detects their language, asks a short location follow-up question if needed, reads back the structured summary in their language, and lets them confirm or call `112`.
- **Responder Dashboard (राहत डैशबोर्ड):** NGOs and rescue teams see every confirmed request sorted by urgency (`5` critical to `1` low), plotted on an interactive OpenStreetMap/Leaflet map of Delhi, with Hindi + English translations and status controls (**New**, **Team on the way**, **Resolved**).

---

## Quick Start with Docker

Make sure [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine + Compose) is running, then run:

```bash
docker compose up
```

Open **http://localhost:3000** in your browser.

If you change code or `.env`, rebuild and restart with:

```bash
docker compose up --build
```

To stop the app:

```bash
docker compose down
```

---

## Adding a Gemini API Key (Optional)

Koi Hai starts and runs without an API key (in **Demo Mode**). To enable live Gemini voice transcription, multilingual emergency extraction, live translations, and server-side Gemini text-to-speech:

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and paste your key from [Google AI Studio](https://aistudio.google.com/apikey):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
3. Restart the container:
   ```bash
   docker compose up
   ```

> **Note:** Never commit `.env` or real API keys to git. `.env` is already listed in `.gitignore` and `.dockerignore`.

---

## What Works in Demo Mode (No API Key Needed)

When `GEMINI_API_KEY` is empty or not set, Koi Hai starts normally and displays a yellow banner: **"Gemini API key not set. Running in Demo Mode."**

In Demo Mode, the entire end-to-end flow works using built-in sample responses (**Hindi flood rescue** and **Tamil road accident**):

- **Speak or type:** Tap the microphone button, type a message, or click the quick **Hindi Flood** / **Tamil Accident** buttons in the banner.
- **Location follow-up:** If no location is given, the app asks the follow-up location question in the caller's language (with localized helper labels and examples) and merges the caller's answer.
- **Read-back & confirmation:** Review, edit, and confirm the emergency card. Browser speech synthesis is used if a matching language voice is installed; otherwise, a clear *"Voice not available, please read the question"* notice is shown.
- **Responder Dashboard & Map:** Confirmed requests appear immediately on the Responder Dashboard with Hindi and English translations, urgency colour-coding, filters, status updates, and pins on the free OpenStreetMap Delhi map.
- **Load demo data:** Clicking **Load demo data** on the Responder Dashboard loads 15 realistic Hindi, English, and Hinglish Delhi requests with no API key required.
