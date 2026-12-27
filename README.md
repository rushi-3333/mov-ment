# Mov-Ment

[Open mov-ment](https://mov-ment.vercel.app/) · Sign-in requires a private account. This installation keeps public registration closed.

Plan an event, manage bookings, assign event managers and generate PDF invoices. The React client uses same-origin Express routes under /api. Mongoose persists accounts, bookings, notifications and operations in MongoDB.

## Run

Use Node 22 and run `npm run install:all`. Copy `server/.env.example` to `server/.env`. Set MONGO_URI for a new rushi_movment database and use a unique JWT_SECRET generated with `openssl rand -hex 40`. Restrict the database user to this database. Run `npm start` for both processes or `npm run start:client` and `npm run start:server` separately. Run `npm run build` for production.

## Roles and isolated tests

Customers book events. Approved managers coordinate them. Administrators manage people and events. The owner manages privileged roles. Never run sample seeding in an installation with real users.

For a dedicated, empty QA installation only, set SAMPLE_ONLY=1 and run `node server/scripts/seed.js /private/path/roles.json`. Public registration must stay closed on that installation. The script refuses existing users and writes randomly generated logins once to a private file outside Git. No accounts are created at startup.

## Hosting

Configure the same server variables in Vercel. Set CLIENT_URL to the exact web origin. Install with `npm ci && npm --prefix client ci && npm --prefix server ci --omit=dev`, build with `npm run build` and publish client/dist. Check /api/health, role restrictions, a booking, its PDF invoice and cancellation before promotion. A continuously running Node server is required for the existing automatic assignment and reminder timers. Online payments are disabled until a provider can verify charges.
