// ---------- How-to guides (#guides, #guide-<id>) ----------
// Short guides for the newer parts of the app, written for the people who use them (SETUP.md is for whoever runs the
// app). Reached from Help & support, the command box ("guide …"), the shortcut sheet, and "How it works" links on the
// pages they describe. Each guide: who it's for, a line on what it does, then sections of steps, and links to open
// the pages it talks about (only the ones this person can open).

const GUIDES = [
  { id: "computer", group: "Everyday", title: "Using the app on a computer", who: "Everyone", icon: "screen",
    summary: "On a laptop or desktop the app spreads out: a sidebar, wider pages, keyboard shortcuts and right-click menus.",
    sections: [
      ["The sidebar", ["In a window at least 1100 pixels wide, the bottom tabs become a sidebar.",
        "Below the main tabs are the workspaces your role opens: Sunday (presenting, screens, scheduling, check-in), Teaching (the builders and Game night), Safety and Office.",
        "Icons only folds it to a narrow strip. Each computer remembers your choice."]],
      ["Search and commands", ["Press Ctrl K (Cmd K on a Mac) anywhere to search people, events, groups, sermons and pages.",
        "It also runs commands: type \"new sermon\", \"plan a game night\" or a verse like \"John 3:16\".",
        "Press ? to see every keyboard shortcut for the page you're on."]],
      ["Lists and details side by side", ["Lists like People open the one you pick beside the list.",
        "↑ and ↓ move through the list; ↓ from the search box goes to the first row."]],
      ["Right-click and hover", ["Right-click a person, a block or a row for a menu of what you can do with it. Every item is also a button on the page.",
        "Rest the pointer on a Bible reference to read the verse, or on a person to see who they are."]],
      ["Reports and tables", ["Click a heading to sort, choose which columns show, and tick rows (Shift-click for a run) to copy or download just those.",
        "Copy pastes straight into a spreadsheet. Your sorting and columns are remembered on that computer."]],
      ["Your dashboard", ["Drag a widget by its handle to move it, or focus the handle and use the arrow keys. Narrow, Half and Full set its width; × hides it, and Customize brings it back.",
        "Click a key number or a report link to open that report beside the dashboard. Last year on Attendance or Giving shows the same weeks or months a year earlier."]],
      ["A second screen", ["The sermon builder's Second screen button opens the slides or your notes in their own window, to put on another monitor.",
        "The dashboard's Wall screen button opens it full screen, refreshing every minute."]],
    ], open: [["dashboard", "Dashboard"], ["reports", "Reports"]] },
  { id: "builders", group: "Teaching", title: "The sermon, lesson and study builders", who: "Pastors, teachers and group leaders", icon: "word",
    summary: "Write in panes: the outline, the block you're editing, a Study pane that follows your passage, and the slides.",
    sections: [
      ["The panes", ["Outline lists your blocks; Editor edits the one you picked; Study follows the passage; Slides shows what the room will see.",
        "Drag the edges to resize. Outline, Study and Slides open and close from the buttons above the panes.",
        "Pane layout picks a ready arrangement (writing, studying, Veritas research…) or saves your own. Your default follows you to any computer."]],
      ["Writing quickly", ["Changes save as you type.", "From the outline: Enter adds a block below, Alt+↑ and Alt+↓ move it, Ctrl D duplicates, Ctrl H keeps it private or shows it on screen, Delete removes it, Ctrl Z undoes.",
        "Ctrl-click or Shift-click to select several blocks, then act on all of them from the bar above the outline or a right-click."]],
      ["The Study pane", ["Passage shows the text, in BSB or KJV, with Insert to add it as a Scripture block.",
        "Related lists cross-references; Past sermons (or teaching) shows what your church has done on the passage.",
        "Veritas lists the people and places the passage names and looks up people, places, topics, church history and Bible stories. Open one to insert its passages, or add it as a private note or text on screen.",
        "Veritas site shows the whole Veritas Logos app beside your writing.",
        "The pin keeps the Study pane on one passage while you work elsewhere."]],
      ["Presenting and rehearsing", ["Present opens the slides; Presenter page prints or shows your notes.",
        "Second screen opens the slides or your notes in a window for another monitor. They follow the block you're on, and the arrow keys there move the builder too."]],
    ], open: [["docs-sermon", "Sermon builder"], ["docs-lesson", "Lesson builder"], ["docs-study", "Study builder"]] },
  { id: "games", group: "Teaching", title: "Hosting a game night", who: "Pastors, staff, teachers, group leaders and media", icon: "game",
    summary: "Bible games on the big screen, played on phones: no app or account for players.",
    sections: [
      ["Quick start", ["Game night, Host a game night: pick the games, rounds, difficulty and teams, then Open the room.",
        "Put that screen on the TV. Players scan the QR code (or open the app's address with #play) and type the 4-letter code and their name.",
        "Press Space or Next to move through the night. A round ends early once everyone has answered."]],
      ["The games", ["Bible Quiz: four answers; faster scores more.", "Name Scramble: unscramble a name or place; three tries.",
        "In Order: put four events in order.", "Who Am I?: clues one at a time; guess early for more.",
        "Fake Out: write a fake answer, then find the real one.", "Bible Board: categories and values, buzz in, and a final wager."]],
      ["Planning ahead", ["Plan a game night lists the games in the order you'll play them, each with its rounds, difficulty and questions. It shows each game's start time and the night's length.",
        "Difficulty is Kids, Easy, Medium, Hard or Mixed (easier first, harder later), for the night or per game.",
        "Questions can be built-in, your own (Your questions, or drafted from a sermon), or generated from Veritas Logos: pick the night's topics (people, places, stories, scriptures, the timeline, church history, topics, or specific ones), and each game uses them at random or its own."]],
      ["Reviewing and printing", ["Prepare the questions, then Approve, Edit or Flag each one. A flag says what's wrong, with a note; Fix flagged questions sends your notes to be fixed or replaces the question.",
        "The room opens once every prepared question is approved, and plays exactly those.",
        "Print the outline: the itinerary, how to play each game, and the questions with or without answers."]],
    ], open: [["games", "Game night"], ["gameqs", "Your questions"]] },
  { id: "booth", group: "Sunday", title: "Presenting from the booth", who: "People who present", icon: "screen",
    summary: "Run the slides from a computer with Preview and Program, every screen on its job, and cues for OBS and the stage.",
    sections: [
      ["Booth view", ["Preview (green) is what goes up next; Program (red) is what the room sees. Take, or Enter, sends Preview to Program.",
        "Click a slide to cue it, double-click to take it straight away, Escape uncues. Take with picks a cut or a fade.",
        "Booth mode is turned on under Admin, Features, Try early."]],
      ["Screens on the booth computer", ["Set up screens gives each display plugged in a job: operator, audience slides or stage display. Open my screens puts each window on its display.",
        "Each audience screen can have its own look: full slides, words only, or a lower third on black or green for a video switcher."]],
      ["Cues and OBS", ["A part of the service plan can have cues: switch the OBS scene, start or stop the stream or recording, or put a message on the stage display.",
        "The Cues switch is Rehearse (shows what would happen), Armed (runs them) or Off.",
        "OBS connects to OBS Studio on the booth computer through its WebSocket server."]],
      ["Remotes", ["Remote shows a code: scan it with a phone to move the slides, jump to a section, black the screen or message the stage.",
        "A Stream Deck can drive the booth through Companion with a control key from Devices, Control keys."]],
      ["Musicians and the screen wall", ["Each service plan with songs has a Set list for phones and tablets on a music stand: words, chords or rhythm, following the room.",
        "Screen wall shows what every paired screen is showing right now."]],
    ], open: [["services", "Booth and presenting"], ["wall", "Screen wall"], ["devices", "Screens and devices"]] },
  { id: "plans", group: "Sunday", title: "Service plans side by side", who: "People who plan services", icon: "list",
    summary: "Several weeks of plans in columns, with each service's order and team.",
    sections: [
      ["Using the grid", ["Each column is a service: date, time, campus and length, its order of service, and the team by position.",
        "Click a segment to edit it; the drawer leaves the grid in view.",
        "Drag a segment up or down to reorder it, or onto another week to copy it there. A song sung the week before is marked.",
        "Right-click a segment for more. From a plan, M opens the grid there."]],
    ], open: [["services-grid", "Plans side by side"]] },
  { id: "offering", group: "Office", title: "Counting the offering", who: "Counters, depositors and the treasurer", icon: "give",
    summary: "Sunday's cash and checks, counted by one person, verified by a second, then deposited.",
    sections: [
      ["Counting", ["Offering count, start a batch. Tally the cash by denomination, and enter each envelope and check.",
        "It's built for the keyboard: Tab across a line, Enter saves it and starts the next.",
        "Mark it counted when you're done."]],
      ["Verifying", ["A second counter, never the one who counted, re-counts and verifies it, or sends it back.",
        "On a shared church computer, the second counter signs in with their own PIN to verify."]],
      ["Depositing", ["A depositor records the bank deposit and closes the batch.",
        "Counters and depositors only see the gifts in the batches they're working on, never giving reports or anyone's other gifts."]],
      ["The treasurer's desk", ["On a computer, Treasurer & accounting opens as a desk: the funds and their balances, one ledger of gifts and expenses with the balance after each line, and the line you pick on the right.",
        "Add a gift or an expense from the line above the ledger: Tab moves across, Enter adds it and keeps the date, fund and method for the next. N starts a new line, / searches, ↑ and ↓ move through the ledger.",
        "Pick a line to correct, approve or remove it. Gifts the payment processor recorded open read-only; correct those with the processor.",
        "Waiting, at the top, gathers expenses to approve and offering counts to verify or deposit."]],
    ], open: [["offering", "Offering count"], ["treasurer", "Treasurer's desk"]] },
  { id: "workstations", group: "Office", title: "Shared church computers", who: "Everyone who uses the office or desk computers", icon: "lock",
    summary: "On a church computer, pick your name and type your PIN; the app opens as you.",
    sections: [
      ["Your PIN", ["Set it under Me, Church computers: 6 digits. Easy ones (one digit six times, or counting) aren't allowed.",
        "Only people with a PIN appear on the computer's lock screen."]],
      ["Signing in and out", ["Pick your name, type your PIN, and the app opens with what your role allows.",
        "Lock, at the bottom left, signs you out and leaves the computer ready for the next person.",
        "Five wrong tries lock your name for 15 minutes. An admin can unlock it."]],
      ["Automatic lock", ["The computer locks after a while unused, set by the church (and maybe shorter for your role).",
        "A minute before, it asks \"Still there?\". You may be able to choose a shorter time for yourself under Me, Church computers."]],
    ], open: [["me", "Me"]] },
  { id: "security", group: "Safety", title: "The security desk", who: "The security team", icon: "shield",
    summary: "Security Command on a computer, and a floating toolbar that stays over the camera software.",
    sections: [
      ["The desk", ["Left: the protocol status, doors and people accounted for, all clear or change level, and links to doors, roll call, reunification, medical, drills and protocols.",
        "Middle: the security channel. Right: open incidents."]],
      ["The floating toolbar", ["Floating toolbar opens a small window that stays on top of every program, so it can sit over the cameras.",
        "From it: see the level, declare a level or give the all clear, read and send on the channel, report an incident, and jump back to Security Command.",
        "It has the same permissions as Security Command."]],
    ], open: [["security", "Security command"]] },
];
const guideOf = (id) => GUIDES.find((g) => g.id === id);
/** A small "How it works" link to a guide, for the pages it describes. */
const guideLink = (id, label = "How it works") => guideOf(id) ? html`<a class="guide-link" href="#guide-${id}">${icon("info")}${label}</a>` : "";
/** Which of a guide's pages this person can open. */
const guideOpens = (g) => (g.open || []).filter(([to]) => !(typeof featureOffFor === "function" && featureOffFor(`#${to}`)));

