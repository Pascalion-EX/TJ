# TJ — MERN starter

JavaScript npm workspaces with React + Vite + Tailwind CSS on the frontend and Node.js + Express + Mongoose on the backend.

## Get started

Requires Node.js 24+ and npm. Use `nvm use` if you have nvm installed.

```sh
npm install
cp server/.env.example server/.env
cp client/.env.example client/.env
node --input-type=module -e "import { appendFileSync } from 'node:fs'; import { randomBytes } from 'node:crypto'; appendFileSync('server/.env', '\nJWT_SECRET=' + randomBytes(48).toString('base64url') + '\n')"
npm run dev
```

Dependencies and local `.env` files are already set up in this workspace. Run `npm run dev` to start coding.

- Frontend: http://localhost:5173
- Portal sign-in: http://localhost:5173/
- Director panel: http://localhost:5173/admin
- API health: http://localhost:5000/api/health

Both servers reload on changes. The frontend forwards `/api` requests to Express through Vite's development proxy. The home page is the shared login page. An existing session sends the user directly to their role's portal; `/portal` remains an alias for the home page.

Routine HTTP request logging to the terminal is disabled. API startup messages and server errors remain visible, and activity statistics continue to be stored in MongoDB.

The header language button switches between English and Arabic throughout the
portals, login, active jobs, completion forms, customer review, statistics, and
tracking interface. Arabic uses a right-to-left layout and localized labels,
messages, dates, and numbers. The selection is saved in browser storage and shared
between tabs. Switching languages keeps entered form values; saved names,
addresses, model numbers, and API field values retain their original content.
Calendar inputs and stored timestamps continue to use the existing Cairo/UTC rules.

### Cloudflare Quick Tunnel

Run `cloudflared tunnel --url http://localhost:5173` in a separate terminal.
Copy the HTTPS URL it prints into `server/.env`, keeping the localhost origin
for local development.

```dotenv
CLIENT_ORIGIN=http://localhost:5173
CLIENT_ORIGINS=https://your-tunnel.trycloudflare.com
```

Use the exact HTTPS origin with no trailing slash. Keep `VITE_API_URL=/api` in
`client/.env` so Vite proxies API and tracking traffic. Restart `npm run dev`
after updating the server environment, then open the tunnel URL in your browser.
Each new Quick Tunnel gets a new hostname, so update `CLIENT_ORIGINS` when you
recreate the tunnel. Separate additional browser origins with commas.

## MongoDB

Set `MONGODB_URI` in `server/.env` to your local MongoDB or MongoDB Atlas connection string. The example uses `mongodb://127.0.0.1:27017/tj`.

If Docker and Docker Compose are installed, the included local database can be started with:

```sh
npm run db:up
```

Set `MONGODB_URI` to the loopback URI to use that service, then start or restart the backend. Database files persist in a Docker volume. `npm run db:down` stops the database and retains the data. The local database port is bound to loopback for development.

If the development API connects to Atlas and SRV DNS is slow, use the standard `mongodb://` connection string for the same cluster and database. It uses the replica-set hosts directly and still needs TLS and the Atlas authentication options. Refresh the Atlas host list if it changes. The startup log reports connection and model initialization times separately.

The API can run without MongoDB during development, so frontend and API work can begin immediately. Database operations require a working connection. An initial connection failure requires restarting the backend after fixing the URI or starting MongoDB. In production, the backend exits if the database connection fails.

## Project structure

```text
client/
  src/
    App.jsx              # Login home page and Portal routes
    components/AuthProvider.jsx # Restore and manage cookie-backed sessions
    pages/PortalLogin.jsx # Shared sign-in for all roles
    pages/PortalApp.jsx  # Protected Director, Moderator, and Employee portals
    pages/AdminPage.jsx  # Director login and user management
    pages/ModeratorCalendar.jsx # Calendar, jobs, and employee availability
    index.css            # Tailwind import and global styles
    lib/api.js           # JSON API request helper
  vite.config.js         # React, Tailwind, and API proxy
server/
  src/
    config/              # Environment and database configuration
    controllers/         # Request handlers
    middleware/          # JSON error and 404 handlers
    models/              # Mongoose user model
    routes/              # Add Express routers here
    services/            # Add application logic here
    app.js               # Express app; mount new routes here
    index.js             # Database connection and server startup
  test/                  # API smoke tests
compose.yaml             # Optional local MongoDB service
```

## Users API

