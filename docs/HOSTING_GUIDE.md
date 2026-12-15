# Complete Self-Hosting & Firebase Firestore Setup Guide

This guide walks through setting up **Discord**, **Firebase Cloud Firestore**, **`.env`**, and **24/7 Node.js hosting** from scratch so your friend can deploy and run the Virgin Atlantic Flight Hosting Bot smoothly.

---

## Which Folder to Deploy?

**Deploy ONLY the `bot/` folder** (`virgin-atlantic-flight-bot`):

```text
bot/                      <-- Upload / deploy THIS entire folder to the host
├── .env.example          <-- Copy to bot/.env and fill in credentials
├── .gitignore
├── package.json          <-- Standalone Node.js dependencies & scripts
├── tsconfig.json
├── bot.js                <-- Main bot entrypoint (`npm start`)
├── deploy-commands.js    <-- Slash command deployer (`npm run deploy`)
└── src/                  <-- TypeScript source code & unit tests
```

- You do **NOT** need to upload `docs/`, `index.html`, `vite.config.ts`, or root template files to the bot host—`bot/` is 100% self-contained with its own `package.json`, `.env.example`, and build/start scripts.
- All commands in Part 3 & Part 4 assume your terminal or hosting panel's **working directory is inside `bot/`**.

---

## Prerequisites
- **Node.js v20 or newer** (check with `node -v`)
- **npm** (included with Node.js)
- A **Discord Account** with `Manage Server` / `Administrator` permission in your target server
- A **Google Account** to create a free Firebase Spark project (no billing card required for normal Firestore usage)

---

## Part 1: Discord Bot & Server Setup

### 1.1 Create the Discord Application & Bot
1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. Name it (e.g., `Virgin Atlantic Flight Ops`) and click **Create**.
3. Copy the **Application ID** on the *General Information* page — this is your **`CLIENT_ID`**.
4. Open **Bot** in the left sidebar:
   - Click **Reset Token** (and **Yes, do it!**), then copy the token immediately — this is your **`DISCORD_TOKEN`**. *(Never share this token or commit it to GitHub.)*
   - Under **Privileged Gateway Intents**: you do **not** need to enable any privileged intents (`Presence`, `Server Members`, or `Message Content` can all remain OFF). The bot only uses `Guilds`, `GuildMessages`, and `DirectMessages`.

### 1.2 Invite the Bot to Your Server
1. Go to **OAuth2 → URL Generator** in the Developer Portal.
2. Under **Scopes**, check:
   - `bot`
   - `applications.commands`
3. Under **Bot Permissions**, check:
   - `View Channels`
   - `Send Messages`
   - `Send Messages in Threads`
   - `Create Public Threads`
   - `Manage Threads`
   - `Manage Messages` *(needed to clean up board/briefing/reminder/announcement messages upon flight completion)*
   - `Manage Events` *(needed to create, edit, and delete Guild Scheduled Events)*
   - `Embed Links`
   - `Attach Files` *(needed to send PNG Boarding Passes)*
   - `Mention Everyone` *(needed so the bot can ping your briefing/passenger roles)*
   - `Read Message History`
4. Copy the generated URL at the bottom, open it in your browser, select your Discord server, and click **Authorize**.

### 1.3 Copy Your Discord Server, Channel, and Role IDs
1. In the Discord app, go to **User Settings → Advanced** and turn ON **Developer Mode**.
2. **Server ID (`GUILD_ID`):** Right-click your server icon → **Copy Server ID**.
3. **Channel IDs:** Right-click each target channel → **Copy Channel ID**:
   - `CHANNEL_BRIEFING_ID` — Staff briefing & crew thread channel
   - `CHANNEL_FLIGHT_BOARD_ID` — Public Flight Board channel (`Book Flight` button)
   - `CHANNEL_REMINDER_ID` — T-2 hour Flight Reminder channel
   - `CHANNEL_FLIGHT_ANNOUNCEMENT_ID` — T-0 Check-In Open & Private Server Link channel
   - `CHANNEL_FLIGHT_UPDATES_ID` — Delay / Reschedule / Cancel announcement channel
   - `CHANNEL_FLIGHT_LOGS_ID` — Completed flight summary log channel
   - `CHANNEL_RULES_ID` — Rules channel linked inside the T-0 announcement (defaults to `1576527551063658526`)
