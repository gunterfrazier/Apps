# Our Faithful Church App

A phone-first church app that many churches share. People create an account, find their church and join it. A church registers its own account, separate from any person's, and the person who registers it becomes its primary account holder. From there the church sets up roles, locations, features and content.

To rename the app, change `name` in `PLATFORM` at the top of `src/js/00-util.js`, the title and the two app-name tags in `src/index.html`, `name` and `short_name` in `public/manifest.webmanifest`, and the letters on the icons in `public/icons/`.

## What's in it

**Accounts, roles and locations**
- Church accounts with a unique church ID, contact details, logo, colors, website and social links. The primary account holder can hand the account to someone else.
- Roles from most to least access: Administrator, Pastor, Ministry staff, Media coordinator, Teacher, Group leader, Check-in team and Member, plus any custom roles. Each role has 29 permissions to turn on or off. New members get the default role, which starts as Member, the lowest level.
- Administrators start with full access, and only the primary can limit them. Everyone else can only change roles, and give roles, below their own.
- Features can be turned off for the whole church, and the primary or an administrator chooses the defaults: role, private-location access, directory listing, prayer privacy, parent check-out and the first giving fund.
- Campuses and locations, each with a unique ID (MAIN, EAST), rooms, service times and a livestream link. Locations are public or private. Each member sees every public location, and the private ones they've been given access to (or all of them).
- A time zone for the church (Admin, Account details), and for any campus in another zone. Every date and time in the app is the church's: someone whose phone is elsewhere sees "9:00 AM ET", and event and service times add their own ("6:00 AM your time"). Reminders, receipts, kiosk tickets and reports use it too.

**For everyone**
- Home with the church's banner, landing page blocks, quick actions, the latest sermon, service times, an events carousel, reading plan and announcements.
- **For you**, at the top of Home: checking your kids in from two hours before a service, the next time you're serving, and a new message you haven't opened, each only when it applies. On a computer it becomes **Your day** for staff: a teacher's next class with its lesson and roster, the booth's next service, and the office's approvals and new people not reached yet (`src/js/40c-home-next.js`).
- **Invite a friend** can open straight to a page: the church, Plan your visit, an event or kids check-in. Links from the church open that page in the browser; the app only suggests adding itself to the Home Screen after someone has done what they came for (registered, given, joined, checked in).
- A Home banner each church designs with a live preview: a gradient, color or photo background, its logo, built-in graphics (cross, dove, sparkle, sunburst and more) or uploaded ones that can be sized, placed, turned and faded, and text art in seven styles.
- Sermons with notes, reading plans, a passage lookup, and links into Veritas Logos.
- A Bible reader (Berean Standard Bible and King James Version, both public domain) in the Word tab: pick a book and chapter, tap verses to highlight them in four colors, write private notes, copy, share or see related passages. Highlights and notes sync with the account and show under My notes.
- Related passages under sermons and in the reader, from OpenBible.info's cross-references (CC BY): the ones people voted most useful, up to six per verse.
- "From our church on this passage": wherever a passage shows (the reader, a sermon page, the builder), the church's earlier sermons, lessons and studies on it, and a marker on the verses they covered.
- "Open in Logos" buttons (ref.ly links) for people who use Logos Bible, on by default for people who preach and teach. Settings chooses where Read buttons and passage look-ups open: the Bible here, Veritas Logos or Logos.
- Appearance (Me, Settings): System, Light, Dark, or Sanctuary, a pure black mode for darkened worship services. Sanctuary dims photos and the campus map and keeps buttons from glowing; QR codes stay white so they still scan.
- Events with sign-ups that can include kids, Google Calendar links and directions.
- Classes and Sunday school (several sections and hours, each named) and small groups, with a room or place, a single date or a weekly schedule with start and end dates, and registration that is not needed, required, or approved by the leader. Each can have a photo, shown in the lists and at the top of its page.
- Parent portal: each child's classes, groups and events, the teacher and room, what the class is learning, and check-in and check-out.
- Chat: group and class chats, teacher and parent chats, leadership chat and direct messages.
- Prayer wall, member directory, giving, kids and volunteer check-in, Watch live with the order of service, and a QR code scanner.
- Households with allergies (printed in bold on name tags and flagged for teachers), care notes, and the people allowed to pick up each family's kids, with photos.

**Ministry tools**, by permission
- Sermon builder, Sunday school lesson builder (for teachers assigned to a class) and Bible study guide builder. Add Scripture (filled from the BSB or KJV), points, keynotes, media, text, questions, cues that can show a QR code, and private notes. Each block is shown on screen or kept private, with its own speaker notes. The presenter page lists every block with its slide number and notes, plus your resource notes.
- Service plans: the order of service with start times, who leads each part, and team notes. Save segments you repeat every week and add them to any service, or copy a whole service to the next week.
- Reorder segments and builder items by dragging the handle, with the up and down arrows, with the arrow keys, or by picking a position when editing one.
- Named layouts: save a service plan or a sermon, lesson or study outline as a layout, then start new ones from it or add it to an existing one. For each segment or item, keep everything, only some sections (song verses, Bible verses, paragraphs, sermon items, parts of a graphic), just an empty slot, or leave it out.
- Save a single segment or builder item for reuse the same way, with all or part of its content.
- Songs are built from sections: intro, verse, pre-chorus, chorus, bridge and outro, plus the church's own kinds (tag, interlude, vamp...). Each section has a label you can change and its own words; an intro or outro without words is instrumental. Paste a whole song and it splits at headings like "Verse 1" or "[Chorus]". The order is built from the sections, so a chorus can repeat, and each service can sing only some sections.
- In the presenter, the song on screen gets a button for each section (keys 1 to 9 work too). The screen shows only the section being sung. A section later in the plan skips ahead to it; one already sung, or not in the plan, plays and then the plan carries on. Display windows, stage displays and overlays follow along.
- Presentation: run a service plan or a built sermon as a slideshow (arrow keys, swipe, black screen, logo screen, full screen, and a display window for a second screen on your own website) or let someone scroll through at their own pace.
- QR codes for joining the church, the landing page, giving, events, registration, classes, check-in and check-out, as PNG or SVG.