The user model stores a required `publicName` (trimmed, 1–100 characters), a unique, case-sensitive `username` (trimmed, 1–100 characters, without colons), a hashed `password` (8–128 characters before hashing), and a `roles` array containing exactly one role. Valid role values are `Director`, `Deputy Director`, `First Employee`, `Employess`, `Technical`, `Technical Helper`, `Moderator`, `upperEmployee`, and `User`. The default value is `Employess`, displayed as **Employee**. Existing accounts stored as `Admin` have the **Director** role. Both the API and model reject zero or multiple roles. Public names can repeat. Passwords are hashed with a random salt using scrypt and omitted from responses.

| Method   | Endpoint               | Purpose                                                 |
| -------- | ---------------------- | ------------------------------------------------------- |
| `POST`   | `/api/admin/users`     | Create a user through the Director controller           |
| `GET`    | `/api/admin/me`        | Verify Director credentials and get the current profile |
| `GET`    | `/api/admin/users`     | List user accounts                                      |
| `PATCH`  | `/api/admin/users/:id` | Update a user from the Director panel                   |
| `DELETE` | `/api/admin/users/:id` | Delete a user from the Director panel                   |
| `PATCH`  | `/api/users/:id`       | Update public name, username, password, or roles        |
| `DELETE` | `/api/users/:id`       | Delete a user                                           |

Example create request:

```json
{
  "publicName": "Alice Smith",
  "username": "alice",
  "password": "a-long-password",
  "roles": ["Employess"]
}
```

Create returns `201` and update returns `200`, both with `{ "user": { ... } }`. Delete returns `204` with no body. Use the returned user's `_id` in update and delete URLs. Invalid requests return `400`, missing users return `404`, and duplicate usernames return `409`. Updates accept any nonempty subset of the create fields.

All user management endpoints require a valid JWT session cookie for a Director. Missing, expired, or invalid sessions return `401`. Authenticated users with other roles receive `403`. These endpoints require MongoDB. Users created before `publicName` was introduced receive their existing username as a public name when next updated, unless the Director supplies a public name.

Sign in at `/`. Directors are sent to `/admin`. With default permissions, Moderators and Upper employees go to `/mod`, while Employees go to `/employee`. The Director panel manages accounts and role permissions. Directors can manage other accounts, and the app protects their own account from self-deletion or removal of the Director role.

Use **Role permissions** in the Director panel to grant job visibility, job starts, statistics, availability, and user directory access by role. Deputy Director, First Employee, Technical, Technical Helper, and User accounts start without permissions. Upper employee remains a separate role with calendar, availability, cancellation, and live tracking access by default. Creating assignments requires Director access or a Moderator role with team calendar and availability permissions.

The API checks the current role and its permissions on every protected request. Existing `/admin` and `/api/admin` URLs serve the Director panel and endpoints. Opening a protected URL while signed out redirects to `/`. Signed-in accounts without the required access see an access denied message.

Authentication endpoints:

| Method | Endpoint           | Purpose                                                                                                     |
| ------ | ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/auth/login`  | Accept `{ "username": "...", "password": "..." }`, set the session cookie, and return `{ "user": { ... } }` |
| `GET`  | `/api/auth/me`     | Restore the current session and return the user's current role                                              |
| `POST` | `/api/auth/logout` | Clear the session cookie and return `204`                                                                   |

The API signs JWTs with `JWT_SECRET`, verifies HS256 signatures, expiry, issuer, and audience, and stores the token in the host-only `tj_session` HttpOnly cookie. Tokens are never returned in JSON or stored in browser storage; the frontend retains only the user profile. Cookies default to seven days (`JWT_TTL_SECONDS=604800`) and `SameSite=Lax`, and are always Secure in production. A password change invalidates older tokens; changing your own password also issues a replacement cookie to keep your current browser signed in. Logout clears the browser cookie.

Set `JWT_SECRET` to a private random value of at least 32 bytes; the existing local environment is already configured. Use the same secret across backend instances and restarts. Set `CLIENT_ORIGIN` to the exact frontend origin. Use `CLIENT_ORIGINS` for additional origins that need credentialed CORS, write requests, and tracking WebSocket connections. For a frontend on a different site, set `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true` and use HTTPS. The fetch helper includes cookies on API requests automatically. Basic and Bearer authorization headers are not accepted.

To normalize accounts created before the one-role limit, run `npm run users:single-role --workspace server`. It retains the first assigned role from this order: Director, Deputy Director, Moderator, Upper employee, First Employee, Employee, Technical, Technical Helper, User. Accounts with a single legacy Admin role already work as Director.

New accounts are created through the Director panel or its authenticated endpoint. `POST /api/users`, `/api/register`, and `/api/auth/register` return `404`.

To create the first Director, temporarily set `ADMIN_PUBLIC_NAME`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD` in `server/.env` (alongside `MONGODB_URI`) and run the provisioning command.