4. **Role IDs:** Go to **Server Settings → Roles**, right-click each role → **Copy Role ID**. Every role variable supports **multiple comma-separated IDs** (e.g., `123456789012345678,234567890123456789`):
   - `FLIGHT_OPS_ROLE_IDS` — Who can run `/flight`
   - `FLIGHT_DECK_ROLE_IDS` — Who can claim **Flight Deck**
   - `CABIN_CREW_ROLE_IDS` — Who can claim **Cabin Crew**
   - `GROUND_CREW_ROLE_IDS` — Who can claim **Ground Crew**
   - `CLASS_UPPER_ROLE_IDS` — Eligible for **Upper Class**
   - `CLASS_PREMIUM_ROLE_IDS` — Eligible for **Premium**
   - `CLASS_ECONOMY_ROLE_IDS` — Eligible for **Economy**
   - `ROLE_BRIEFING_PING_ID` — Pinged in Briefing & Flight Log messages (defaults to `1576376016715259964`)
   - `ROLE_PASSENGER_PING_ID` — Pinged on Flight Board, Reminders, and Check-In Announcements (defaults to `1576376016689954960`)

> **Channel Permissions Check:** Make sure the bot's role has explicit permission to view, send messages, create/manage threads, manage messages, and attach files in all 6 channels above (especially private staff briefing/log channels).

---

## Part 2: Firebase Cloud Firestore Setup

