/* © Guy’s and St Thomas’ NHS Foundation Trust 2026. All rights reserved. */

/* Attendee upload formatter. Replaces the Friday Office Script
   (attendeelistformatv1): turns the course attendee export (Sheet 1 columns
   A to O) into rows for the SharePoint training list (Sheet 2 columns), with
   the same rules as the script:
     FullName  = B & " " & C (each trimmed)
     TypeName, EventTypeID, Medium, LengthHours = event types list
                 (event_types.json, built from the ImpCommEventType export by
                 _attendee_upload/build_event_types.py), looked up on the
                 course name in L (ignoring capitals and extra spaces)
     Name      = L without a leading "CITI:", "CITI Bitesize series:" or
                 "CITI Academy:" (the script strips the first two),
                 plus " dd/mm/yyyy" from F unless L contains "elearning"
     F (date completed) goes to ElearningCompletionDate when the mapped
                 Medium is elearning, otherwise to EventDate
     Scheduled = 1, Completed = 1, Email = E; the rest are blank.
   A dropdown switches to QI Clinic bookings (Microsoft Forms, the Selection
   sheet), with the rules of the ClinicFormConversion Office Script:
     FullName  = E (Name), Email = D (Email)
     EventDate = H (Slot Details, "5 Dec 2026 10:00", "+" read as a space),
                 written dd/mm/yyyy hh:mm AM/PM
     Name      = "QI Clinic " & that date
     TypeName = Grouper = "QI Clinic", EventTypeID = 19, Medium = Online,
     LengthHours = 0.5, Scheduled = 1, Completed = 1; the rest are blank
     (the facilitators are added by hand).
   A third choice, Bespoke or ad hoc events, takes any list of Full Name (or
   First Name and Last Name), Email and the event date and time, found by
   heading or, without one, by what the columns hold (an @ for the email, a
   date for the date). The event type is chosen from a dropdown of the same
   event types list:
     TypeName, EventTypeID, Medium, LengthHours = the chosen event type
     Name      = the event type (without a leading "CITI:" etc.) plus
                 " dd/mm/yyyy" from the event date, unless it's an eLearning
     the event date goes to ElearningCompletionDate when the Medium is
                 elearning, otherwise to EventDate; rows without a date take
                 the date and time given on the right, if any
     Scheduled = 1, Completed = 1; the rest are blank.
   The attendee list never leaves the browser and nothing is stored. */