```sh
npm run create:admin --workspace server
```

The command creates a Director using the same validation and password hashing as the API. Remove the temporary `ADMIN_*` values afterward.

For scripts, log in first and reuse the returned cookie with a cookie jar when calling the Director endpoints:

```sh
curl --cookie-jar /tmp/tj-cookies.txt http://localhost:5000/api/auth/login \
  --header 'Content-Type: application/json' \
  --data '{"username":"admin","password":"YOUR_ADMIN_PASSWORD"}'
curl --cookie /tmp/tj-cookies.txt http://localhost:5000/api/admin/users \
  --header 'Content-Type: application/json' \
  --data '{"publicName":"Alice Smith","username":"alice","password":"a-long-password","roles":["Employess"]}'
```

## Activity statistics

Directors can open the full **Statistics** report at `/admin/statistics`. Roles granted statistics access can see aggregate counts at `/statistics`.

The report includes total actions, active people, sign-ins, events created and
cancelled, daily activity, role and action breakdowns, the 50 most active people,
and a paginated activity history. Filter by inclusive Cairo calendar dates (up to
366 days), role, or a person selected from the people table. API parameters are
`from=YYYY-MM-DD`, `to=YYYY-MM-DD`, `role` (an account role or `all`), optional
`userId`, and `page` (20 history records per page); the default is the last 30 days.

**Clear statistics** opens a confirmation dialog to permanently delete all recorded
activity across every date, role, and person, including records outside the current
filters. After confirmation, the report refreshes and resets its person filter and
page number. New activity continues to be recorded. This deletes only activity
records; accounts, jobs, completion reports, and customer confirmations are retained.
The Director-only `DELETE /api/admin/statistics` endpoint requires JSON
`{ "confirmed": true }`, accepts no filters, and returns `{ "deletedCount": 123 }`.

Tracking starts with this feature and records successful sign-ins, sign-outs,
portal access checks, user list views, account changes, calendar views,
availability checks, event creation, event cancellation, employee task list
views, and job start, finish, stop, and cancel actions. Session restoration and
statistics refreshes are excluded. Counts measure successful server requests;
they do not measure time spent on the site or employee work completed.

Records retain names and roles at the time of the action, including after an
account is renamed, changes roles, or is deleted. Only an explicit set of actor,
action, subject, and timestamp fields is stored; request bodies, passwords, and
session tokens are excluded. Logging runs after successful responses; failures
are logged to the server console without undoing completed work. MongoDB is
required for persistence and reporting. Earlier activity cannot be reconstructed.

## Moderator calendar

Open `/mod` to browse the calendar and create a job. Choose **Central** or **Internal** as the job title, then select a task type for that title. Add the address, assignee, start and end times, base job cost, and optional notes. Addresses can be up to 500 characters. Calendar inputs and labels use `Africa/Cairo`. API timestamps include a timezone and are stored as UTC instants. Overnight and multi-day events appear on each day they occupy.

Directors can set **Jobs per month** (`jobsPerMonth`, a nonnegative integer) and **Extra payment (%)** (`extraPaymentPercentage`, an integer from 0 to 100) in the user form. Both default to zero. Jobs count toward the Cairo month in which they are scheduled to start. Once the limit is reached, each new assignment adds the configured percentage of its own base cost, rounded to two decimal places. Removing an assignment frees a slot in that month's count. The calendar shows the payment saved at booking time, and user setting changes apply to future bookings.

New create requests use `title` and `type`. **Internal** accepts `Fixing`, `Installation`, or `Overlook`. **Central** accepts the following task types.

| Label                                          | API value                         |
| ---------------------------------------------- | --------------------------------- |
| Many devices with different horsepower ratings | `small_horsepower_devices`        |
| Sheet metal work                               | `high_horsepower_corrugated_iron` |
| Air jobs                                       | `air_jobs`                        |
| Custom jobs                                    | `custom`                          |

