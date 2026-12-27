# Fitsy

Fitsy recommends outfits from the clothes you already own. Upload photos of your wardrobe, tell it the occasion and temperature, and an AI agent puts together a complete outfit and explains the choice.

Garment photos are analyzed by Gemini. Each outfit the agent proposes is then checked by ordinary server code, so you only see combinations that are complete, suit the temperature, and use items in your wardrobe.

## Features

- **Automatic tagging:** upload a photo and Fitsy works out the garment type, role, colors, pattern, formality, layering and temperature range.
- **Outfit recommendations:** describe any occasion, set a temperature from -30 to 50 °C, and get an outfit with an explanation.
- **Editable temperatures:** wardrobe cards (except shoes and accessories) show the temperature range Gemini estimated, and you can correct it.
- **Honest gaps:** if your wardrobe can't make a valid outfit, Fitsy tells you what is missing.
- **Outfit history:** past recommendations are saved, and you can filter, favorite or delete them. Recently recommended items rank lower in later searches.
- **Accounts:** email and password with email verification, or Google sign-in.

## How it works

**Adding a garment**

1. The image is uploaded to Cloudinary and saved as a `pending` item. The API responds immediately.
2. In the background, Gemini describes the garment while the server extracts its colors from the pixels (background masking, then k-means clustering in CIELAB space).
3. The item becomes `complete` and available for outfits, or `failed`. The frontend polls until it is done.

**Recommending an outfit**

1. The agent searches your wardrobe using three tools: `search_wardrobe`, `get_item_details` and `evaluate_outfit`. It gets at most 7 rounds. Once it picks a main piece, later searches rank items by how well their color and formality go with it.
2. The server re-checks the proposed outfit independently of the agent.
3. A valid outfit is saved to your history and returned.

An outfit is valid when:

- it has a top and a bottom, or a one-piece, but not both
- it includes shoes
- it has only one bottom, one pair of shoes and one one-piece
- it has a second top only as a base layer under a mid layer
- anything that needs a layer underneath has one
- every item except shoes and accessories suits the temperature. Items up to 10 °C too light are allowed if the outfit includes outerwear suited to the temperature.

## Tech stack

| Part | Technology |
| --- | --- |
| Frontend | React 19, React Router 7, Vite 7 |
| Backend | Node.js, Express 5, Mongoose 9 |
| Database | MongoDB |
| AI | Google Gemini (`@google/genai`) |
| Images | Cloudinary, sharp, node-vibrant, culori |
| Auth and email | JWT, bcrypt, Google OAuth, Nodemailer |

## Getting started

### Prerequisites