Screens.guides = () => {
  const groups = [...new Set(GUIDES.map((g) => g.group))];
  return {
    title: "How-to guides", back: "help",
    body: html`<p class="muted" style="margin-top:14px">Short guides to the app's newer parts. Search finds them too: press Ctrl K and type "guide".</p>
      ${groups.map((name) => html`<section class="sec"><h2 class="sec-head">${name}</h2><div class="rows">${GUIDES.filter((g) => g.group === name).map((g) => html`<a class="row" href="#guide-${g.id}">
        <span class="lead-ic">${icon(g.icon)}</span><span class="body"><span class="t">${g.title}</span><span class="s">${g.summary}</span></span>${icon("chev")}</a>`)}</div></section>`)}`,
  };
};
Screens.guide = (tail) => {
  const g = guideOf(tail); if (!g) return { redirect: "guides" };
  const opens = guideOpens(g);
  return {
    title: g.title, back: "guides",
    body: html`<article class="guide"><p class="guide-who">${icon("people")}For: ${g.who}</p><p class="guide-summary">${g.summary}</p>
      ${g.sections.map(([h, items]) => html`<section class="sec"><h2 class="sec-head">${h}</h2><ul class="guide-steps">${items.map((x) => html`<li>${x}</li>`)}</ul></section>`)}
      ${opens.length ? html`<div class="btns guide-open">${opens.map(([to, label]) => html`<a class="btn ghost" href="#${to}">${label}</a>`)}</div>` : ""}
      <p class="faint" style="margin-top:18px">Other guides: ${GUIDES.filter((x) => x.id !== g.id).map((x, i) => html`${i ? " · " : ""}<a href="#guide-${x.id}">${x.title}</a>`)}</p></article>`,
  };
};
// Search: "guide …" finds them.
commandSource(() => GUIDES.map((g) => ({ group: "Guides", label: `Guide: ${g.title}`, icon: "info", keywords: `guide help how to ${g.title} ${g.summary} ${g.sections.map(([h]) => h).join(" ")}`, run: () => go(`guide-${g.id}`) })));