Custom jobs can include `customJobDescription`, up to 2,000 characters. Saved jobs keep their original titles and completion behavior. Calendar, availability, and employee task responses still include `internalSubtype` for older jobs that stored one.

Moving to the previous or next month selects its first day and resets the availability time slot to that date. The main scheduling button shows the date it will open in the creation form.

Task addresses are clickable in the daily agenda, busy jobs, and event details and open Google Maps in a new tab. The creation form also lets moderators check the address in Maps before saving. Address and type are returned by the calendar and availability APIs. The separate job tracking feature below records employee GPS fixes with consent; textual task addresses are not automatically geocoded. Older events remain readable and show “Not recorded” for missing type or address in their details.

The availability panel checks the entire selected interval. It lists employees who already have overlapping jobs, including their job titles and times, alongside employees who are free. Click **Assign** to create an event for a free employee. Event details also list other available employees. Cancelling an event removes it and frees that employee's time.

Moderators and Directors can open a job and choose **Edit end time**. The new end time must follow the scheduled start and fit the assigned employee’s calendar. The job expires six hours after the new end time. Moving a past expiry into the future returns the job to Waiting.

Directors can choose **Edit status** to set a job to Waiting, In progress, Completed, or Expired. Waiting and In progress require a future expiry, and each employee can have one job in progress. Manual completion records the status and completion time. Reopened jobs carry their saved reports, photos, and customer feedback.

Availability means no overlapping calendar job; working hours, leave, and skills are not modeled. Each event has one employee with the `Employess` role. An employee cannot have overlapping events, including when two moderators book concurrently. Back-to-back events are allowed: a job ending at 10:00 does not conflict with one starting at 10:00. All moderators share the same team calendar. Directors and Upper employees can access it; Employees cannot. Upper employees can inspect availability and cancel existing events, but only Directors and Moderators can create assignments.

| Method   | Endpoint                                      | Purpose                                                     |
| -------- | --------------------------------------------- | ----------------------------------------------------------- |
| `GET`    | `/api/mod/events?from=...&to=...`             | List jobs overlapping the requested calendar range          |
| `POST`   | `/api/mod/events`                             | Create an assigned event; conflicting bookings return `409` |
| `PATCH`  | `/api/mod/events/:id`                         | Update the end time with `{ "endAt": "<ISO timestamp>" }`   |
| `PATCH`  | `/api/mod/events/:id/status`                  | Director-only status edit using `{ "status": "completed" }` |
| `DELETE` | `/api/mod/events/:id`                         | Cancel an event                                             |
| `GET`    | `/api/mod/availability?startAt=...&endAt=...` | Return `{ available, busy }`, including overlapping jobs    |

Example event body:

```json
{
  "title": "Internal",
  "type": "Installation",
  "address": "10 El Tahrir Street, Cairo",
  "baseCost": 500,
  "employeeId": "EMPLOYEE_OBJECT_ID",
  "startAt": "2026-10-27T09:00:00+03:00",
  "endAt": "2026-10-27T10:00:00+03:00",
  "notes": "Bring the installation kit."
}
```

For an assignee with a positive extra payment percentage, the create endpoint requires a numeric `baseCost`. Jobs created with a base cost return `payment` in the create response and team calendar, with `baseCost`, the applied `extraPaymentPercentage`, `extraPayment`, and `totalPayment`. Schedulers can add `jobPayment=true` to the availability query to include the monthly assignment count and payment settings for available employees.

Employee schedules use a unique employee index and embed job records. The overlap check, monthly count, and insertion use one conditional update to the same document. This uses MongoDB's [single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) and works without requiring replica-set transactions. The database connection initializes schedule indexes before accepting requests.

## Employee tasks

Open `/employee` to see **To do** tasks, with today's and upcoming jobs ahead of older waiting jobs. Switch to **Completed** to find finished jobs and their reports or **Expired** to find jobs that reached their deadline before completion. Select a task to open its details alongside the list or in a full-screen dialog on a phone. The employee and team calendar details show the expiry date in `Africa/Cairo`.

`GET /api/employee/tasks` returns `{ tasks }` from the signed-in employee's own schedule, sorted by start time. The API uses the authenticated account and ignores client-supplied employee IDs. Employees can update the work status of their own jobs; creating, editing, and removing assignments remains restricted to Moderators and Directors. Directors can open the page using the existing portal permissions; the endpoint still returns only assignments for the signed-in account.

