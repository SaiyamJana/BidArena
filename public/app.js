const URL_ = window.BACKEND_URL || location.origin;
const io_ = io(URL_, { auth: cb => cb({ token: localStorage.token || "" }) });
const $ = id => document.getElementById(id);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let S, D = {}, C, tab = "Auction", end = 0, watching = 0, audio = false, loginOpen = false, popKey, soldCount = null, ticked;

/* sound: your mp3s from /audio if present, otherwise synthesized */
const ctx = new (window.AudioContext || window.webkitAudioContext)(), buf = {}, bed = ctx.createGain();
bed.gain.value = 0; bed.connect(ctx.destination);
function tone(freq, at, len, vol, out = ctx.destination) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len);
}
const SYNTH = { button: () => tone(660, 0, .08, .15), sold: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .12, .5, .25)), unsold: () => [300, 200].forEach((f, i) => tone(f, i * .2, .4, .25)), tick: () => tone(1000, 0, .06, .1) };
function play(name) {
  if (!audio || ctx.state !== "running") return;
  if (!buf[name]) return SYNTH[name]?.();
  const s = ctx.createBufferSource(); s.buffer = buf[name]; s.connect(ctx.destination); s.start();
}
for (const [name, file] of Object.entries({ auction: "auction", button: "button", sold: "sold" }))
  fetch(`audio/${file}.mp3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).then(d => ctx.decodeAudioData(d))
    .then(b => { buf[name] = b; if (name === "auction") startBed(); }).catch(() => console.warn(`audio/${file}.mp3 did not load`));
let bedOn;
function startBed() {
  bedOn?.stop();
  if (buf.auction) { bedOn = ctx.createBufferSource(); bedOn.buffer = buf.auction; bedOn.loop = true; bedOn.connect(bed); bedOn.start(); }
  else { bedOn = ctx.createOscillator(); bedOn.frequency.value = 110; const g = ctx.createGain(); g.gain.value = .3; bedOn.connect(g).connect(bed); bedOn.start(); }
}
const mood = () => bed.gain.setTargetAtTime(!audio ? 0 : speaking ? .02 : S?.auction?.status === "live" ? .05 : .03, ctx.currentTime, .2);
document.addEventListener("click", e => { if (audio) ctx.resume(); if (e.target.closest("button")) play("button"); }, true);
function enableAudio() {
  audio = true; ctx.resume().then(() => { if (!bedOn) startBed(); mood(); });
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
  draw();
}
const heard = new Set();
var speaking = 0; // music dips while this is above zero
function speak(text) {
  if (!audio || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text), v = speechSynthesis.getVoices().find(v => v.voiceURI === localStorage.voice);
  if (v) { u.voice = v; u.lang = v.lang; }
  speaking++; mood();
  u.onend = u.onerror = () => { speaking = Math.max(0, speaking - 1); mood(); };
  speechSynthesis.speak(u);
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => draw();

/* server */
function emit(ev, data, ok) {
  io_.timeout(8000).emit(ev, data, (err, r) => err || r.error ? toast(err ? "No connection. Try again." : r.error) : ok?.(r));
}
const act = (type, d = {}, ok) => emit("act", { type, ...d }, ok);
io_.on("state", s => {
  S = s; const a = s.auction; end = Date.now() + (a?.left ?? 0);
  if (localStorage.token && !s.me) delete localStorage.token;
  if (!s.me && tab === "Settings") tab = "Auction";
  const n = a ? a.players.filter(p => p.status === "sold").length : 0, u = a ? a.players.filter(p => p.status === "unsold").length : 0, key = a && `${a.id}:${n}:${u}`;
  if (soldCount && a && soldCount.id === a.id) { if (n > soldCount.n) play("sold"); else if (u > soldCount.u) play("unsold"); }
  soldCount = a && { id: a.id, n, u }; mood(); draw();
});
io_.on("disconnect", () => { soldCount = null; toast("Disconnected. Reconnecting…"); });
io_.on("watching", n => { watching = n; if ($("watch")) $("watch").textContent = n; });
io_.on("announce", ({ id, text }) => { if (heard.has(id)) return; heard.add(id); if (S?.auction) S.auction.note = text; else D.shout = text; draw(); speak(text); });
const relog = () => { io_.disconnect().connect(); };
function login() { emit("login", { user: D.u, pass: D.p }, r => { localStorage.token = r.token; delete D.p; loginOpen = false; relog(); }); }
function out() {
  const done = () => { delete localStorage.token; D = {}; C = null; tab = "Auction"; relog(); };
  S?.me?.role === "captain" ? act("logout", {}, done) : done();
}

/* form helpers: every input is bound to a draft, so redraws keep what you typed */
const get = k => k.startsWith("C.") ? k.slice(2).split(".").reduce((o, p) => o?.[p], C) : D[k];
document.addEventListener("input", e => {
  const k = e.target.dataset.k; if (!k) return; const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
  if (k.startsWith("C.")) { const p = k.slice(2).split("."), last = p.pop(); p.reduce((o, x) => o[x], C)[last] = v; } else D[k] = v;
  if ($("count")) $("count").textContent = countPool();
});
const field = (k, label, type = "text") => `<label>${label}<input id="${k}" data-k="${k}" type="${type}" value="${h(get(k))}"></label>`;
const area = (k, label) => `<label>${label}<textarea id="${k}" data-k="${k}">${h(get(k))}</textarea></label>`;
const btn = (label, code, cls = "", off) => `<button class="${cls}" onclick="${code}" ${off ? "disabled" : ""}>${label}</button>`;

/* setup */
const blankTeam = () => ({ name: "", captain: "", user: "", password: "", purse: "", retained: "" });
const blank = () => ({ name: "New auction", currency: "Units", purse: 100, base: 5, teamSize: 9, maxBid: 50, step: 5, seconds: 30, duplicates: false, players: "", teams: [blankTeam(), blankTeam()] });
function configure(edit) {
  const a = S.auction; C = blank();
  if (edit && a) C = { ...a.cfg, teams: a.teams.map(t => ({ name: t.name, captain: t.captain, user: t.user, password: "", purse: t.purse === a.cfg.purse ? "" : t.purse, retained: t.retained })), players: a.players.filter(p => p.status === "pending").map(p => p.name).join("\n") };
  draw();
}
const countPool = () => C.players.split("\n").filter(s => s.trim()).length;
function addPlayer() { const n = (D.one || "").trim(); if (!n) return; C.players = [C.players.trim(), n].filter(Boolean).join("\n"); D.one = ""; draw(); }
function setup() {
  return `<div class="card">${field("C.name", "Auction name")}${field("C.purse", "Purse per team", "number")}${field("C.currency", "Currency label")}${field("C.base", "Base price", "number")}${field("C.maxBid", "Maximum bid per player", "number")}${field("C.step", "Bid step", "number")}${field("C.teamSize", "Squad size, including captain", "number")}${field("C.seconds", "Seconds per bid", "number")}</div>
  ${C.teams.map((t, i) => `<div class="card"><h3>Team ${i + 1}</h3>${field(`C.teams.${i}.name`, "Team name")}${field(`C.teams.${i}.captain`, "Captain name")}${field(`C.teams.${i}.user`, "Captain username")}${field(`C.teams.${i}.password`, S.auction?.status === "ready" ? "Password (blank keeps the saved one)" : "Captain password", "password")}${field(`C.teams.${i}.purse`, "Own purse (blank uses the shared one)", "number")}${area(`C.teams.${i}.retained`, "Preselected players, one name per line (no purse deducted)")}${C.teams.length > 2 ? btn("Remove team", `C.teams.splice(${i},1);draw()`, "ghost") : ""}</div>`).join("")}
  ${btn("Add team", "C.teams.push(blankTeam());draw()", "ghost")}
  <div class="card"><h3>Auction players: <span id="count">${countPool()}</span></h3><div class="row"><input id="one" data-k="one" placeholder="Player name">${btn("Add player", "addPlayer()")}</div>${area("C.players", "Auction order, one per line. Paste, edit or delete lines.")}<label class="check"><input type="checkbox" data-k="C.duplicates" ${C.duplicates ? "checked" : ""}>Allow duplicate names</label></div>
  ${btn("Save auction", "act('saveConfig',{config:C},()=>{C=null;draw()})")} ${btn("Discard changes", "C=null;draw()", "ghost")}`;
}

/* auction */
const teamName = i => S.auction.teams[i].name;
const colour = i => `style="--c:hsl(${(i * 137 + 350) % 360} 85% 64%)"`;
const money = n => `${n} ${h(S.auction.cfg.currency)}`;
function squads() {
  const a = S.auction;
  return `<div class="teams">${a.teams.map(t => `<section class="card team" ${colour(t.id)}><h3>${h(t.name)}</h3><small>${h(t.captain)} (captain)</small>${S.me?.role === "organizer" ? `<div>${t.online ? "🟢 Online" : t.loggedIn ? "🟡 Logged in, offline" : "⚪ Not logged in"}</div>` : ""}<div class="purse"><b>${t.left}</b> ${h(a.cfg.currency)} left</div><div class="meter"><i style="width:${Math.min(100, t.spent / t.purse * 100)}%"></i></div><small>Spent ${t.spent}, squad ${t.size}/${a.cfg.teamSize}, ${t.slots} open</small><ul>${a.players.filter(p => p.team === t.id).map(p => `<li><span>${h(p.name)}</span><b>${p.status === "retained" ? "Preselected" : p.price}</b></li>`).join("")}</ul></section>`).join("")}</div>`;
}
const listed = s => S.auction.players.filter(p => p.status === s);
function summary() {
  const sold = listed("sold"), un = listed("unsold");
  return `<section class="stage done"><h2 class="player">${h(S.auction.cfg.name)}</h2><p>Auction complete. ${sold.length} sold, ${un.length} unsold.</p></section>${squads()}
  <div class="card"><h3>Sold players</h3>${sold.map(p => `<div class="line"><span>${h(p.name)}</span><b>${h(teamName(p.team))}, ${money(p.price)}</b></div>`).join("")}<h3>Unsold players</h3><p>${un.map(p => h(p.name)).join(", ") || "None"}</p></div>`;
}
const CTL = { pause: "Pause", resume: "Resume", restart: "Restart timer", sold: "Mark sold", unsold: "Mark unsold", next: "Next player", complete: "Complete auction", delete: "Delete auction" };
function ctl(cmd) { const go = () => act("control", { cmd }); cmd === "delete" || cmd === "complete" ? ask(cmd === "delete" ? "Delete this auction and all its data?" : "Complete the auction? Remaining players become unsold.", go) : go(); }
function live() {
  const a = S.auction, p = a.current, open = p.status === "pending", lead = open ? a.bidder : p.team, me = S.me;
  const key = a.v + p.status, pop = key !== popKey ? "pop" : ""; popKey = key;
  const mine = me?.role === "captain" ? a.teams[me.team] : null;
  return `<section class="stage" ${lead != null ? colour(lead) : ""}><div class="meta"><span>${h(a.cfg.name)}</span><span class="live ${a.status}">${a.status === "live" ? "Live" : "Paused"}</span></div><small>Player ${a.i + 1} of ${a.total}</small><h2 class="player">${h(p.name)}</h2>
  <div class="score">${open ? '<div id="ring"><span id="clock"></span></div>' : ""}<div aria-live="polite">${open ? `<div class="amount ${pop}">${a.bid}</div>` : `<div class="stamp ${p.status} ${pop}">${p.status === "sold" ? "Sold " + p.price : "Unsold"}</div>`}<small>${h(a.cfg.currency)}</small><br><b>${lead != null ? h(teamName(lead)) + (open ? " leads" : "") : open ? "Base price" : ""}</b></div></div></section>
  ${open && a.teams.every(t => t.why && t.id !== a.bidder) && a.bidder == null ? '<p class="why">No team can bid on this player.</p>' : ""}
  ${mine && open && a.status === "live" ? `<div class="dock">${btn(`Bid ${money(a.next)}`, `act('bid',{v:${a.v}})`, "bid", mine.why)}<div class="why">${h(mine.why)}</div></div>` : ""}
  ${me?.role === "organizer" ? `<div class="controls">${Object.keys(CTL).filter(c => c !== (a.status === "live" ? "resume" : "pause")).map(c => btn(CTL[c], `ctl('${c}')`, `c-${c === "delete" ? "cancel" : c}`)).join("")}</div>` : ""}
  ${squads()}<div class="card"><h3>Recent bids</h3>${a.log.map(l => `<div class="line" ${colour(l.team)}><span>${h(teamName(l.team))}</span><b>${money(l.amount)}</b></div>`).join("") || "<p>No bids yet.</p>"}</div>`;
}
function auction() {
  const a = S.auction, own = S.me?.role === "organizer";
  if (own && C) return setup();
  if (!a) return `<div class="card empty">${own ? btn("Create new auction", "configure()") : "Waiting for the organizer to start an auction."}</div>`;
  if (a.status === "ready") return `<div class="card"><h3>${h(a.cfg.name)}</h3><p>${a.teams.length} teams, ${a.total} players to auction. Not started.</p>${own ? btn("Start auction", "ctl('start')") + " " + btn("Edit setup", "configure(true)", "ghost") + " " + btn("Delete auction", "ctl('delete')", "ghost") : ""}</div>${squads()}`;
  if (a.status === "done") return (own ? btn("Create new auction", "configure()") + " " + btn("Delete auction", "ctl('delete')", "ghost") : "") + summary();
  return live();
}
function announcer() {
  return `<div class="card"><h3>Announcement</h3><div class="row"><input id="say" data-k="say" maxlength="300" placeholder="Team 1 bids for Player 3 for 25 Units." value="${h(D.say)}">${btn("Announce", "act('announce',{text:D.say},()=>{D.say='';draw()})")}</div></div>`;
}
function settings() {
  D.ou ??= S.me.user; const teams = S.auction?.teams ?? [];
  return `<div class="card"><h3>Organizer account</h3>${field("ou", "Username")}${field("op", "New password (blank keeps it)", "password")}${field("oc", "Current password", "password")}${btn("Save account", "act('account',{user:D.ou,pass:D.op,currentPass:D.oc},()=>{toast('Saved. Log in again.');out()})")}</div>
  ${teams.map(t => { D["cu" + t.id] ??= t.user; return `<div class="card"><h3>${h(t.name)} captain</h3>${field("cu" + t.id, "Username")}${field("cp" + t.id, "New password", "password")}${btn("Save captain", `act('captain',{team:${t.id},user:D.cu${t.id},pass:D.cp${t.id}},()=>{delete D.cp${t.id};toast('Saved')})`)}</div>`; }).join("")}
  <div class="card">${btn("Reset application", "reset()", "c-cancel")}<p>Deletes every auction, team, captain, player and bid. Your organizer account stays.</p></div>`;
}
const reset = () => ask("Type RESET to delete all auction data.", () => act("reset", { confirm: "RESET" }, () => { D = {}; C = null; draw(); }), "RESET");
function draw() {
  if (!S) return;
  const f = document.activeElement, id = f?.id, pos = f?.selectionStart, me = S.me, own = me?.role === "organizer";
  const voices = window.speechSynthesis?.getVoices() ?? [], note = S.auction?.note ?? D.shout;
  $("app").innerHTML = `<header><h1>Auction House</h1>${btn(me ? "Log out " + h(me.user) : loginOpen ? "Close" : "Log in", me ? "out()" : "loginOpen=!loginOpen;draw()", "ghost")}</header>
  ${own ? `<nav>${["Auction", "Settings"].map(t => btn(t, `tab='${t}';draw()`, t === tab ? "on" : "")).join("")}</nav>` : ""}
  ${loginOpen && !me ? `<div class="card login">${field("u", "Username")}${field("p", "Password", "password")}${btn("Log in", "login()")}</div>` : ""}
  <p class="watch">Watching: <b id="watch">${watching}</b></p>
  ${!audio ? btn("Enable audio", "enableAudio()", "bid") : voices.length ? `<select aria-label="Announcement voice" onchange="localStorage.voice=this.value"><option value="">Default voice</option>${voices.map(v => `<option value="${h(v.voiceURI)}" ${v.voiceURI === localStorage.voice ? "selected" : ""}>${h(v.name)} (${h(v.lang)})</option>`).join("")}</select>` : ""}
  ${note ? `<div class="card note">📣 ${h(note)}</div>` : ""}
  <main>${tab === "Settings" && own ? settings() : (own ? announcer() : "") + auction()}</main>`;
  if (id && $(id)) { $(id).focus(); try { $(id).setSelectionRange(pos, pos); } catch {} }
  tick();
}
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove("show"), 3500); }
function ask(msg, yes, word) {
  const d = $("dlg"); $("dlg-msg").textContent = msg; $("dlg-word").hidden = !word; $("dlg-word").value = "";
  d.onclose = () => d.returnValue === "yes" && (!word || $("dlg-word").value === word) && yes();
  d.returnValue = ""; d.showModal();
}
function tick() {
  const a = S?.auction, c = $("clock"); if (!a || !c) return;
  const ms = a.status === "live" ? Math.max(0, end - Date.now()) : a.left, s = Math.ceil(ms / 1000);
  c.textContent = s; $("ring").style.setProperty("--p", ms / (a.cfg.seconds * 10) + "%"); $("ring").classList.toggle("low", s <= 5);
  if (a.status === "live" && s <= 5 && s > 0 && ticked !== s) { ticked = s; play("tick"); }
}
setInterval(tick, 200);