### 2.1 Create the Firebase Project & Firestore Database
1. Open the [Firebase Console](https://console.firebase.google.com/) and click **Create a project** (or **Add project**).
2. Enter a project name (e.g., `virgin-atlantic-bot`), choose whether to enable Google Analytics (optional, not required), and click **Create project**.
3. Once inside your project, open the left sidebar → **Build → Firestore Database**.
4. Click **Create database**:
   - **Edition:** Standard edition (default).
   - **Location:** Pick a region geographically close to your hosting VPS (e.g., `us-east1` or `europe-west2`), then click **Next**.
   - **Security Rules:** Choose **Start in production mode** and click **Create**.
     - *Why Production mode is best:* The bot authenticates via the **Firebase Admin SDK** (`firebase-admin`), which bypasses client-facing Firestore rules while keeping your database locked down from unauthorized public access.
5. **No manual collections or indexes needed:** You do **not** need to create any collections or composite indexes manually. The bot automatically creates `flights/{flightId}` and its `crew` and `bookings` subcollections on the first `/flight` command.

### 2.2 Generate the Service Account Key for `bot/.env`
1. In the Firebase Console, click the **Gear Icon (⚙️)** next to *Project Overview* → **Project settings**.
2. Click the **Service accounts** tab.
3. Ensure **Node.js** is selected, then click **Generate new private key** → **Generate key**.
4. A `.json` file will download to your computer. Open it with a text editor (Notepad / VS Code) and find these 3 keys:
   - `"project_id"` → copy to `FIREBASE_PROJECT_ID`
   - `"client_email"` → copy to `FIREBASE_CLIENT_EMAIL`
   - `"private_key"` → copy to `FIREBASE_PRIVATE_KEY`

> **CRITICAL — Formatting `FIREBASE_PRIVATE_KEY` in `bot/.env`:**
> In the downloaded JSON file, `"private_key"` already contains `\n` characters on a single line. Copy that entire string **including the double quotes** so `bot/.env` looks like this:
> ```env
> FIREBASE_PROJECT_ID=virgin-atlantic-bot
> FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@virgin-atlantic-bot.iam.gserviceaccount.com
> FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n"
> ```
> Do **not** split it across multiple real lines in `bot/.env`, and do **not** delete the `\n` sequences. Delete the downloaded `.json` file or keep it securely off your server once copied into `bot/.env`.

---

## Part 3: Installing, Building & Deploying from `bot/`

### 3.1 Enter `bot/` and Configure `bot/.env`
Upload the **`bot/`** folder to your server (excluding `node_modules` and `dist` if transferring over FTP/SFTP), then open a terminal **inside `bot/`**:

```bash
cd bot
cp .env.example .env
```
Open `bot/.env` and fill in every line from Parts 1 & 2.

### 3.2 Install Dependencies & Compile TypeScript
Inside `bot/`:
```bash
npm install
npm run build
```
*(This compiles `bot/src/` into `bot/dist/`.)*

*(Optional sanity check — run the unit tests on the host machine:)*
```bash
npm test
```

### 3.3 Register the `/flight` Slash Command
Run this once inside `bot/` (and anytime you change slash command options):
```bash
npm run deploy
```
Expected log output:
```text
[INFO] [Deploy] Deploying 1 guild slash command(s) to guild ...
[INFO] [Deploy] Slash commands deployed successfully.
```

### 3.4 Start the Bot
Inside `bot/`:
```bash
npm start
```
Expected log output:
```text
[INFO] [Bootstrap] Connected Firebase project: ...
[INFO] [Discord] Logged in as Virgin Atlantic Flight Ops#1234
[INFO] [Scheduler] Started persistent Firestore poller (interval: 30000ms)
```

---

## Part 4: Keeping the Bot Online 24/7

### Option A: Using PM2 (Recommended for Linux / Windows VPS)
Run inside the **`bot/`** folder:
```bash
cd /path/to/bot
npm install -g pm2
pm2 start bot.js --name "virgin-atlantic-bot"
pm2 save
pm2 startup
```
Useful PM2 commands:
- View logs: `pm2 logs virgin-atlantic-bot`
- Rebuild & restart after updates: `cd /path/to/bot && npm run build && pm2 restart virgin-atlantic-bot`
- Stop: `pm2 stop virgin-atlantic-bot`

### Option B: Using systemd (Ubuntu / Debian VPS)
Create `/etc/systemd/system/virgin-bot.service`, pointing `WorkingDirectory` to your **`bot/`** folder:
```ini
[Unit]
Description=Virgin Atlantic Flight Hosting Discord Bot
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/path/to/bot
ExecStart=/usr/bin/node /path/to/bot/bot.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```
Enable and start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable virgin-bot
sudo systemctl start virgin-bot
sudo journalctl -u virgin-bot -f
```

### Option C: Pterodactyl / Managed Bot Panels
1. Select a **Node.js 20** (or 22) egg/runtime.
2. Upload the contents of **`bot/`** directly into the container root (`/home/container/`), so `package.json`, `bot.js`, `deploy-commands.js`, `.env`, and `src/` sit at the panel root.
3. Run `npm install && npm run build && npm run deploy` once (or set the Startup Command to `npm run build && node bot.js`).
4. For subsequent restarts, startup command `node bot.js` starts immediately.

---

## Part 5: Quick Operator Notes
- **Unix Timestamps for `/flight`:** Use [unixtimestamp.com](https://www.unixtimestamp.com/) to convert your scheduled departure date/time into **Unix seconds** (10-digit integer). The command enforces a **4-hour minimum lead time** ahead of the current time.
- **Direct Messages:** Tell Flight Hosts and Passengers to keep **Allow direct messages from server members** enabled in Discord server privacy settings so they receive the Host DM Dashboard and Boarding Pass DMs (if a passenger's DMs are closed, the bot automatically replies ephemerally with their Boarding Pass PNG instead).
- **Restart Safety:** You can safely restart the bot at any time—crew rosters, bookings, and `T-2h` / `T-30m` / `T-0` / `T+10m` timers resume automatically from Firestore within 30 seconds of startup.

---

## Part 6: Troubleshooting

| Error / Symptom | Cause & Fix |
|---|---|
| `Missing required environment variables: ...` | One or more keys in `bot/.env` are blank. Check every variable in `bot/.env` against `bot/.env.example`. |
| `error:1E08010C:DECODER routines::unsupported` | `FIREBASE_PRIVATE_KEY` was pasted with real newlines or missing quotes. Wrap it in `"..."` on a single line with `\n` breaks intact. |
| `DiscordAPIError[50001]: Missing Access` or `[50013]: Missing Permissions` | The bot cannot see or write in one of the 6 configured channels, or lacks `Manage Events` / `Manage Threads` / `Attach Files`. Check channel overrides and server role permissions. |
| `/flight` does not appear in Discord | Run `npm run deploy` inside `bot/`, confirm `CLIENT_ID` and `GUILD_ID` match your bot and server, then restart Discord (`Ctrl+R` / `Cmd+R`). |
| `Cannot send messages to this user (50007)` | The user disabled server DMs. Passengers automatically get an ephemeral Boarding Pass; Hosts should enable server DMs to receive the Host DM Dashboard. |