(function () {
  const $ = id => document.getElementById(id);
  const els = {
    data: $("data"), detected: $("detected"), result: $("result"),
    fileIn: $("fileIn"), mode: $("mode"),
    evType: $("evType"), evDate: $("evDate"), adhocOpts: $("adhocOpts")
  };
  const TYPES_URL = "/attendee_upload/event_types.json";

  // Sheet 1 columns, in order (A to O)
  const IN_COLS = ["Employee number", "First Name", "Last Name", "Username", "Email", "Date completed", "Role",
    "Division", "Directorate", "Department", "Staff Group", "Course Name", "Cost centre", "Site", "Epic Username"];
  // QI Clinic bookings: the Microsoft Forms export, as on the Selection sheet (A to J)
  const CLINIC_COLS = ["ID", "Start time", "Completion time", "Email", "Name", "Last modified time", "Slot ID", "Slot Details",
    "Full name", "Email address (Please only enter one email address and double check this is correct)"];
  const CLINIC = { typeName: "QI Clinic", eventTypeId: 19, grouper: "QI Clinic", medium: "Online", lengthHours: 0.5 };
  // Sheet 2 columns, in order (A to N)
  const OUT_COLS = ["FullName", "TypeName", "EventTypeID", "Name", "Grouper", "EngagementNotes", "Medium", "LengthHours",
    "EventDate", "ElearningCompletionDate", "Facilitator1", "Scheduled", "Completed", "Email"];

  const norm = s => String(s == null ? "" : s).replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const key = s => norm(s).toLowerCase();
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const pad = n => String(n).padStart(2, "0");
  const say = msg => { if (window.FocusActions) FocusActions.say(msg); };
  const track = (name, props) => { try { if (window.trackToolEvent) window.trackToolEvent(name, props || {}); } catch (e) { /* analytics is optional */ } };

  /* ---------- formats (COH bookings by default, or QI Clinic bookings) ---------- */
  const MODES = {
    coh: {
      cols: IN_COLS, sheet: /^sheet\s*1$/i, file: "attendee-upload",
      title: "Attendee export (Sheet 1)",
      colsHint: "Columns A to O: Employee number, First Name, Last Name, Username, Email, Date completed, Role, Division, Directorate, Department, Staff Group, Course Name, Cost centre, Site, Epic Username.",
      placeholder: "Employee number\tFirst Name\tLast Name\tUsername\tEmail\tDate completed\t…",
      uploadHint: "Upload takes an .xlsx, .xlsm or .csv. In a workbook it uses the sheet called Sheet1, or else the first sheet with the Sheet 1 headings.",
      modeHint: "The weekly attendee export, matched to the event types list.",
      emptyMsg: "Paste or upload the attendee export on the left.",
      label: "COH bookings"
    },
    clinic: {
      cols: CLINIC_COLS, sheet: /^selection$/i, file: "qi-clinic-upload",
      title: "QI Clinic bookings (Microsoft Forms)",
      colsHint: "The Selection sheet columns, A to J: ID, Start time, Completion time, Email, Name, Last modified time, Slot ID, Slot Details, Full name, Email address. Only Email (D), Name (E) and Slot Details (H) are used. The full Forms export, with the extra question columns, works too.",
      placeholder: "ID\tStart time\tCompletion time\tEmail\tName\tLast modified time\tSlot ID\tSlot Details\t…",
      uploadHint: "Upload takes the Forms export (.xlsx or .csv) or the clinic workbook (.xlsm). In a workbook it uses the sheet called Selection, or else the first sheet with the Forms headings.",
      modeHint: "Bookings from the QI Clinic form. Add the facilitators yourself after pasting into the list.",
      emptyMsg: "Paste or upload the QI Clinic bookings on the left.",
      label: "QI Clinic bookings"
    },
    adhoc: {
      cols: null, sheet: null, file: "adhoc-event-upload",
      title: "Attendee list (bespoke or ad hoc event)",
      colsHint: "Full Name (or First Name and Last Name), Email and the event date and time, in any order, with or without a heading row. Other columns are ignored when there are headings.",
      placeholder: "Full Name\tEmail\tEvent date\nAlex Morgan\talex.morgan@example.nhs.uk\t04/12/2026 10:00",
      uploadHint: "Upload takes an .xlsx, .xlsm or .csv. In a workbook it uses the first sheet with name and email headings, or else the first sheet.",
      modeHint: "Any list of attendees for one event. Choose the event type below.",
      emptyMsg: "Paste or upload the attendee list on the left, then choose the event type.",
      label: "Bespoke or ad hoc events"
    }
  };
  let mode = "coh";
  const M = () => MODES[mode];

  /* ---------- event types (from event_types.json) ---------- */
  let types = [];
  let typesError = false;
  function typeLookup() {
    const m = new Map();
    types.forEach(t => { if (norm(t.course) && !m.has(key(t.course))) m.set(key(t.course), t); });
    return m;
  }
  // The event types for the ad hoc dropdown: one per EventTypeID, A to Z.
  function typeChoices() {
    const seen = new Map();
    types.forEach(t => { if (norm(t.typeName) && !seen.has(String(t.eventTypeId))) seen.set(String(t.eventTypeId), t); });
    return [...seen.values()].sort((a, b) => norm(a.typeName).localeCompare(norm(b.typeName), "en", { sensitivity: "base" }));
  }
  function fillTypes() {
    const keep = els.evType.value;
    els.evType.innerHTML = '<option value="">' + (typesError ? "The event types couldn’t be loaded" : "Choose an event type…") + "</option>" +
      typeChoices().map(t => '<option value="' + esc(t.eventTypeId) + '">' + esc(norm(t.typeName)) + " (" + esc(norm(t.medium)) + ", " + esc(t.lengthHours) + " h)</option>").join("");
    els.evType.value = keep;
    if (els.evType.value !== keep) els.evType.value = "";
  }
  const chosenType = () => typeChoices().find(t => String(t.eventTypeId) === els.evType.value) || null;
  // Names as the COH rules give them: no leading "CITI:", "CITI Bitesize series:" or "CITI Academy:"
  const shortName = s => norm(s).replace(/^CITI(?:\s+(?:Bitesize\s+series|Academy))?:\s*/i, "");

  /* ---------- reading the attendee export ---------- */
  // Tab-separated (as Excel pastes) or comma-separated. A field that starts
  // with a quote runs to its closing quote, so cells with line breaks in them
  // (as Excel and Forms exports have, e.g. the "Full name" heading) stay whole.
  function splitText(text) {
    const t = String(text).replace(/\r\n?/g, "\n");
    const sep = t.includes("\t") ? "\t" : ",";
    const rows = []; let row = [], i = 0;
    const plain = cur => { while (i < t.length && t[i] !== sep && t[i] !== "\n") cur += t[i++]; return cur; };
    for (;;) {
      let cur = "";
      if (t[i] === '"') {
        let j = i + 1, val = "", closed = false;
        while (j < t.length) {
          if (t[j] === '"') { if (t[j + 1] === '"') { val += '"'; j += 2; continue; } closed = true; j++; break; }
          val += t[j++];
        }
        if (closed) { i = j; cur = plain(val); } else cur = plain("");
      } else cur = plain("");
      row.push(cur);
      if (i >= t.length) { rows.push(row); break; }
      if (t[i] === "\n") { rows.push(row); row = []; }
      i++;
    }
    return rows;
  }
  // Where each Sheet 1 column is: by heading when there's a heading row,
  // otherwise by position (A to O).
  function columnMap(rows, cols) {
    const first = (rows[0] || []).map(key);
    const want = (cols || M().cols).map(key);
    const found = want.map(w => first.indexOf(w));
    const hits = found.filter(i => i >= 0).length;
    if (hits >= 3) {
      return { header: true, idx: found.map((f, i) => f >= 0 ? f : null) };
    }
    return { header: false, idx: want.map((w, i) => i) };
  }

  // Ad hoc lists: find Full Name (or First Name and Last Name), Email and the
  // event date by heading; without a heading row, by what the columns hold.
  function headRole(h) {
    const k = key(h).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    if (!k) return null;
    if (/\be ?mail\b/.test(k)) return "email";
    if (/\b(first|fore|given)\s?name\b|\bforename\b/.test(k)) return "first";
    if (/\b(last|family|sur)\s?name\b|\bsurname\b/.test(k)) return "last";
    if (/\b(date|time|when|start)\b|datetime/.test(k)) return "date";
    if (/\bname\b|^(attendee|delegate|participant|learner)s?$/.test(k)) return "full";
    return null;
  }
  function adhocMap(rows) {
    const first = rows[0] || [];
    const idx = {};
    if (!first.some(v => /@/.test(v))) first.forEach((h, i) => { const r = headRole(h); if (r && idx[r] == null) idx[r] = i; });
    if (Object.keys(idx).length >= 2 && (idx.full != null || idx.first != null || idx.last != null || idx.email != null)) {
      return { header: true, idx };
    }
    // No heading row: the column with the most @ is Email, the one with the
    // most dates is the date, and the other text columns are Full Name, or
    // First Name then Last Name.
    const body = rows.filter(r => r.some(v => norm(v) !== "")).slice(0, 50);
    const width = Math.max(0, ...body.map(r => r.length));
    const at = [], dates = [], text = [];
    for (let c = 0; c < width; c++) {
      const vals = body.map(r => norm(r[c])).filter(Boolean);
      at[c] = vals.filter(v => /@/.test(v)).length;
      dates[c] = vals.filter(v => slotDate(v)).length;
      text[c] = vals.length;
    }
    const best = (arr, skip) => { let b = -1; arr.forEach((n, c) => { if (n > 0 && !skip.includes(c) && (b < 0 || n > arr[b])) b = c; }); return b; };
    const out = {};
    const e = best(at, []); if (e >= 0) out.email = e;
    const d = best(dates, [e]); if (d >= 0) out.date = d;
    const rest = [];
    for (let c = 0; c < width; c++) if (c !== e && c !== d && text[c] && dates[c] < text[c]) rest.push(c);
    if (rest.length >= 2) { out.first = rest[0]; out.last = rest[1]; } else if (rest.length) out.full = rest[0];
    return { header: false, idx: out };
  }
  const mapFor = rows => (mode === "adhoc" ? adhocMap(rows) : columnMap(rows));

  // Dates as Excel pastes them (dd/mm/yyyy or dd-Mon-yy, with or without a
  // time), as the workbook reader gives them (yyyy-mm-dd hh:mm) or as an
  // Excel serial. A time of day is kept, as Excel keeps it in the cell.
  // Two-digit years: under 30 is 20xx, otherwise 19xx, as in the script.
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function parseDate(v) {
    const s = norm(v);
    if (!s) return null;
    const year = t => { let y = +t; if (t.length <= 2) y += y < 30 ? 2000 : 1900; return y; };
    const time = t => {
      const m = String(t || "").match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i);
      if (!m) return t && t.trim() ? null : [0, 0, 0];
      let h = +m[1]; const ap = (m[4] || "").toLowerCase();
      if (ap.startsWith("p") && h < 12) h += 12;
      if (ap.startsWith("a") && h === 12) h = 0;
      return h < 24 && +m[2] < 60 && +(m[3] || 0) < 60 ? [h, +m[2], +(m[3] || 0)] : null;
    };
    let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2}|[A-Za-z]{3,9})[\/.\- ](\d{4}|\d{2})(?:[ T,]+(.*))?$/) ||
            s.match(/^(\d{1,2}) ([A-Za-z]{3,9}),? (\d{4}|\d{2})(?:[ T,]+(.*))?$/);
    if (m) {
      const mo = /\d/.test(m[2]) ? +m[2] : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
      return valid(year(m[3]), mo, +m[1], time(m[4]));
    }
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](.*))?$/);
    if (m) return valid(+m[1], +m[2], +m[3], time(m[4]));
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const ms = Math.round(+s * 864e5 / 1000) * 1000, d = new Date(Date.UTC(1899, 11, 30) + ms);
      return valid(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]);
    }
    return null;
  }
  function valid(y, mo, d, t) {
    if (!t || mo < 1) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? { y, mo, d, h: t[0], mi: t[1], s: t[2] } : null;
  }
  const dayText = dt => pad(dt.d) + "/" + pad(dt.mo) + "/" + dt.y;
  const dateText = dt => dayText(dt) + " " + pad(dt.h) + ":" + pad(dt.mi) + ":" + pad(dt.s);
  const dateSerial = dt => (Date.UTC(dt.y, dt.mo - 1, dt.d, dt.h, dt.mi, dt.s) - Date.UTC(1899, 11, 30)) / 864e5;
  const DATE_COLS = ["EventDate", "ElearningCompletionDate"];
  // QI Clinic: "dd/mm/yyyy hh:mm AM", as the SharePoint list takes it
  const date12Text = dt => dayText(dt) + " " + pad(dt.h % 12 || 12) + ":" + pad(dt.mi) + " " + (dt.h < 12 ? "AM" : "PM");
  // Slot Details is normally "5 Dec 2026 10:00" (Forms can join it with "+");
  // failing that, take the first "5 Dec 2026 10:00" found in the text.
  function slotDate(v) {
    const s = norm(String(v == null ? "" : v).replace(/\+/g, " "));
    const dt = parseDate(s);
    if (dt || !s) return dt;
    const m = s.match(/(\d{1,2} [A-Za-z]{3,9},? \d{4})(?:,? (?:at )?(\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?))?/i);
    return m ? parseDate(m[1] + (m[2] ? " " + m[2] : "")) : null;
  }

  /* ---------- building the output ---------- */
  let current = null;

  function build() {
    const text = els.data.value;
    if (!text.trim()) return null;
    const rows = splitText(text);
    const map = mapFor(rows);
    const built = mode === "clinic" ? buildClinic(rows, map) : mode === "adhoc" ? buildAdhoc(rows, map) : buildCoh(rows, map);
    built.looksOther = suggestMode(rows, map, built);
    return built;
  }
  // Another format whose headings match better, if there is one.
  function suggestMode(rows, map, built) {
    for (const k of Object.keys(MODES)) {
      if (k !== mode && MODES[k].cols && !map.header && columnMap(rows, MODES[k].cols).header) return k;
    }
    if (mode !== "adhoc" && adhocMap(rows).header && (!map.header || built.missingCols.length)) return "adhoc";
    return null;
  }

  function buildAdhoc(rows, map) {
    const t = chosenType();
    const fallback = els.evDate.value ? parseDate(els.evDate.value) : null;
    const g = (r, role) => (map.idx[role] == null ? "" : norm(r[map.idx[role]]));
    const elearning = !!t && key(t.medium) === "elearning";
    const dateCol = elearning ? "ElearningCompletionDate" : "EventDate";
    const typeName = t ? norm(t.typeName) : "";
    const named = shortName(typeName);
    let badDates = 0, noEmail = 0, noName = 0;
    const body = (map.header ? rows.slice(1) : rows).filter(r => r.some(v => norm(v) !== ""));
    const out = body.map(r => {
      const fullName = g(r, "full") || norm(g(r, "first") + " " + g(r, "last"));
      const email = g(r, "email"), rawDate = g(r, "date");
      const dt = rawDate ? slotDate(rawDate) : fallback;
      if (!dt) badDates++;
      if (!email) noEmail++;
      if (!fullName) noName++;
      const v = {
        FullName: fullName,
        TypeName: typeName,
        EventTypeID: t ? t.eventTypeId : "",
        Name: t ? (dt && !/elearning/i.test(typeName) ? named + " " + dayText(dt) : named) : "",
        Medium: t ? t.medium : "",
        LengthHours: t ? t.lengthHours : "",
        EventDate: "",
        ElearningCompletionDate: "",
        Scheduled: 1,
        Completed: 1,
        Email: email
      };
      if (dt) v[dateCol] = dateText(dt);
      return { v, dt, dateCol, dateStyle: "date", matched: !!t, ok: !!(t && dt && fullName && email), rawDate };
    });
    const missingCols = [];
    if (map.idx.full == null && map.idx.first == null && map.idx.last == null) missingCols.push("Full Name (or First Name and Last Name)");
    if (map.idx.email == null) missingCols.push("Email");
    if (map.idx.date == null && !fallback) missingCols.push("Event date");
    return { rows: out, header: map.header, unmatched: [], badDates, noEmail, noName, noType: !t, missingCols, fallback };
  }

  function buildClinic(rows, map) {
    const get = (r, name) => { const i = map.idx[CLINIC_COLS.indexOf(name)]; return i == null ? "" : r[i]; };
    let badDates = 0, noEmail = 0, noName = 0;
    const out = [];
    (map.header ? rows.slice(1) : rows).forEach(r => {
      const name = norm(get(r, "Name")), email = norm(get(r, "Email")), rawDate = norm(get(r, "Slot Details"));
      if (!name && !email && !rawDate) return;  // as the script: skip rows with none of the three
      const dt = slotDate(rawDate);
      if (!dt) badDates++;
      if (!email) noEmail++;
      if (!name) noName++;
      const when = dt ? date12Text(dt) : "";
      out.push({
        v: {
          FullName: name, TypeName: CLINIC.typeName, EventTypeID: CLINIC.eventTypeId,
          Name: CLINIC.typeName + (when ? " " + when : ""), Grouper: CLINIC.grouper,
          Medium: CLINIC.medium, LengthHours: CLINIC.lengthHours, EventDate: when,
          Scheduled: 1, Completed: 1, Email: email
        },
        dt, dateCol: "EventDate", dateStyle: "date12", matched: true, ok: !!(dt && name && email), rawDate
      });
    });
    return { rows: out, header: map.header, unmatched: [], badDates, noEmail, noName,
      missingCols: map.header ? ["Email", "Name", "Slot Details"].filter(c => map.idx[CLINIC_COLS.indexOf(c)] == null) : [] };
  }

  function buildCoh(rows, map) {
    const body = (map.header ? rows.slice(1) : rows).filter(r => r.some(v => norm(v) !== ""));
    const get = (r, name) => { const i = map.idx[IN_COLS.indexOf(name)]; return i == null ? "" : r[i]; };
    const lookup = typeLookup();
    const unmatched = new Map();
    let badDates = 0, noEmail = 0, noName = 0;
    const out = body.map(r => {
      const course = norm(get(r, "Course Name"));
      const dt = parseDate(get(r, "Date completed"));
      const t = lookup.get(key(course));
      const fullName = norm(norm(get(r, "First Name")) + " " + norm(get(r, "Last Name")));
      const email = norm(get(r, "Email"));
      const shortCourse = course.replace(/^CITI(?:\s+(?:Bitesize\s+series|Academy))?:\s*/i, "");
      const isElearningCourse = /elearning/i.test(course);
      const dateCol = t && norm(t.medium).toLowerCase() === "elearning" ? "ElearningCompletionDate" : "EventDate";
      if (!t && course) unmatched.set(key(course), { course, n: (unmatched.get(key(course)) || { n: 0 }).n + 1 });
      if (!dt) badDates++;
      if (!email) noEmail++;
      if (!fullName) noName++;
      const v = {
        FullName: fullName,
        TypeName: t ? t.typeName : "",
        EventTypeID: t ? t.eventTypeId : "",
        Name: dt && !isElearningCourse ? shortCourse + " " + dayText(dt) : shortCourse,
        Medium: t ? t.medium : "",
        LengthHours: t ? t.lengthHours : "",
        EventDate: "",
        ElearningCompletionDate: "",
        Scheduled: 1,
        Completed: 1,
        Email: email
      };
      if (dt) v[dateCol] = dateText(dt);
      return { v, dt, dateCol, dateStyle: "date", matched: !!t, ok: !!(t && dt), course, rawDate: norm(get(r, "Date completed")) };
    });
    return { rows: out, header: map.header, unmatched: [...unmatched.values()], badDates, noEmail, noName,
      missingCols: map.header ? IN_COLS.filter((c, i) => map.idx[i] == null && ["First Name", "Last Name", "Email", "Date completed", "Course Name"].includes(c)) : [] };
  }

  function update() {
    current = build();
    if (!current) {
      els.detected.textContent = "";
      els.result.innerHTML = '<div class="empty"><p>' + esc(M().emptyMsg) + '</p><button type="button" class="primary" id="exampleBtn2">Try the example</button></div>';
      $("exampleBtn2").addEventListener("click", loadExample);
      return;
    }
    const c = current, n = c.rows.length;
    const clinic = mode === "clinic";
    els.detected.textContent = n + (clinic ? " booking" : " attendee row") + (n === 1 ? "" : "s") + (c.header ? ", heading row found." :
      clinic ? ", no heading row, so columns are read in Selection sheet order (A to J)." :
      mode === "adhoc" ? ", no heading row, so the columns are worked out from what they hold." : ", no heading row, so columns are read in Sheet 1 order (A to O).");
    let switchNote = "";
    if (c.looksOther) {
      const o = MODES[c.looksOther];
      switchNote = '<div class="switch-note"><b>This looks like ' + esc(o.label) + ".</b> The headings match that format, not " + esc(M().label) + '.<br><button type="button" id="switchBtn" data-mode="' + c.looksOther + '">Format as ' + esc(o.label) + "</button></div>";
    }
    if (clinic) { renderClinic(c, switchNote); return; }
    if (mode === "adhoc") { renderAdhoc(c, switchNote); return; }
    const issues = [];
    if (c.missingCols.length) issues.push("These columns weren't found in the heading row: " + c.missingCols.join(", ") + ".");
    if (c.badDates) issues.push(c.badDates + " row" + (c.badDates === 1 ? " has" : "s have") + " no date completed that could be read (expected dd/mm/yyyy). The date is missing from Name and EventDate or ElearningCompletionDate for " + (c.badDates === 1 ? "it" : "them") + ".");
    if (c.noEmail) issues.push(c.noEmail + " row" + (c.noEmail === 1 ? " has" : "s have") + " no email.");
    if (c.noName) issues.push(c.noName + " row" + (c.noName === 1 ? " has" : "s have") + " no first or last name.");
    const matched = c.rows.filter(r => r.matched).length;
    const ready = c.unmatched.length === 0 && !c.badDates;
    let h = switchNote + '<p class="summary">' + (ready ? n + " row" + (n === 1 ? "" : "s") + " ready to upload." : matched + " of " + n + " rows matched to an event type.") + "</p>";
    if (c.unmatched.length) {
      h += '<div class="unmatched"><b>Course' + (c.unmatched.length === 1 ? "" : "s") + " not in the event types list</b>" +
        '<ul>' + c.unmatched.map(u => "<li>" + esc(u.course) + " (" + u.n + " row" + (u.n === 1 ? "" : "s") + ")</li>").join("") + "</ul>" +
        '<p class="hint" style="margin:.5rem 0 0">' + (typesError ? "The event types list couldn’t be loaded. Reload the page to try again."
          : "These rows have no TypeName, EventTypeID, Medium or LengthHours. Add the event type to the database, then update the tool with the new ImpCommEventType export.") + "</p></div>";
    }
    if (issues.length) h += '<ul class="issues">' + issues.map(i => "<li>" + esc(i) + "</li>").join("") + "</ul>";
    const shown = ["FullName", "TypeName", "EventTypeID", "Name", "Medium", "LengthHours", "EventDate", "ElearningCompletionDate", "Scheduled", "Completed", "Email"];
    h += '<p class="hint">Grouper, EngagementNotes and Facilitator1 are blank, so they’re not shown here. The download and copies include all 14 Sheet 2 columns.</p>';
    h += '<div class="tablewrap"><table><thead><tr><th scope="col">#</th>' + shown.map(s => '<th scope="col">' + s + "</th>").join("") + "</tr></thead><tbody>" +
      c.rows.map((r, i) => '<tr' + (r.matched && r.dt ? "" : ' class="warn"') + '><td class="num">' + (i + 1) + "</td>" + shown.map(s => {
        const val = r.v[s];
        const miss = (s === "TypeName" && !r.matched) || (s === r.dateCol && !r.dt);
        const shownVal = miss ? (s === r.dateCol ? (r.rawDate ? "Can't read “" + r.rawDate + "”" : "Missing") : "Not matched") : val;
        return "<td" + (miss ? ' class="miss"' : (["EventTypeID", "LengthHours", "Scheduled", "Completed"].includes(s) ? ' class="num"' : "")) + ">" + esc(shownVal) + "</td>";
      }).join("") + "</tr>").join("") + "</tbody></table></div>";
    show(h);
  }

  function renderClinic(c, switchNote) {
    const n = c.rows.length, good = c.rows.filter(r => r.ok).length;
    const issues = [];
    if (c.missingCols.length) issues.push("These columns weren't found in the heading row: " + c.missingCols.join(", ") + ".");
    if (c.badDates) issues.push(c.badDates + " booking" + (c.badDates === 1 ? " has" : "s have") + " no slot date that could be read (expected like 5 Dec 2026 10:00). The date is missing from Name and EventDate for " + (c.badDates === 1 ? "it" : "them") + ".");
    if (c.noEmail) issues.push(c.noEmail + " booking" + (c.noEmail === 1 ? " has" : "s have") + " no email.");
    if (c.noName) issues.push(c.noName + " booking" + (c.noName === 1 ? " has" : "s have") + " no name.");
    let h = switchNote + '<p class="summary">' + (!n ? "No bookings found." : good === n ? n + " booking" + (n === 1 ? "" : "s") + " ready to upload." : good + " of " + n + " bookings ready to upload.") + "</p>";
    if (issues.length) h += '<ul class="issues">' + issues.map(i => "<li>" + esc(i) + "</li>").join("") + "</ul>";
    const shown = ["FullName", "TypeName", "EventTypeID", "Name", "Grouper", "Medium", "LengthHours", "EventDate", "Scheduled", "Completed", "Email"];
    h += '<p class="hint">EngagementNotes, ElearningCompletionDate and Facilitator1 are blank, so they’re not shown here. Add the facilitators in Facilitator1 once the rows are in the list. The download and copies include all 14 Sheet 2 columns.</p>';
    show(h + rowTable(c, shown));
  }

  function renderAdhoc(c, switchNote) {
    const n = c.rows.length, good = c.rows.filter(r => r.ok).length;
    const issues = [];
    if (c.missingCols.length) issues.push((c.header ? "These columns weren't found in the heading row: " : "These columns couldn't be found: ") + c.missingCols.join(", ") + ".");
    if (c.badDates) issues.push(c.badDates + " row" + (c.badDates === 1 ? " has" : "s have") + " no event date that could be read (expected like 04/12/2026 10:00 or 4 Dec 2026 10:00). Give a date and time on the right to use for rows without one.");
    if (c.noEmail) issues.push(c.noEmail + " row" + (c.noEmail === 1 ? " has" : "s have") + " no email.");
    if (c.noName) issues.push(c.noName + " row" + (c.noName === 1 ? " has" : "s have") + " no name.");
    let h = switchNote;
    if (c.noType) {
      h += '<div class="unmatched"><b>Choose the event type</b><p class="hint" style="margin:.35rem 0 0">' +
        (typesError ? "The event types list couldn’t be loaded. Reload the page to try again." : "Pick it from the Event type list above. It fills TypeName, EventTypeID, Medium and LengthHours, and starts the Name.") + "</p></div>";
    }
    h += '<p class="summary">' + (!n ? "No attendees found." : good === n ? n + " row" + (n === 1 ? "" : "s") + " ready to upload." : good + " of " + n + " rows ready to upload.") + "</p>";
    if (issues.length) h += '<ul class="issues">' + issues.map(i => "<li>" + esc(i) + "</li>").join("") + "</ul>";
    const dateCol = c.rows.length ? c.rows[0].dateCol : "EventDate";
    const shown = ["FullName", "TypeName", "EventTypeID", "Name", "Medium", "LengthHours", dateCol, "Scheduled", "Completed", "Email"];
    h += '<p class="hint">Grouper, EngagementNotes, ' + (dateCol === "EventDate" ? "ElearningCompletionDate" : "EventDate") + " and Facilitator1 are blank, so they’re not shown here. The download and copies include all 14 Sheet 2 columns.</p>";
    show(h + rowTable(c, shown));
  }

  // The preview table for the clinic and ad hoc formats: rows missing
  // something are highlighted, with the missing cells marked.
  function rowTable(c, shown) {
    return '<div class="tablewrap"><table><thead><tr><th scope="col">#</th>' + shown.map(s => '<th scope="col">' + s + "</th>").join("") + "</tr></thead><tbody>" +
      c.rows.map((r, i) => '<tr' + (r.ok ? "" : ' class="warn"') + '><td class="num">' + (i + 1) + "</td>" + shown.map(s => {
        const val = r.v[s];
        const miss = (s === r.dateCol && !r.dt) || ((s === "FullName" || s === "Email") && !val) || (s === "TypeName" && !r.matched);
        const shownVal = miss ? (s === r.dateCol && r.rawDate ? "Can't read “" + r.rawDate + "”" : s === "TypeName" ? "Not chosen" : "Missing") : val;
        return "<td" + (miss ? ' class="miss"' : (["EventTypeID", "LengthHours", "Scheduled", "Completed"].includes(s) ? ' class="num"' : "")) + ">" + esc(shownVal) + "</td>";
      }).join("") + "</tr>").join("") + "</tbody></table></div>";
  }

  function show(h) {
    els.result.innerHTML = h;
    const sw = $("switchBtn");
    if (sw) sw.addEventListener("click", () => setMode(sw.dataset.mode, true));
  }

  /* ---------- switching format ---------- */
  function setMode(m, focusData) {
    if (!MODES[m]) return;
    mode = m;
    const d = M();
    if (els.mode.value !== m) els.mode.value = m;
    $("data-h").textContent = d.title;
    $("colsHint").textContent = d.colsHint;
    $("uploadHint").textContent = d.uploadHint;
    $("modeHint").textContent = d.modeHint;
    els.data.placeholder = d.placeholder;
    Object.keys(MODES).forEach(k => { $("notes-" + k).hidden = k !== m; });
    els.adhocOpts.hidden = m !== "adhoc";
    update();
    if (focusData) say("Formatting as " + d.label + ".");
    track("attendee_mode", { mode: m });
  }
  els.mode.addEventListener("change", () => setMode(els.mode.value, true));
  els.evType.addEventListener("change", () => { update(); track("attendee_adhoc_type", { eventTypeId: els.evType.value }); });
  els.evDate.addEventListener("input", update);

  let timer = 0;
  els.data.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(update, 150); });
  $("clearBtn").addEventListener("click", () => { els.data.value = ""; update(); els.data.focus(); });

  /* ---------- uploading a file ---------- */
  $("uploadBtn").addEventListener("click", () => els.fileIn.click());
  els.fileIn.addEventListener("change", () => {
    const f = els.fileIn.files && els.fileIn.files[0]; els.fileIn.value = "";
    if (!f) return;
    if (els.data.value.trim() && !confirm("Replace the data you've pasted with " + f.name + "?")) return;
    if (/\.(xlsx|xlsm)$/i.test(f.name)) {
      const big = FocusActions.tooBig(f, "sheet"); if (big) return say(big);
      f.arrayBuffer().then(FocusActions.readXlsx).then(book => {
        const has = sh => sh.rows.length && mapFor(sh.rows).header;
        const named = s => !!M().sheet && M().sheet.test(s.name.trim());
        const sheet = book.sheets.find(s => named(s) && has(s)) || book.sheets.find(has) ||
          book.sheets.find(named) || book.sheets[0];
        if (!sheet || !sheet.rows.length) return say("There's no data in " + f.name + ".");
        els.data.value = sheet.rows.map(r => r.map(v => String(v).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");
        update();
        track("attendee_file_uploaded", { kind: "xlsx", rows: current ? current.rows.length : 0 });
        say("Read " + (current ? current.rows.length : 0) + " rows from " + sheet.name + " in " + f.name + ".");
      }).catch(() => say("That file couldn't be read as an Excel workbook."));
    } else {
      const big = FocusActions.tooBig(f, "sheet"); if (big) return say(big);
      f.text().then(t => {
        els.data.value = splitText(t.replace(/^﻿/, "")).map(r => r.map(v => v.replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n").replace(/\n+$/, "");
        update();
        track("attendee_file_uploaded", { kind: "csv", rows: current ? current.rows.length : 0 });
        say("Read " + (current ? current.rows.length : 0) + " rows from " + f.name + ".");
      }).catch(() => say("Couldn't read that file."));
    }
  });

  /* ---------- exports ---------- */
  const outValue = (r, col) => (col in r.v ? r.v[col] : "");
  function checkReady() {
    if (!current || !current.rows.length) { say(mode === "clinic" ? "Paste or upload the QI Clinic bookings first." : mode === "adhoc" ? "Paste or upload the attendee list first." : "Paste or upload the attendee export first."); return false; }
    if (mode === "adhoc" && current.noType) { say("Choose the event type first."); els.evType.focus(); return false; }
    if (mode === "clinic" && current.rows.some(r => !r.ok)) {
      return confirm("Some bookings are missing a name, email or slot date. Export them anyway, with those columns blank?");
    }
    if (mode === "adhoc") {
      return current.rows.every(r => r.ok) || confirm("Some rows are missing a name, email or event date. Export them anyway, with those columns blank?");
    }
    if (current.unmatched.length || current.badDates) {
      return confirm("Some rows aren't matched to an event type or have no date. Export them anyway, with those columns blank?");
    }
    return true;
  }
  function tsv(withHead) {
    const lines = current.rows.map(r => OUT_COLS.map(c => String(outValue(r, c)).replace(/[\t\r\n]+/g, " ")).join("\t"));
    return (withHead ? [OUT_COLS.join("\t")].concat(lines) : lines).join("\r\n");
  }
  function copy(withHead) {
    if (!checkReady()) return;
    const text = tsv(withHead);
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
      () => say("Copied " + current.rows.length + " rows" + (withHead ? " with headings" : "") + ". Paste them into the list or workbook."),
      () => say("Couldn't copy here. Use Download for SharePoint instead."));
    track("attendee_copied", { rows: current.rows.length, head: withHead });
  }
  function fileBase() {
    const d = new Date();
    return M().file + "-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function downloadXlsx() {
    if (!checkReady()) return;
    const head = OUT_COLS.map(c => ({ v: c, s: "head" }));
    const rows = current.rows.map(r => OUT_COLS.map(c => {
      if (DATE_COLS.includes(c)) return r.dt && c === r.dateCol ? { v: dateSerial(r.dt), s: r.dateStyle } : null;
      const v = outValue(r, c);
      return v === "" ? null : v;
    }));
    const widths = [24, 34, 12, 60, 10, 18, 11, 12, 20, 22, 14, 11, 11, 32];
    const blob = FocusActions.xlsx([{ name: "Sheet2", cols: widths, rows: [head].concat(rows), freeze: 1 }]);
    FocusActions.saveFile(fileBase() + ".xlsx", blob).then(
      ok => say(ok ? "Downloaded " + fileBase() + ".xlsx with " + current.rows.length + " rows." : "Download cancelled."),
      () => say("The file couldn’t be saved here."));
    track("attendee_exported", { rows: current.rows.length, type: "xlsx" });
  }
  function downloadCsv() {
    if (!checkReady()) return;
    const q = v => { const s = String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = "﻿" + [OUT_COLS.map(q).join(",")].concat(current.rows.map(r => OUT_COLS.map(c => q(outValue(r, c))).join(","))).join("\r\n");
    FocusActions.saveFile(fileBase() + ".csv", csv, "text/csv").then(
      ok => say(ok ? "Downloaded " + fileBase() + ".csv." : "Download cancelled."), () => say("The file couldn’t be saved here."));
    track("attendee_exported", { rows: current.rows.length, type: "csv" });
  }

  /* ---------- example (made-up people) ---------- */
  function loadExample() {
    if (els.data.value.trim() && !confirm("Replace what you've entered with the example?")) return;
    if (mode === "adhoc" && !els.evType.value) {
      const t = typeChoices().find(x => key(x.medium) !== "elearning");
      if (t) els.evType.value = String(t.eventTypeId);
    }
    const ex = mode === "adhoc" ? [
      ["Full Name", "Email", "Event date"],
      ["Alex Morgan", "alex.morgan@example.nhs.uk", "04/12/2026 10:00"],
      ["Sam Patel", "sam.patel@example.nhs.uk", "04/12/2026 10:00"],
      ["Jo Okafor", "jo.okafor@example.nhs.uk", "4 Dec 2026 10:00"],
      ["Chris Lee", "chris.lee@example.nhs.uk", "04/12/2026 10:00"]
    ] : mode === "clinic" ? [
      CLINIC_COLS,
      ["1", "01/12/2026 09:14", "01/12/2026 09:16", "alex.morgan@example.nhs.uk", "Alex Morgan", "", "3", "4 Dec 2026 10:00", "Alex Morgan", "alex.morgan@example.nhs.uk"],
      ["2", "01/12/2026 11:02", "01/12/2026 11:05", "sam.patel@example.nhs.uk", "Sam Patel", "", "4", "4 Dec 2026 10:30", "Sam Patel", "sam.patel@example.nhs.uk"],
      ["3", "02/12/2026 15:40", "02/12/2026 15:43", "jo.okafor@example.nhs.uk", "Jo Okafor", "", "6", "4+Dec+2026+13:30", "Jo Okafor", "jo.okafor@example.nhs.uk"],
      ["4", "03/12/2026 08:21", "03/12/2026 08:25", "chris.lee@example.nhs.uk", "Chris Lee", "", "7", "4 Dec 2026 14:00", "Chris Lee", "chris.lee@example.nhs.uk"]
    ] : [
      IN_COLS,
      ["100001", "Alex", "Morgan", "amorgan", "alex.morgan@example.nhs.uk", "14/11/2026", "Staff Nurse", "Medicine", "Acute", "Ward A", "Nursing", "CITI: Intro to Improvement eLearning", "C100", "Site 1", "AMORGAN"],
      ["100002", "Sam", "Patel", "spatel", "sam.patel@example.nhs.uk", "13/11/2026 14:30", "Physiotherapist", "Surgery", "Therapies", "Physio", "AHP", "CITI Bitesize series: Introduction to Data for Improvement", "C200", "Site 2", "SPATEL"],
      ["100003", "Jo", "Okafor", "jokafor", "jo.okafor@example.nhs.uk", "13/11/2026", "Admin Officer", "Corporate", "Finance", "Payroll", "Admin", "CITI Bitesize series: Introduction to Data for Improvement", "C300", "Site 1", ""],
      ["100004", "Chris", "Lee", "clee", "chris.lee@example.nhs.uk", "12/11/2026", "Registrar", "Medicine", "Cardiology", "Cardiology", "Medical", "CITI Bitesize series: Introduction to SPC charts for Improvement", "C400", "Site 1", "CLEE"],
      ["100005", "Rowan", "Hughes", "rhughes", "rowan.hughes@example.nhs.uk", "11/11/2026", "Pharmacist", "Clinical Support", "Pharmacy", "Pharmacy", "AHP", "CITI: Introduction to Excel for Improvement eLearning", "C500", "Site 2", "RHUGHES"]
    ];
    els.data.value = ex.map(r => r.join("\t")).join("\n");
    update();
  }
  $("exampleBtn2").addEventListener("click", loadExample);

  /* ---------- toolbar ---------- */
  FocusActions.mount({
    tool: "attendee_upload", toolName: "attendee upload formatter",
    example: loadExample, hasData: () => !!els.data.value.trim(),
    fileName: () => fileBase(),
    fields: 'section.panel[aria-labelledby="data-h"]',
    afterOpen: () => update(),
    explain: { off: true },  // never send attendee rows to Copilot
    reset: () => { els.data.value = ""; els.evType.value = ""; els.evDate.value = ""; setMode("coh"); },
    ready: () => !!(current && current.rows.length),
    exports: [
      { type: "xlsx", label: "Download for SharePoint (.xlsx)", hint: "Sheet 2 columns, ready to copy into the list", run: downloadXlsx },
      { type: "copyrows", label: "Copy rows", hint: "Without headings, to paste under existing rows", run: () => copy(false) },
      { type: "copytable", label: "Copy rows with headings", hint: "Paste into a new workbook", run: () => copy(true) },
      { type: "csv", label: "Data table (.csv)", hint: "All 14 Sheet 2 columns", run: downloadCsv }
    ]
  });

  /* ---------- start ---------- */
  // COH bookings is the default each visit (browsers can otherwise restore the last choice).
  els.mode.value = "coh";
  els.evType.value = ""; els.evDate.value = "";
  // Event types used to be editable on the page and kept in localStorage.
  try { localStorage.removeItem("focus.attendee_upload.eventTypes"); localStorage.removeItem("focus.attendee_upload.seenDefaults"); } catch (e) { /* nothing kept */ }
  fetch(TYPES_URL, { credentials: "same-origin", cache: "no-cache" })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(doc => { types = Array.isArray(doc.eventTypes) ? doc.eventTypes : []; })
    .catch(() => { typesError = true; say("The event types list couldn’t be loaded. Reload the page to try again."); })
    .then(() => { fillTypes(); update(); });
  update();
})();
