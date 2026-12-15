# Virgin Atlantic Flight Hosting Discord Bot

Node.js v20+ (`discord.js` v14) Discord bot backed by Firebase Cloud Firestore and `@napi-rs/canvas` for Virgin Atlantic virtual airline flight operations.

## Project Organization

```text
├── bot/                  # <-- DEPLOY THIS FOLDER TO YOUR BOT HOST
│   ├── .env.example      # Copy to .env inside bot/
│   ├── package.json      # Standalone bot dependencies & scripts
│   ├── tsconfig.json     # Compiles bot/src -> bot/dist
│   ├── bot.js            # Main bot entrypoint
│   ├── deploy-commands.js# Registers /flight slash command
│   └── src/              # Bot source code & unit tests
└── docs/                 # <-- Documentation & specs (not needed on host)
    ├── HOSTING_GUIDE.md  # Complete Discord, Firebase & deployment guide
    ├── SPEC.md
    ├── PLAN.md
    ├── TASKS.md
    └── TEST_PLAN.md
```

## Quick Start (Deploying the `bot/` Folder)

Upload or copy **only the `bot/` folder** to your server, then run inside `bot/`:

```bash
cd bot
cp .env.example .env
# Fill in all values in bot/.env (see docs/HOSTING_GUIDE.md)

npm install
npm run build
npm run deploy
npm start
```

See **[docs/HOSTING_GUIDE.md](./docs/HOSTING_GUIDE.md)** for full step-by-step Discord, Firebase Firestore, `.env`, and 24/7 hosting instructions.
