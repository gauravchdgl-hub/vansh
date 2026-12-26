# Vansh

Family tree website and builder. Node.js, Express, MySQL and plain JavaScript.

## Run it on your computer

1. Install Node.js 20 or newer and MySQL 8 or MariaDB 10.11.
2. Create an empty database and a database user.
3. Copy `.env.example` to `.env` and fill it in. Use `NODE_ENV=development` and `APP_URL=http://localhost:3000`.
4. Run `npm install`, then `npm start`. The tables are created on the first start.

Open the site at exactly the address in `APP_URL`. Changes sent from any other address are refused.

## Put it on Hostinger

1. In hPanel, create a MySQL database and note its name, user, password and host.
2. Create a Node.js app, choose Node.js 20 or newer, and upload this project or connect its GitHub repository.
3. Start file: `server.js`. Install command: `npm install`. Build command, if one is asked for: `npm run build`. Start command: `npm start`.
4. Add every variable from `.env.example` in the environment settings. `APP_URL` must be the final `https://` address.
5. Start the app. It must run over HTTPS, because the sign-in cookie is secure-only in production.

Keep `.env` out of GitHub. It is already listed in `.gitignore`.

## Super admin dashboard

The dashboard has its own login at `/superadmin`. It is separate from the family accounts.

1. Set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` (at least 10 characters) and restart the website.
2. Open `/superadmin` and sign in. Change the password there under **Super admin logins** if you like.
3. Set `SETTINGS_KEY` to at least 32 random characters. It encrypts the passwords and API secrets that you save in the panel. Keep a copy: if it changes, those secrets have to be entered again.

Forgot the password? Put a new one in `SUPERADMIN_PASSWORD` and restart.

| Section | What it does |
| --- | --- |
| Users | Search accounts, give or end a plan, block |
| Plans | Prices, limits and texts. Add new plans |
| Pages | Texts of the four main pages, and new pages such as terms or contact |
| Questions | Questions on the Help page |
| Super admin logins | Change your password, add or remove super admins |
| Settings | Website name, logo and contacts, Google login, mobile login, email, Razorpay |

### Connecting the services

- **Razorpay:** enter the Key ID, Key secret and Webhook secret. Paste the webhook URL from the panel in the Razorpay dashboard. Try a payment with the test keys before using live keys.
- **Google login:** create a Web application OAuth client and paste the redirect URI from the panel.
- **Mobile login:** switch on the Phone provider in Firebase, add the website to its authorised domains, and copy the four values of the web app.
- **Email:** enter the SMTP values of your mailbox and press **Send me a test email**.

Plans are paid for once per period and renewed by hand. Paying early adds the new time after the time that is left.

## The poster

The preview in the browser and the PDF use the same drawing code, `public/js/poster.js`. The server makes the PDF in `src/services/poster.js`.

- A4 or A3, landscape or portrait, four designs and two frames. Names, lines and frames are vector graphics, and photos are kept at 600 x 600 pixels.
- **Who is on the poster** prints everyone, or one person with partners, children and grandchildren. This keeps names large for big families. A poster holds up to 300 people.
- Oak tree and Classic are open to everyone. Royal green and Autumn need a plan with **All poster themes**.
- The server adds the watermark, so it cannot be removed in the browser.
- Names print in Latin letters, Hindi, Marathi, Bengali, Punjabi, Gujarati, Tamil, Telugu, Kannada and Malayalam.
- The large pictures are in `assets/poster/`, the fonts and their licence in `assets/fonts/`.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm start` | Updates the database, then starts the website |
| `npm run migrate` | Updates the database only |
| `npm run plan -- person@example.com family` | Gives an account a plan, by the short name of the plan |
| `npm run plan -- person@example.com none` | Ends all paid plans of an account |
| `npm test` | Runs the API tests |

The tests delete everything in their database. Always give them a separate one with `TEST_DB_NAME`, `TEST_DB_USER` and `TEST_DB_PASSWORD`.

## Where things are

| Folder | Contents |
| --- | --- |
| `migrations/` | Database structure. Add changes as a new numbered file, never edit an applied one |
| `src/routes/` | Page and API addresses |
| `src/services/` | Accounts, trees, invites, photos, plans and email |
| `src/lib/` | Validation, relationship rules and tokens |
| `views/` | Website pages and the builder page |
| `public/` | Styles, browser scripts and images |

## Rules the server enforces

- A tree opens only for people who have joined it. Everyone else gets "not found".
- Viewers can change only their own profile. Editors can also change members. Admins can also invite people and change access.
- Hidden phone numbers, emails and addresses are never sent to the browser.
- Relationships are checked on every save: no loops, at most two parents, one direct link between two members.
- Plan limits follow the person who created the tree.
- A deleted member can be brought back with Undo and is erased after 30 days.
- Photos are kept in MySQL, so a database backup holds everything.