Use **Refresh tasks** to retrieve assignments and changes. Both employee tasks and the moderator calendar also refresh every 10 seconds while visible, and when the browser window regains focus. Task statuses update in the daily agenda, busy-job list, and open moderator detail card. The active job screen also provides explicit location sharing controls.

### Working on a job

Select a waiting task and press **Start job** to enter the locked work screen. Reloading the page or navigating to another app URL restores this screen while the job is in progress. Each employee can have only one job in progress, including across multiple tabs or devices.

| Action                | Required status | Result                                                                                |
| --------------------- | --------------- | ------------------------------------------------------------------------------------- |
| Start job             | Waiting         | Opens the locked work screen and moves the job to In progress.                        |
| Complete report       | In progress     | Opens the required report for the job type or subtype. Submitting completes the job.  |
| Finish job            | In progress     | Completes a job that has no completion form.                                          |
| Return job to Waiting | In progress     | Asks for confirmation, then ends the work session and keeps the assignment available. |

Completed jobs remain visible for inspection and cannot be started again. Returning to Waiting preserves the task's identity, employee, scheduled times, address, and notes. The last work action is shown in details. Moderators cannot remove an assignment while it is in progress.

`POST /api/employee/tasks/:id/action` accepts `{ "action": "start|finish|stop|cancel", "version": 0 }` using the current task version returned by the API, and returns the employee's updated `{ tasks }`. The server sets work timestamps and increments the version. Conditional updates to the employee's schedule prevent simultaneous active jobs and reject duplicate or stale actions with `409`, including actions from a previous attempt after a job restarts. Unknown or unowned tasks return `404`.

Calendar and employee APIs include `expiresAt`, `status`, `version`, `startedAt`, `finishedAt`, `statusChangedAt`, and `lastAction`. The expiry time is six hours after the scheduled `endAt`. Waiting and in-progress jobs become `expired` at that deadline, and the task action endpoint returns `409` for attempts to work on them. The API enforces the deadline immediately, and the server records the transition in MongoDB at startup and once per minute while connected. Existing jobs without status and version fields start as waiting at version zero. Work start and finish times are separate from the original scheduled times.

### Fixing completion reports

When scheduling a Fixing job, moderators can optionally choose Periodic maintenance, Fixing maintenance, or Contract maintenance. The create endpoint accepts these as `maintenanceType` values `periodic`, `fixing`, and `contract`. All three use the Fixing completion report.

For a `Fixing` job, **Complete report** opens a report. Customer name, address, device type, horsepower, model, amount paid, and device status after fixing are required. The address starts with the assignment's address and can be corrected in the report without changing the assignment. Horsepower accepts text such as `1.5 HP` or `Not applicable`. Parts are separate name/price rows; leave the list empty when no parts were used. Prices and payment accept zero and up to two decimal places. All amounts use the currency entered by the team; no currency conversion is performed. Extra notes and photos are optional.

Employees can upload up to three before photos and three after photos, with previews and removal before submitting. Each file must be JPEG, PNG, or WebP and at most 8 MB. The server decodes and validates images, limits input dimensions, applies orientation, and stores resized WebP images without the original metadata. Photos are stored separately in MongoDB, so they are shared by API replicas and included in database backups; no additional filesystem volume is required.

Submitting stores `completionReport` with the report type, customer/device details, parts, payment, result, notes, photo references, and a server timestamp, while atomically completing the current task version. The job stays in progress when validation or upload fails. Its form remains open for corrections or retries. The API also requires the report for direct requests; stopping, cancelling, or stale submissions cannot bypass completion validation. Previously completed jobs without reports remain readable.

`POST /api/employee/tasks/:id/action` accepts JSON `{ "action": "finish", "version": 1, "report": { ... } }` for a report without photos. With photos, use `multipart/form-data` with `action=finish`, `version` as a decimal integer, `report` as a JSON string, and repeated `beforePhotos` / `afterPhotos` file fields. Report keys are `customerName`, `address`, `deviceType`, `horsepower`, `model`, `parts` (`[{ "name": "Capacitor", "price": "125.50" }]`), `amountPaid`, `deviceStatus`, and optional `notes`. Client-supplied photo IDs and submission timestamps are rejected.

Saved reports appear in the employee's task details and the moderator's event details, including for Upper employees and Directors. `GET /api/task-photos/:id` requires a valid session and permits only the assigned employee or a supervisor (Director, Moderator, or Upper employee). It verifies that the photo is linked to a saved report and sends private, non-cacheable image data. Other employees receive `404`; signed-out requests receive `401`. Customers can read the photos for their own report through its separate customer link, described below. Failed submissions clean up staged photos, and removing a completed calendar event removes its photos.