**Volunteer teams and the worship team's screens**
- Teams with positions (Worship: worship leader, vocals, keys and so on). People ask to join a team, or a scheduler adds them. A request waits for a scheduler to approve it (one at a time, or **Approve all**), unless the church pre-approved that person or everyone, under **Admin, Approvals**.
- **Admin, Approvals**: requests (room bookings, joining a volunteer team, joining a class or group whose leader approves) notify everyone who can approve them; each kind can be turned off, and the person asking can untick it for one request. The page also lists what's waiting and sets who's pre-approved to serve: nobody (every request is reviewed), everyone, or chosen people. The security rules hold the same line: your own request stays a request until someone approves it.
- **Nobody approves their own request.** If the person asking can approve that kind of request, it's approved on the spot: a room is booked, they're on the team, they're registered for the class or group (its teachers and leaders count too). A request already waiting is approved the same way the moment its owner is given the privilege, and they get a notification saying so.
- **Dashboard and reports.** Admin, Dashboard shows the church at a glance: key numbers, what needs attention (requests to approve, new people not reached, open volunteer spots, screens to pair), attendance, giving, new people, coming events, volunteers, and classes and groups. Each widget shows only to roles allowed to see what's in it, and each person hides and reorders their own. Reports has a page each for people, classes and groups, serving, events and giving (by giver, fund and method, new givers and people who stopped), all with CSV downloads.
- **Print and export reports.** Every report page has **Print or export**: view it as a clean report page, print it or save it as a PDF, or download it as Excel (.xlsx, a sheet for each part), Word (.doc), a web page (.html) or CSV.
- **Custom reports** (Reports, Custom): pick any numbers, charts, breakdowns and tables from the report pages, with their own range, location and a note at the top. Give one a weekly or monthly schedule and it runs by itself the first time someone who can see it opens the app on or after that day, saves a copy with the numbers as they were (the last 12 are kept), and notifies the people chosen. Copies can be opened, printed and exported any time.
- **Showing media on a display.** Whoever is presenting, on the main screens or in a room, can put a video from a link (YouTube, Vimeo or a video file), a website, or a picture, PDF or video from their own device on the display, then go back to the slides where they left off.
- **Who was here.** Open the app during a service and it asks whether you're here. Each member also has an attendance card (Me, My attendance) a greeter can scan, and staff can tick people off a list. Reports, Attendance shows each person's count, when they were last here, and who hasn't been seen in 4 weeks.
- **Birthdays and milestones.** People add their own dates (Me, My dates); pastors and staff see what's coming on the dashboard and get a note on the day.
- **Pledge campaigns.** A goal for a fund with pledges and progress (Admin, Pledge campaigns), shown on Give and the dashboard. Members see totals, never each other's pledges.
- **Email people.** Write to everyone, a role, a class or group, a team, or people not seen in 4 weeks, from Connect, Email or Admin, Email people. Members can also email anyone listed in the directory from Connect, Email (or a person's directory page) without seeing their address. Email comes from the sender's own name at the app's mail domain, like wesparker@mail.ourfaithfulchurch.com, and replies go to the sender's own inbox. Each person gets their own copy.
- **Activity log.** Who did what, newest first, for the people who manage the church account (Admin, Activity log). It can only be added to: nobody can change or remove a line.
- **Sensitive records** (Admin, Sensitive records): for children's records, private prayer requests and giving, the permissions that open each, every role and person who has one, and who has opened or downloaded them lately. Opening one of those screens, printing the check-in roster or downloading statements adds a line to the activity log, once per screen per sign-in (`src/js/47c-sensitive.js`).
- **Working through an internet outage.** Everything a device has open keeps working offline (check-in, pickup, the presenter, lessons), and its changes are saved there and sync by themselves when the connection is back. A bar says the device is offline; giving, email, texts and notifications say they need the internet instead of failing. On reconnecting, a record changed only on this device is kept; one changed in both places takes the server's version, except check-ins and pickups, who was here, attendance and serving, where the device that was in the room wins (`src/js/70b-offline.js`, tested by `test/offline.mjs`).
- **When something breaks on Sunday.** The kiosk's done screen has **Tags didn't print?** (print again, choose another printer, or show the tags large to copy by hand, and the check-in team is told). The check-in roster has **Print roster** (every room, pickup codes, allergies and who may pick up), and a pickup that was opened but not finished shows at the top with the kids still waiting. **Admin, If it breaks on Sunday** is a page to print for the check-in desk and the booth (`src/js/59b-sunday-backup.js`).
- **Moving a church in** (Admin, Import): a CSV file of people from another church app (Planning Center, Breeze, Tithely, ChurchTrac or a spreadsheet). Match its columns, check a preview that lists every problem and everyone who may already be here (add to them, import as new, or skip), then import. Rows with the same household come in as one family with its children, birthdays and allergies; a Groups column adds people to classes and groups that are already here. People come in without accounts, like first-time families at the kiosk. A second kind of file brings in past gifts for giving history and statements. The page explains why recurring gifts can't be moved and how to ask givers to set them up again (`src/js/47d-import.js`).
- **Duplicates** (Admin, Duplicates): people with the same email, phone or name, and a merge that moves a record without an account onto the other, with family, pickups, check-ins, groups, gifts and follow-up.
- **Follow-up owners**: each hand-off and status change goes in the person's history, a reminder date notifies whoever is following up, people waiting more than three days for a first contact are flagged, and **Who's following up** shows each person's open, reached and time to first contact (`src/js/60b-followup-owners.js`).
- **Volunteer screening** (Admin, Volunteer screening): the teams that need a background check, each person's status, date and expiry (two years to start), expiring and expired first. Someone not cleared can't check in to serve on those teams, and the check-in roster flags them (`src/js/57b-screening.js`).
- **Backups** (Admin, Backups): encrypted with AES-256-GCM in the browser, with a 52-character recovery key the church prints and keeps. Backups go to a folder the church chooses (Chrome and Edge) on a daily or weekly schedule while the app is open there, keeping the newest few, or download any time. A **Sunday Pack** holds only what a service and kids check-in need this week, with no giving, prayer, notes or contact details, and expires after seven days. Either opens with the recovery key to see what's inside (`src/js/78b-local-vault.js`).
- **Bank and books** (Treasurer, Bank and books): a journal of gifts and paid expenses for any dates, as a CSV for QuickBooks Online and Xero or an IIF file for QuickBooks Desktop, with each fund as a class. Choose a bank statement CSV and each deposited offering and each day's online gifts (paid out a few days later, less fees) is matched to what arrived; what's missing on either side is listed, with a matching report to download. The statement stays in the browser (`src/js/98ac-bank-match.js`).
- **The booth workspace** (`src/js/51d-booth-desk.js`): on a computer 1200 pixels wide or more, Booth mode puts the order of service with clock times on the left (the part on screen counts up, amber once it runs over; click a part to cue it), Preview, Program and the controls in the middle, the room's screens and the stage display on the right, and a status bar for the internet, the booth check, commands and screens online. A booth volunteer's **Your day** on Home also shows whether the next service's screens are online.
- **Rehearsal in the booth** (`src/js/51b-booth-operator.js`): **Rehearse without changing the screens** lets a volunteer run through the service while the audience, stage, overlay and lobby screens keep what was live. Program is labelled **Simulated**, armed cues only say what they'd do, and the screens keep hearing the live slide's heartbeat. **End rehearsal** puts the booth back where the screens are. Under Take, the booth says where Take sends (Audience, Stage, Livestream overlay, or the simulated Program).
- **Screen connection states** (`src/js/72k-screen-wall.js`): the screen wall, the booth's screens and its status bar use the same plain words: Online, Reconnecting (not heard for 5 to 15 minutes), Offline since a time, or Not connected yet. Each screen wall tile names the room, the profile (its look) and what it shows.
- **Kids check-in kiosk**: Choose your household, Check in · Labels · Pickup along the bottom, **Need help?** on every step (it messages the check-in team, or starts a guest check-in), and after check-in a print check (**Tags printed. Done** or **Tags didn't print?**) and how pickup works.
- **Security Command status** (`src/js/98b2-security-status.js`): every section opens with the campus, the mode (Normal operations, DRILL or LIVE, large during a drill or protocol), whether updates are current, and during a drill or protocol **Assigned tasks** and **Acknowledgments** (each team or room is Acknowledged once everyone in it is marked safe; names stay in Roll Call).
- **What's new** (`src/js/73c-whats-new.js`): in the demo bar, on Home in a training church, and under Me, What's new in every church. Each feature opens a box saying what it does, who it's for and what to try. In the demo, **Try it in the demo** opens the feature with that step waiting in the demo bar (the booth and kids lessons open their walk-throughs); anywhere else, **Go to** opens the feature's page.
- **Dashboard and reports scope** (`src/js/61-reports.js`, `79-dashboard.js`): the campus, the date range, when the numbers were last worked out and Refresh sit at the top of the dashboard, every report and the report drawer, and carry from one to the next. Attendance and Giving on the dashboard follow the chosen range, and report downloads are named for their scope (`people-main-campus-last-8-weeks-2026-12-01.csv`). **Needs attention** lists each piece of work with its owner (or No owner), its state and one action that opens it: Review, Assign, Count, Verify, Deposit or Pair.
- **Screens that come back on the right slide** (`src/js/72n-screens-reconnect.js`): the booth numbers every change and repeats where it is every 4 seconds while presenting. A screen only takes a change newer than what it shows, so a late message never pulls it back; one that reconnects or reloads catches up on the next beat, and after a reload it shows its last slide straight away instead of the logo. Beats a screen already has are dropped before any screen redraws. While the booth is quiet the screens keep the last slide; only the stage display shows a small amber dot, and the screen wall says how long since it heard the booth (tested by `test/reconnect.mjs`).
- **The Sunday Pack in the booth** (`src/js/72o-booth-pack.js`): when the booth or the presenter opens online on a computer with the church's backup key, it keeps this week's Sunday Pack in the browser, encrypted (refreshed every 12 hours), and saves the pictures and videos this week's slides use. Offline, the booth's page, its status bar and the offline bar offer **Run from this week's Sunday Pack**: the pack's plans, songs, lessons and sermons are added without replacing anything newer, as read-only copies that are never sent to the server. An expired pack won't load, and running from one is logged.
- **The local hub** (`hub/hub.mjs`, `src/js/72p-hub-link.js`): during an internet outage the booth computer runs `node hub/hub.mjs` (Node 20+, OpenSSL, nothing to install) and becomes the church's server on its own Wi-Fi. Devices keep using the app at its usual address and pair once with the 6-digit code on the booth computer's **Local hub** page (`#hub`, shown only on that computer, with a QR code) from Me, Local hub (`#hub-join`). After that, what the booth presents reaches every paired screen, and check-ins, pickups, who was here, attendance and serving reach every paired device, all encrypted (`72m-hub-pairing.js`); the hub keeps those records in a file and refuses anything unencrypted. Back online, each device sends its own changes as usual. Tested by `test/hub.mjs` and an end-to-end check in `test/demo.mjs`.
- **Sunday worship demo** (`#boothdemo`, `src/js/98y-booth-demo.js`): five steps through Sunday from the booth: the service plan, the band's set list, the booth, the stage display and the screen wall. **Sunday Worship** in the website's demo chooser opens it.
- **Pairing devices to the local hub**: the handshake and encryption the booth's local hub uses during an internet outage. A device pairs with the 6-digit code on the hub's screen (ECDH P-256, with an HMAC proof keyed by the code each way so nobody on the Wi-Fi can pair or pose as the hub), then every message is AES-256-GCM with a counter so replayed or changed messages are refused. Codes expire after five minutes or five tries (`src/js/72m-hub-pairing.js`).
- Shared computers also sign people out after a set number of hours (12 to start), even while they're busy, so a workstation doesn't stay signed in overnight (Admin, Workstations).
- **Media library and Find media.** Every place that takes a picture (the Home banner, landing pages, events, sermon art, classes and groups, slides, signage, map places) has **Find media** next to **Choose image**. It searches the church's own library, free public domain and CC0 photos from Openverse, and Pexels and Pixabay photos and videos once the church adds its free API keys (Admin, Media library). It also links to the church media sites FreeShow lists at freeshow.app/resources, grouped by free, free with terms, and paid. Whatever is picked is saved in the library with who made it and where it came from. Pixabay pictures are copied into the app, as Pixabay asks; others are copied when the site allows it.
- **Motion backgrounds.** A service plan, any part of it, or a built sermon or lesson can have a photo or a silent looping video behind its lyrics, Scripture and words. Signage gets a **Video or motion background** slide, and the Message, Bible verse and Giving slides can have a background too. A video file in a builder's media block plays on the slide.
- **Campus map.** Draw a layout of each location (Admin, Campus map): rooms, hallways and paths, entrances, exits, restrooms, stairs, elevators, parking and more, on as many floors as you need. Trace over a floor plan, site plan or aerial photo, and give each place a photo, a note, search words ("diapers", "coffee"), a button (Check kids in, a sign-up form, any web address), a "has steps" flag, or hide it as staff only. Visitors filter by kind of place, search by name or by what's on there today, zoom in, share a place, and get step-by-step directions drawn on the map, across floors and step-free if they ask. Print a "You are here" QR sign for any place: scanning it starts directions from that spot. A location can also show maps built on other services as tabs, next to the built-in map or instead of it: Mappedin, Mapme, Google My Maps, MazeMap, Concept3D, Situm, Felt, ArcGIS Online, 360° tours (Matterport, Kuula, Momento360) or any other service with an embed code. The app walks through building it there and checks the pasted code.
- **The campus map on church screens.** Give each signage screen, room display or kiosk its spot on the map (Screens and devices). A **Campus map: you are here** signage slide shows the map with that spot marked and a QR code that opens the map on a phone, starting there, so one playlist works on screens all over the building. A check-in kiosk can show **Find your way** instead of check-in, or both: visitors search or tap where they're going, watch the path drawn from the kiosk (across floors too, step-free if they ask), read the steps, and scan a QR code to take the same directions on their phone. The map opens for anyone with the link, even without an account, for public locations. A kiosk left alone for 90 seconds goes back to the start.
- **First-time visitors.** Someone who joins the church in the app is asked whether it's their first visit. If so they fill in a visitor card about themselves and their family (it goes to Connect cards and New people), land on Plan your visit, and get a welcome message. The message and its buttons are yours to change (Admin, Welcome for new visitors).
- **Deactivating a church account.** The primary account holder can deactivate the church (Admin, Deactivate church account); an administrator the primary has given that privilege can ask, and the primary approves or declines. The app spells out what it means first and makes the person type the church's name: the church is hidden from everyone else and removed from the list of churches, giving stops, and screens are signed out. The primary can reactivate it for a year. After that everything in it is permanently deleted. Reminders go to the primary by email and in the app with 180, 90, 30, 14, 7, 3 and 1 days left. On a live site the server owns all of it: the rules hide the church, a browser can't change the deactivation record, and an hourly job sends reminders and removes the data (SETUP.md step 13).
- Schedulers ask people to fill positions for each service plan. The schedule shows who's confirmed, waiting or can't serve. **Fill open spots** asks the team members who are free, skipping anyone away that day or already serving, and spreading the asks so the same people aren't asked every week. Schedulers can remind people who haven't answered, mark someone confirmed, or message them.
- Volunteers see requests on Home and under **Me, Serving**, accept or decline with a note, and add the dates they're away.
- Notifications under the bell: asks, answers and reminders. Once push is set up they also go to people's phones.
- Stage display: a confidence monitor for the band and preacher with the words now, what's next, the clock, time left in the current part of the service (it turns red when over), speaker notes, and messages from the booth ("Repeat the chorus"). Use it as the Stage view on the operator's screen or open it as its own window.
- Countdown segments that count down to the service start time or for the segment's length.
- Livestream overlay: a see-through page for OBS, vMix or Streamlabs that puts lyrics, Scripture and live captions in a lower third.
- Live captions turn the preacher's words into text with the browser's speech recognition (Chrome, Edge or Safari) and show them on the overlay.

**Digital signage and church devices**
- Signage playlists for lobby, hallway and kids-area screens, in landscape or portrait, with the church's colors, a dark or a light look, and the time in the corner.
- Slides that fill themselves in: a welcome with the Home banner, this week's service times with a countdown to the next service, current announcements, upcoming events (as a list, or one per slide with a QR code to sign up), today's classes and their rooms, the latest sermon, and a Bible verse. Others are written by hand: a message, a picture or flyer, a QR code to anything in the app, and giving with the text-to-give number. Each slide can have its own length and start and end dates. A playlist for one location leaves out other locations' announcements, events and classes.
- **Screens and devices** signs in the church's shared screens as devices, not as people: check-in kiosks, signage screens, presentation screens, stage displays, livestream overlays and the booth computer. Add a device, then open **Set up a church device** on it (or scan the QR code) and enter the 6-character code. It stays signed in and only opens its own screens, keeps the screen awake, and needs the exit code to leave.
- A paired kiosk starts itself for the service happening now or next at its location, with its own label size. Presentation screens, stage displays and overlays follow whatever the booth presents at their location, and show a signage playlist or the church's logo in between. The booth computer lists the coming service plans and sermons to present.
- Staff see each device's status (waiting to pair, online, last seen) and remove a device to sign it out right away.
- A pairing code is shown only once the server has it, so it works the moment it's on screen. In the demo, in training and in the preview nothing leaves the browser, so codes made there are marked **practice codes** and only work in that browser. A code that fails says what to check. A browser left in the demo or training still pairs with a real code: it leaves the practice copy and comes back as the device.
- Devices are paired once. A paired device keeps its own sign-in and signs itself back in after a restart, a power cut, a long time offline or lost browser storage, showing "signing back in" instead of the sign-in screen. Only removing it under **Screens and devices** ends that.
- **Rooms** (under Screens and devices) gives each room at each campus a room number and where it is ("Education building, 2nd floor"). Renaming a room carries through to its bookings, classes, events and displays.
- **Room displays** are TVs and projectors in classrooms and conference rooms. The teacher of a class that meets there, or whoever has an approved booking, can present to it from their own phone or laptop (from 15 minutes before their time until it ends), by scanning the QR code on the screen or with **Present** on the class page or the Rooms screen. People with **Present on any room's display** can present any time. When the time is up or they stop, the display goes back to its signage playlist, or to showing what the main screens show. The main screens never show a presentation meant for a room.

**Kids check-in kiosk, new people and reports**
- A self check-in kiosk for a tablet at the kids area. Families find themselves by the last four digits of their phone or their last name, tap who's here and get a name tag for each child plus a pickup tag with the same code. First-time families add themselves as guests in a minute. An optional exit code keeps kids from leaving kiosk mode, and the kiosk returns to the start if a family walks away.
- Name tags in three label sizes (4 × 2 in, 2.25 × 1.25 in and 62 × 29 mm), with allergies in a black band.
- At pickup, staff enter the code and see the parents, family and authorized pickups with photos, then choose who the kids were released to. Rosters show allergy alerts for each room.
- Newcomer follow-up: connect cards, first-time kiosk families and new members land in one list. Each person gets the church's next steps as a checklist, someone to follow up (who's notified), call, text and email buttons, a status and a notes log.
- Reports: weekly or monthly attendance (in the room, kids and online), new people and how they came, and giving by week or month and by fund. Every chart has a hover readout, a table view and a CSV download. Record head counts after each service; kids check-ins are counted for you.

**Paid events, forms and rooms**
- Ticketed events: ticket types with prices and limits (Student $85, Adult leader $40), a checkout, receipts by email once payments are live, cancel and refund, and a sign-up list with payments and CSV download.
- Ticket payments in the app, in person with cash or check, or a part at a time with what's left tracked. People with **Take cash and check payments** (or named on the event) record payments and email or text a receipt; the **Event tickets** report shows who's paid, how, to whom and what's owed, with filters and grouping.
- After any payment, a pop-up offers a receipt with a QR code and barcode that saves to the device or prints. Event sign-ups come with a ticket (QR code and barcode) to show at the door.
- **Event check-in**: a phone, tablet or "Event entry" device scans tickets (or finds people by name) to check them in and out; kiosks can let people scan their own ticket.
- **Payment kiosks**: buy tickets, pay what's left, or give, by card on screen, on the person's phone, on a Stripe or Square card reader, or in cash or by check with a staff code. Receipts and tickets print, email or text.
- **Printing**: with QZ Tray, each kiosk or computer sends receipts, tickets, name tags and reports each to its own printer.
- **Texting**: off by default. A church links its own Twilio account, turns texting on, and picks how each kind of message goes out (app notification, email, text): receipts, tickets, event and serving reminders, messages to groups, and Text to give. STOP and START replies are handled.
- Forms built from 12 kinds of question, including multiple choice, checkboxes, dates and a signature pad. Start from a template: permission slip, event questions, volunteer application or contact update. Share by link or QR code, list on the Connect tab, attach to an event, or add a fee.
- Permission slips take one response per child, prefill allergies from the household, and collect a parent's drawn signature and typed name. An event with a slip asks for it after sign-up and shows which kids still need one.
- Responses with search, a detail view with the signature, and CSV download. Someone chosen is notified of each new response.
- Room booking: a day view of every room with what's in it (bookings, events, classes and groups, and worship services), requests once or weekly, live conflict checks that suggest rooms that are free, and approval by people who manage locations. Events can't be saved into a room that's already in use.
- Payments go through one checkout, with the processor each church picks under Admin, Giving: Stripe, PayPal or Square. A church that already uses Tithe.ly, Pushpay, Givelify or another giving service can link its giving page instead. In the preview and until a processor is connected, checkout runs in test mode and nothing is charged.

**Sermon media and AI help**
- Choose a sermon’s audio recording or video. Direct recordings use the expanded player and mini-player, with seeking and playback speeds. Minimize a direct video or choose **Listen to video** to keep its sound playing as you browse. Embedded videos such as YouTube and Vimeo use their provider’s controls.
- Transcripts pasted in, opened from a text, VTT or SRT file, or taken from the live captions of the last presentation. Timed transcripts let people jump to that moment in the audio. Each transcript can be searched on its sermon's page.
- A searchable archive: the Word tab searches titles, passages, speakers, series, summaries, outlines and every transcript, shows where each match was found, and filters by book of the Bible.
- A podcast feed (RSS with Apple Podcasts tags) built from every sermon with audio, with a readiness check for cover art, owner email and file sizes, and a download of feed.xml.
- AI help through Veritas Logos for people who teach: small-group discussion questions from a sermon (into a new study guide or the builder), a full kids Sunday school lesson from Sunday's passage, and a sermon summary and outline. Each prompt carries the passage text from the Bible data shared with Veritas Logos, and every result arrives as a draft to check and edit. In the preview it uses Claude through the page; on your own site it calls your AI function.
- Reading plans from a topic: under Admin, Reading plans, **Draft a plan from a topic** suggests a 5 to 30 day plan. Every reference is checked against the Bible (made-up ones are left out), and it opens in the plan form for a person to change and save.

**Notifications, Spanish and accessibility**
- A notification center under the bell for asks to serve, answers, reminders, messages, room requests, form responses and new people to follow up. Announcements can be sent as notifications too.
- Reminders the day before you serve, an event you signed up for, or your class or group meets.
- Push notifications through the service worker: turn them on under Me, Settings. While the app is open in the background it shows them on its own; with Supabase and VAPID keys set up, the server sends them when the app is closed. Quiet hours hold them from 9 PM to 7 AM.
- Choose which kinds you get: announcements, messages, serving, events and classes, and staff updates.
- Spanish for member screens: tabs, menus, buttons, forms, check-in (including the kiosk families use) and dates. It follows the phone's language until someone picks one. What the church writes stays as written.
- Larger text (two steps up), more contrast, reduced motion, a skip-to-content link, and focus that moves to each new screen for keyboard and screen reader users.
- Read aloud for Scripture passages, sermons and transcripts, announcements and published outlines. It picks the most natural voice on the device, says references the way people read them ("John chapter 3, verse 16"), and Settings lets each person choose a voice (an English one too, in Spanish, for the Bible) and a speed.

**For admins**
- A landing page built from blocks: banners, graphics and photos you upload, information, buttons and links, video, embedded pages, events, classes, service times and social links.
- Webhooks for thirty events in six groups, including announcements, events, sermons and classes being added, changed or removed, so a website or social media account can stay up to date. Guided setup for Zapier, Make, website and social media automations, Slack, Discord, Microsoft Teams and Google Chat (chat apps get a readable message), or your own server (signed with HMAC-SHA256). Each webhook can be limited to some locations, and each message carries a readable summary and a link. Embedded pages listed in the app.
- Announcements, events, sermons, reading plans, classes and groups, prayer moderation, connect cards, check-in rosters, people, and giving reports.

### Song lyrics and copyright

The app doesn't fetch lyrics from the web. Most worship songs are copyrighted, and churches project them under a CCLI license. Songs are pasted in, with "Find on SongSelect" and "Find a hymn" search links. Song slides show the copyright line, the CCLI song number and the church's CCLI license number. Hymns published before 1929 are public domain; the sample church includes three.

**Verse of the Day.** A Home section (on by default, movable in Admin, Home screen) shows a verse each day from the BSB. The reference is YouVersion's Verse of the Day from the Veritas Logos Bible service in this Supabase project (`bible-texts/votd`); without an answer (offline, in the Claude preview) it picks from the app's own list.

**Hymn library.** Songs and lyrics opens a library of 282 public-domain hymns from the [Open Hymnal Project](https://openhymnal.org/), built into `public/hymns/hymns.json` by `node tools/hymns.mjs /path/to/openhymnal` (a copy of its data is at github.com/mzealey/openhymnal). Only scores whose copyright line says public domain are kept. Each hymn has its words in verses and refrains, key, time signature, topics and Scripture references; there are no guitar chords. Add copies a hymn into the church's songs, marked public domain.

**Song files.** "Import songs" reads OpenLyrics XML (what OpenLP exports), OpenSong song files and plain text or ChordPro, keeping chords as inline [G] chords. The song editor's "Export for OpenLP" saves a song as OpenLyrics XML, which FreeShow and other worship programs also read.

### Veritas Logos

Sermons, groups, reading plans and builder documents link into Veritas Logos to read a passage, ask about it, or start a study guide on its topic. The Bible text used by the builders comes from Veritas Logos's data (`../veritas-logos/public/data/bible`), and the build copies it in, so it isn't stored twice.

The default link is your private Veritas Logos page, so links only open for you. For members to use them, host Veritas Logos on a public site and change `PLATFORM.veritasUrl`, or set it per church under Account details.

## Try it

The preview keeps everything in the browser and starts with three sample churches. Under **Me, Preview tools** you can become the primary account holder of a sample church or try any role. **Reset sample data** starts over. No money moves. The sample church's photos are in `public/demo` and are only for the demo and training; real churches add their own.

The live app has the same sandbox, in two forms, for anyone to open without an account:

- **Demo** (`?demo`, or **Try the demo** on the sign-in screen): a sample church. The first visit asks how you serve (teacher, booth or worship team, pastor or office, member or visitor), puts you in that role and opens the screen that person starts from, with one task to try under the demo bar (`src/js/73b-demo-start.js`). Create and change anything; **View as** shows the church as any role, and **What's new** in the demo bar lists the newest features. The website's demo chooser, under the hero, opens one role directly and skips the question: **Member** (`?demo&start=member`), **Staff** (`?demo&start=admin`), **Kids Ministry** (`?demo&start=teacher#kidsdemo`) and **Sunday Worship** (`?demo&start=booth#boothdemo`). **Try the demo** opens `?demo` and asks.
- **Kids ministry demo** (`?demo#kidsdemo`, linked from the website's Kids section): five steps through a Sunday morning for kids, each opening the real screen with a note on what to try: a Sunday school lesson, the check-in kiosk, check-out with the pickup code, the parent portal, and child reunification in Security Command if there's an emergency. `#kidsdemo-lesson`, `-kiosk`, `-pickup`, `-parents` and `-reunify` open one step. The website's pictures of it come from `node tools/site-shots-kids.mjs`.
- **Training** (`?training`, or **practice in training**): the same, plus a checklist of 21 exercises across giving, events, groups, services, presenting, check-in, signage, roles and reports. Each ticks itself off when it's done. Staff who are signed in can also train on a practice copy of their own church from **Me, Practice, Training**.

A **shared training church** (`src/js/74-training-church.js`, Admin, Training church) is the team version: a practice church in the database, created from sample content or a copy of the real church's setup, that everyone on the team joins with an invite link. It never takes payments or calls outside systems, and its administrators can reset or delete it.

The demo and training sandboxes run in the browser only (`src/js/73-sandbox.js`): the app never talks to Supabase while a sandbox is open, payment processors connect in name only, and no money moves. **Reset** starts over; **Exit** goes back to the live app, and the practice data waits for next time.

## Build and test

Needs Node 22 or later. There are no dependencies.

```bash
node build.mjs          # writes dist/: index.html (one self-contained file), icons, the QR reader and the Bible text
node test/smoke.mjs     # clicks through every feature at phone size (needs Playwright)
node test/install.mjs   # install readiness: manifest, dove icons, launch route, service worker, saved themes, no surprise prompts
node tools/release-evidence.mjs --label after   # before-and-after captures with role, route, viewport and theme (see ROLLOUT.md)
node test/live.mjs      # the published setup: a sub-path and Supabase sign-in, sync, devices and payments (Supabase simulated)
deno run -A test/payments.ts   # the payment functions with Stripe, PayPal and Square stand-ins
node test/lifecycle.mjs        # the church-lifecycle function: emails, stopping recurring gifts, clearing files (stand-ins)
TZ=America/Los_Angeles node test/timezones.mjs   # dates and times follow the church's zone, not the phone's
PGLITE_DIR=<folder with @electric-sql/pglite> node test/live-channels.mjs   # who may hear and send on the private live channels
PGLITE_DIR=<folder with @electric-sql/pglite> node test/control-keys.mjs     # control keys for a Stream Deck: who makes them, limits
node test/offline.mjs        # what's kept when a device that worked offline reconnects
node test/import-vault.mjs   # the CSV reader for imports, and backup encryption and recovery keys
node test/books-hub.mjs      # matching deposits to a bank statement, and pairing devices to the local hub
node test/reconnect.mjs      # screens catch up after a reconnect and never step back to an older slide
node test/hub.mjs            # the local hub: pairing, relaying, refusing unencrypted messages, reconnecting
PGLITE_DIR=<folder with @electric-sql/pglite> node test/workstation.mjs     # workstation PINs, lockout, sign-in log, lock limits
```

Edit the files in `src/`, not `dist/`. `src/vendor/qrcode.js` (MIT) and `public/vendor/jsQR.js` (Apache-2.0) are the QR libraries.

## Going live

The preview runs everything in one browser. [SETUP.md](SETUP.md) walks through connecting real services, step by step:

1. **Host it** on Cloudflare Pages at its own domain (`https://ourfaithfulchurch.com/`, see SETUP.md, "Your own domain on Cloudflare"), on GitHub Pages with the included workflow (`.github/workflows/our-faithful-pages.yml`), or any static host. With a domain set as `home` in `config.js`, the `www` name and the address the app moved from forward to it.
2. **Shared data and sign-in** with Supabase: run `supabase/schema.sql`, turn on email sign-in (a code confirms the email, then a password for later), and put the project's URL and public key in `config.js`. `src/js/70-backend.js` then signs people in, loads what each person may see, writes only what changed, and follows other people's changes live. Row-level security in the schema checks each person's role and location access on every read and write.
3. **Real giving** with each church's own Stripe, PayPal or Square account, connected from Admin, Giving: the app checks the keys, sets up the processor's webhook itself and keeps the keys encrypted in Supabase Vault. Gifts (once or recurring with Stripe and PayPal), tickets, form fees and refunds are recorded when the person comes back from checkout and again by the webhook, once each. Stripe Connect through a platform account is optional. Text-to-give works through a Twilio number. Year-end statements download as PDFs.
4. **Push notifications** with Web Push (VAPID keys and a database webhook).
5. **AI drafts** through your own Anthropic API key, with a daily limit per person.
6. **Schedules** for webhook delivery and reminders, with pg_cron.
7. **Podcast feed** at a public address for Apple Podcasts and Spotify.

The server functions are in `supabase/functions/`: `payments-setup`, `checkout`, `pay-confirm`, `pay-webhook`, `refund`, `recurring`, `stripe-connect` and `stripe-webhook` (optional Stripe Connect), `push`, `reminders`, `webhooks`, `ai`, `podcast` and `sms`. The payment processors share one interface in `supabase/functions/_shared/payments.ts`.

Before launch, write a privacy policy that covers children's names, birthdays, allergies and pickup photos, prayer requests, messages and giving records.

## Project layout

```
src/index.html        Page shell
src/styles.css        All styles: bright and modern, with dark mode and the presentation console
src/js/00-util.js     Settings, permissions list, safe HTML, dates, Scripture and Bible text, images, QR, icons
src/js/10-seed.js     Sample churches, people, roles, classes, builder documents and a service plan
src/js/20-store.js    Data store, roles and location access, webhooks, schedules
src/js/30-ui.js       Router, layout, location filter, embeds, sheets
src/js/31-banner.js   Home banner and its designer
src/js/40-69          Screens: home and Watch live, word, events, connect (classes, groups, prayer, directory),
                      give, check-in, me and ministry tools, admin, landing page, builders, service plans and songs,
                      presentation, chat, QR, webhooks and embeds, parent portal, layouts, volunteers,
                      stage display and livestream overlay, check-in kiosk, follow-up, reports,
                      payments, forms, rooms, sermon media and podcast, AI drafts, settings, Spanish, PDF statements
src/js/70-backend.js  Supabase sign-in and sync (off in the preview and until config.js names a project)
src/js/71-signage.js  Digital signage: playlists, slides that fill themselves in, the full-screen player
src/js/72-devices.js  Church devices: pairing codes, device mode, screens that follow the booth, the booth computer
src/js/75-room-displays.js  Rooms with numbers and places, room displays, and presenting in a room
src/js/77-approvals.js  Approvals: who hears about requests, pre-approved volunteers, volunteer team requests
src/js/76-bible.js    The Bible reader, highlights and notes, cross-references, past sermons on a passage, Logos links, plans from a topic
public/bible/xref/    Cross-references from OpenBible.info (CC BY), one file per book, built by tools/xrefs.mjs
public/               Manifest, service worker (offline and push), icons, QR reader, config.example.js
supabase/schema.sql   Database tables and security rules
supabase/upgrade-4.sql  For a database made before signage and devices: run once
supabase/upgrade-5.sql to upgrade-10.sql  Payments, training churches, room displays, approvals, deactivating a church, attendance and campaigns: run each once on an older database
src/js/79-dashboard.js  The management dashboard and the detailed report pages
supabase/cron-lifecycle.sql    The hourly job for deactivated churches: reminders, and removal after a year
supabase/functions/   Server functions: payments, push, reminders, webhooks, AI, podcast, text-to-give, device pairing
supabase/cron.sql     Schedules for webhooks and reminders
SETUP.md              Step-by-step guide to going live
test/smoke.mjs        End-to-end check
test/live.mjs         Live-mode check against a simulated Supabase
```

## Known limits

- Downloadable calendar files (.ics) aren't offered; Google Calendar links are.
- With Supabase, each person's app loads everything they may see at their churches. That suits churches with up to a few thousand people; larger ones would need screens that load page by page.
- Name tags print through the browser's print dialog to whatever label printer the kiosk device uses. To print without the dialog, run Chrome with `--kiosk --kiosk-printing` and set the label printer as the default. Tags don't print in the preview.
- The stage display, display window and overlay follow the operator through the browser on the same computer, and through Supabase Realtime on any device once it's connected.
- In the preview, a "device" is another tab in the same browser, and device mode ends when the tab closes. Signage pictures are stored in the playlist, so keep them to a handful per playlist until Supabase is connected.
- Browsers only keep the screen awake while the page is visible. For a signage screen or kiosk, also turn off the device's own sleep and screen saver, and on a TV stick or tablet use its kiosk or guided-access mode so the browser stays in front.
- Live captions depend on the browser's speech recognition, which sends audio to the browser maker's service, and need a microphone the browser is allowed to use.
- Recordings and livestreams play by opening or framing the church's video link. Saving audio for offline listening needs the church to host its files on the same site.