- Node.js 22.12 or later
- A MongoDB database, such as a MongoDB Atlas cluster
- A [Gemini API key](https://aistudio.google.com/apikey)
- A [Cloudinary](https://cloudinary.com/) account
- SMTP credentials or a [Brevo](https://www.brevo.com/) API key, for sending verification emails
- A Google OAuth client ID, if you want Google sign-in

### 1. Clone and install

```bash
git clone https://github.com/Krishaay/Fitsy-AgenticOutfitRecommender.git
cd Fitsy-AgenticOutfitRecommender

cd server
npm install

cd ../frontend
npm install
```

### 2. Configure the environment

Copy `.env.example` to `.env` in both `server/` and `frontend/`, then fill in the values.

**`server/.env`**

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | API port. Defaults to `5000`. |
| `MONGO_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Long random string used to sign session tokens |
| `GEMINI_API_KEY` | Yes | Gemini API key |
| `VISION_MODEL` | Yes | Gemini model that analyzes garment photos. It must accept images. |
| `AGENT_MODEL` | Yes | Gemini model that runs the agent. It must support function calling. |
| `AGENT_PROVIDER` | No | Only `gemini` is supported, which is the default |
| `VISION_TIMEOUT_MS` | No | Time limit for each image analysis attempt. Defaults to `30000`. |
| `CLOUDINARY_NAME`, `CLOUDINARY_KEY`, `CLOUDINARY_SECRET` | Yes | Cloudinary credentials |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Without `BREVO_API_KEY` | Mail server settings. Port `465` uses implicit TLS. |
| `BREVO_API_KEY` | No | Sends email over Brevo's web API instead of SMTP |
| `EMAIL_FROM` | Yes | Sender, for example `Fitsy <no-reply@example.com>` |
| `FRONTEND_URL` | Yes | `http://localhost:5173` for local development. Used for CORS and verification links. |
| `GOOGLE_CLIENT_ID` | For Google sign-in | Google OAuth client ID |

**`frontend/.env`**

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_URL` | No | API base URL. Defaults to `http://localhost:5000`. |
| `VITE_GOOGLE_CLIENT_ID` | For Google sign-in | Same client ID as the server |

To see which Gemini models your key can use, set `GEMINI_API_KEY` and run this from `server/`:

```bash
node scripts/listModels.js
```

For Google sign-in, add `http://localhost:5173` to the authorized JavaScript origins of your OAuth client.

### 3. Run it

Start the API and the frontend in separate terminals:

```bash
# Terminal 1
cd server
npm run dev
```

```bash
# Terminal 2
cd frontend
npm run dev
```

Open <http://localhost:5173>, create an account and verify your email. Upload at least a top, a bottom and a pair of shoes before asking for an outfit.

## Deployment

The frontend runs on [Vercel](https://vercel.com/) and the API on [Render](https://render.com/). Render's free plan blocks SMTP, so set up a free Brevo account, verify a sender address and create an API key first.

1. **API (Render).** Create a Web Service from the repository:
   - Root directory: `server`
   - Build command: `npm ci`
   - Start command: `npm start`
   - Environment: the variables in `server/.env`, without `PORT` and `SMTP_*`, plus `NODE_ENV=production` and `BREVO_API_KEY`. `EMAIL_FROM` must use the verified sender. Use a new `JWT_SECRET`, and a placeholder `FRONTEND_URL` for now.
2. **Frontend (Vercel).** Import the same repository:
   - Root directory: `frontend`
   - Framework preset: Vite
   - Environment: `VITE_API_URL` (the Render URL) and `VITE_GOOGLE_CLIENT_ID`
3. Set `FRONTEND_URL` on Render to the Vercel URL and redeploy.
4. Add the Vercel URL to the authorized JavaScript origins of your Google OAuth client.
5. In MongoDB Atlas, under Network Access, allow `0.0.0.0/0`. Render's free plan has no fixed address, so use a strong database password.

The API accepts requests from one origin, `FRONTEND_URL`, so Vercel preview URLs can't call it. Vite reads `VITE_*` variables at build time, so redeploy the frontend after changing one. A free Render service sleeps after 15 idle minutes, and the next request takes about a minute.

## API

All `/api/wardrobe`, `/api/recommend` and `/api/history` routes need an `Authorization: Bearer <token>` header.

| Method | Route | Description |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an account and send a verification email |
| `POST` | `/api/auth/login` | Log in and receive a 7-day token |
| `POST` | `/api/auth/verify-email` | Verify an email address with a token |
| `POST` | `/api/auth/resend-verification` | Send a new verification email |
| `POST` | `/api/auth/google` | Sign in with a Google credential |
| `POST` | `/api/wardrobe` | Add an item: multipart form with `image` and optional `notes` |
| `GET` | `/api/wardrobe` | List items. Optional `?role=` filter. |
| `GET` | `/api/wardrobe/:id/status` | Check an item's analysis status |
| `PATCH` | `/api/wardrobe/:id` | Change an item's `temperatureRange`, as `[min, max]` in °C |
| `DELETE` | `/api/wardrobe/:id` | Delete an item |
| `POST` | `/api/recommend` | Generate an outfit |
| `GET` | `/api/history` | List past outfits. Optional `?occasion=` and `?favorite=true` filters. |
| `PUT` | `/api/history/favorite/:id` | Toggle an outfit as a favorite |
| `DELETE` | `/api/history/:id` | Delete an outfit |

Item roles are `top`, `bottom`, `shoes`, `accessory`, `outerwear` and `one-piece`.

Example body for `POST /api/recommend`:

```json
{
  "occasion": "Date night",
  "weather": "Mild",
  "temperature": 18
}
```

`occasion` and `weather` are required. When `temperature` is present, it is used instead of `weather`.

## Project structure

```text
frontend/
  src/
    pages/         Login, Register, VerifyEmail, Home, Upload, Wardrobe, History
    components/    Layout and route guard
    utils/         Authenticated fetch wrapper
server/
  config/          Database, Cloudinary, season and layering settings
  controllers/     Request handlers
  middleware/      Auth, uploads and outfit validation
  models/          User, WardrobeItem, OutfitHistory
  routes/          API routes
  services/        Agent, agent tools, retrieval, image analysis, email
  utils/           Color extraction
  scripts/         Maintenance and manual test scripts
  test/            Unit tests
```

## Development

Run the unit tests from `server/`. They don't need a database or API keys:

```bash
node --test "test/*.test.js"
```

Lint or build the frontend from `frontend/`:

```bash
npm run lint
npm run build
```

Read any file in `server/scripts/` before running it. Several connect to the database in `MONGO_URI`, and some modify or delete data.

## Troubleshooting

| Problem | Likely cause |
| --- | --- |
| Server exits with a `[FATAL]` message | A required model or email variable is missing. The message says which. |
| `Db connection failed` | Check `MONGO_URI` and your Atlas IP access list. Outside production, the server uses Google DNS (`8.8.8.8`), which some networks block. |
| CORS errors in the browser | `FRONTEND_URL` must match the frontend's address exactly, with no trailing slash |
| Verification email never arrives | Check the server log for `[emailService]` errors, then use the resend option on the login page |
| "Too many requests" when logging in | Auth routes allow 10 requests per 15 minutes per IP address |
| "Service is busy" when generating | The Gemini rate limit was reached. Wait for the countdown to finish. |
| An item shows as failed | Image analysis failed. Check the server log, then delete the item and upload it again. |