### Installation completion reports

For an `Installation` job, **Complete report** opens an installation report with six required text fields: **Space**, **Brand**, **Model**, **Place of the installation**, **Status of the device after the installation**, and **Notes from the customer**. Enter `No notes` if the customer has none. Space, brand, and model accept up to 140 characters each; installation place accepts 500, device status 1000, and customer notes 2000. All fields accept strings, including spaces, units, and Arabic text.

Submitting saves the report and completes the current job version, then opens the same QR code and customer confirmation flow as Fixing. Validation or network errors leave the form available for correction or retry. The saved installation report appears in employee task details, moderator event details, and the customer's review page. Completed installation jobs also have a **Customer confirmation** button to reopen the QR screen.

The action endpoint accepts JSON or multipart report data with keys `space`, `brand`, `model`, `installationPlace`, `deviceStatus`, and `customerNotes`. The server requires all six strings, rejects repair-only fields and photo uploads for installation, and supplies the report type and submission timestamp. Installation reports do not require repair parts or payment details.

### Central device completion reports

For **Many devices with different horsepower ratings**, **Complete report** asks for the number of required devices (a positive whole number), horsepower ratings, installation way, model, make, and way of installation. All fields are required. The action endpoint accepts `requiredDevices`, `horsepower`, `installationWay`, `model`, `make`, and `wayOfInstallation`. Saved jobs with the older `small_horsepower_devices` subtype use the same report.

Submitting completes the job and opens the QR handoff for customer review and feedback. The report appears in employee task details, moderator event details, and the customer's review page. Employees can reopen the QR handoff from **Customer confirmation** on a completed job, including jobs completed before customer review was available for this subtype.

### Overlook completion reports

For an `Overlook` job, **Complete report** opens a report with **Price** (a nonnegative whole number), **Recommended horsepower**, **Room space**, **Recommended model**, **Place of future installation**, and **Customer acceptance** (`Yes` or `No`). All fields are required. Choosing `No` reveals a required explanation of why the customer did not agree (up to 2000 characters); switching to `Yes` clears that explanation. Recommendation fields accept text, including units and Arabic. Price is stored as an integer, not a decimal or numeric string.

Submitting saves the report and completes the current job version, then opens the same QR code, customer review, ratings, confirmation, and **Open on this phone** flow as Fixing and Installation. A customer can confirm a report with either acceptance answer: confirmation acknowledges the report's details and does not change the recorded decision. Reports and decline explanations appear in employee task details, moderator event details, and the customer's review page. The **Customer confirmation** button reopens the QR screen for completed Overlook reports.

The action endpoint accepts JSON or multipart report data with keys `price` (JSON integer), `recommendedHorsepower`, `roomSpace`, `recommendedModel`, `futureInstallationPlace`, `customerAcceptance`, and `rejectionNotes` (required when acceptance is `No`). Photo uploads and other task types' report fields are rejected. Invalid reports leave the job in progress and the form available for correction.

### Customer confirmation and star ratings

After an employee submits a completion report, `/employee/confirmation/:taskId` displays a QR code that opens the saved report for the customer. This applies to Fixing, Installation, Overlook, and Many devices with small horsepower. The customer page requires no account. **Open on this phone** opens the same review page on the employee's phone and preserves the employee session. After confirmation, **Hand back to employee** returns to the QR screen. A completed task's **Customer confirmation** button reopens its QR code later. Existing reports can receive a link when first reopened.

The customer rates **Arrival time**, **Job efficiency**, and **Overall rating** separately from 1–5 stars, answers **Were the prices fair?** with **Fair** or **Not fair**, checks that they have reviewed and confirm the report details, and presses **Confirm report and submit feedback**. All three whole-number ratings, price fairness, and acknowledgement are required. The server saves all answers and the confirmation time together. Duplicate submissions, retries, and competing tabs preserve the first complete response. Validation/network errors keep the selections available for retry. Reopening a confirmed link shows the saved confirmation and feedback. Older confirmations keep their overall rating; added questions appear as **Not recorded**.

Submitting the employee report completes the job. Customer acknowledgement is stored in `customerConfirmation`. Calendar, availability, and employee task lists carry a `reportSummary` with the report type and submission and confirmation times. Opening a job with a report loads that job's report, photos, and customer feedback. The QR screen refreshes the feedback when task polling observes a new confirmation time.

QR codes are generated locally in the browser with `qrcode.react`; report links are not sent to a third-party QR service. Each report receives a random private key, and the server derives a report-specific HMAC token using the application secret. Private task/calendar responses expose confirmation status but never this key or the customer token. The employee obtains the sharing path through the authenticated, owner-scoped `POST /api/employee/tasks/:id/customer-link` endpoint. Link creation does not accept or save a customer rating.

The customer URL is `/customer-review/:taskId#token`. Keeping the token in the fragment avoids sending it in page URLs or referrers. Customer API and image requests send it in the `Authorization: Bearer ...` header and omit employee cookies. The API checks that the token belongs to the completed report and that each requested photo belongs to that report. Possession of a task ID or an employee session alone grants no customer-link access. Links remain usable until the task is removed or the application signing secret changes. Anyone given the link can review that one report and submit its first confirmation.

| Method | Endpoint                                    | Purpose                                                                                                                                                              |
| ------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/mod/events/:id/report`                | Team job access required to read the report and feedback for one calendar job                                                                                        |
| `GET`  | `/api/employee/tasks/:id/report`            | Read the report and feedback for an owned assignment or an owned active job during work recovery                                                                     |
| `POST` | `/api/employee/tasks/:id/customer-link`     | Owner session required; obtain the QR sharing path and confirmation state                                                                                            |
| `GET`  | `/api/customer-reviews/:id`                 | Customer link token required; retrieve only that report and its confirmation                                                                                         |
| `POST` | `/api/customer-reviews/:id/confirm`         | Customer link token required; submit `{ "confirmed": true, "arrivalRating": 4, "efficiencyRating": 5, "rating": 5, "priceFairness": "fair" }` (`fair` or `not_fair`) |
| `GET`  | `/api/customer-reviews/:id/photos/:photoId` | Customer link token required; retrieve a photo attached to that report                                                                                               |

Customer responses use private, non-cacheable headers. Missing, invalid, deleted, or unrelated report tokens return `404`. Public customer pages take precedence over the employee's active-job screen, so the same-phone option works without exposing employee portal navigation.

## Phone layouts

The portals adapt to phone widths from 320px. Phone and touch-device controls have larger tap targets, and form fields use 16px text. Phone dialogs fill the available screen, keep their heading and actions accessible while scrolling, lock background scrolling, and return focus to the opening control when closed. Safe-area padding accounts for device cutouts and the home indicator; users can still zoom the page.

On phones, the moderator calendar prioritizes the selected day's agenda. Use the date picker to jump to a day or **Show month** to open the monthly overview. Selecting a day closes the overview. The overview shows job counts; individual jobs open from the daily agenda. Director account rows keep their identity, role, date, and actions within the phone's width, and statistics tables display labeled records without sideways scrolling.

## Commands

| Command                | Purpose                                        |
| ---------------------- | ---------------------------------------------- |
| `npm run dev`          | Start frontend and backend together            |
| `npm run dev:client`   | Start only Vite                                |
| `npm run dev:server`   | Start only Express in watch mode               |
| `npm run build`        | Build the frontend into `client/dist`          |
| `npm start`            | Run the backend without watch mode             |
| `npm run preview`      | Preview the frontend production build          |
| `npm run lint`         | Lint both workspaces with Oxlint               |
| `npm test`             | Test APIs, scheduling, and calendar date logic |
| `npm run format`       | Format source and configuration with Prettier  |
| `npm run format:check` | Check formatting                               |

## Environment and deployment

### GPS tracking and generated maps

Employees can press **Start location sharing** on the active job screen and grant browser location permission. GPS never starts just from opening the site. **Stop sharing** pauses capture immediately and ends the session on the server; a failed stop remains visible for retry. A page reload restores a paused session with a **Resume sharing** button. Finishing, stopping, cancelling, or expiring the job also ends its tracking session. A tracking session lasts up to 12 hours for the current work session.

Directors, Moderators, and Upper employees have access to **Live tracking** at `/mod/tracking`. It shows current employees, live/stale/unavailable states, last GPS fix time, accuracy, paths, and selectable past sessions. Live updates use authenticated Socket.IO invalidations followed by freshly authorized HTTP reads; a 15-second polling fallback handles reconnections. Stale means no fresh fix for 90 seconds. The browser cannot guarantee updates while the phone is locked, backgrounded, or closed. The controls explain this limitation and never silently restart capture after a reload.

Location history, last-location cache and sessions have MongoDB TTL indexes with 30-day retention. Reads also exclude expired data immediately, rather than waiting for MongoDB's asynchronous TTL cleanup. The server derives employee identity from its session cookie, accepts only the employee's active job, rejects GPS accuracy worse than 200 metres and timestamps outside a two-minute window, and enforces a persisted 15-second upload interval across API replicas. Browser GPS is a reported observation, not proof of physical attendance. Tracking access/start/stop is recorded in the activity log without coordinates.

The map covers **Cairo, Giza, New Cairo, and the New Administrative Capital**. Generate it with `npm run maps:generate`, then run `npm run maps:verify`. [Map build instructions](maps/README.md) describe coverage, disk/RAM needs, source data and self-hosted fonts/icons. The map uses MapLibre and a local PMTiles vector archive. No public OpenStreetMap tile server or paid map API is used. Map assets are served by the authenticated API at `/api/maps/*`, with byte-range support. Missing tiles show a clear message while the tracking list and history remain available.

| Method | Tracking endpoint                              | Access                                                               |
| ------ | ---------------------------------------------- | -------------------------------------------------------------------- |
| GET    | `/api/tracking/current`                        | Employee's own current session                                       |
| POST   | `/api/tracking/start`                          | Employee; `{ jobId, consent: true }`                                 |
| POST   | `/api/tracking/location`                       | Employee; `{ sessionId, latitude, longitude, accuracy, recordedAt }` |
| POST   | `/api/tracking/stop`                           | Employee; `{ sessionId }`                                            |
| GET    | `/api/tracking/live`                           | Director/Moderator/upperEmployee                                     |
| GET    | `/api/tracking/history/:employeeId?before=...` | Director/Moderator/upperEmployee; 50 sessions per page               |
| GET    | `/api/tracking/sessions/:sessionId?after=...`  | Director/Moderator/upperEmployee; 1,000 fixes per page               |

Directors can also open the employee portal under the existing role policy; tracking operations still use only their own assigned jobs. Coordinates are stored as GeoJSON `[longitude, latitude]`. Data outside the generated coverage is still recorded and visible numerically; the basemap covers only the service region.

### VPS Docker setup

An optional [production Compose configuration](compose.production.yaml) runs two API replicas, shared MongoDB, private Redis and Caddy with automatic HTTPS. This creates a separate production database volume; it does not migrate an existing database. Use your existing database/proxy instead if already configured.

1. Generate and verify `maps/data` before launching production.
2. Copy `deploy/.env.example` to `deploy/.env`, set the domain and frontend HTTPS origin, and generate a private JWT secret. Point DNS at the VPS.
3. Run `docker compose --env-file deploy/.env -f compose.production.yaml up -d --build`.
4. Create the first Director using the existing `create:admin` script inside one API container, passing its credentials through the environment.

Only Caddy exposes ports. Redis shares Socket.IO invalidations between API replicas. Clients use the WebSocket transport, which avoids the sticky-session requirement of Socket.IO long polling. An existing reverse proxy must forward both `/api/*` and `/socket.io/*`, including WebSocket upgrades; do not compress PMTiles byte-range responses. HTTPS is required for browser GPS outside localhost. No deployment to a VPS is performed by local source changes.

`server/.env.example` documents the backend port, allowed frontend origin, database URI, and runtime mode. `client/.env.example` documents the frontend API base URL and Vite proxy target. Restart the relevant server after changing environment files. Keep secrets in the backend environment; variables prefixed with `VITE_` are exposed to the browser.

For deployment, serve `client/dist` with a static host and run the backend with `NODE_ENV=production`. Set `CLIENT_ORIGIN` to the frontend origin and use a reachable `MONGODB_URI`. If the API is on another origin, set `VITE_API_URL=https://your-api.example.com/api` **before** building. Alternatively, configure your host to reverse proxy `/api` to Express. Vite's proxy only runs during development; `npm run preview` needs the same API routing arrangement to check API connectivity.

## References

- [Vite guide](https://vite.dev/guide/)
- [Tailwind Vite integration](https://tailwindcss.com/docs/installation/using-vite)
- [Express documentation](https://expressjs.com/)
- [Mongoose connections](https://mongoosejs.com/docs/connections.html)

# TJ
