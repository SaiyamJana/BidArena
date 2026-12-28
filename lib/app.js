import express from "express"; import http from "http"; import path from "path";
import bcrypt from "bcryptjs"; import jwt from "jsonwebtoken"; import { Server } from "socket.io";
import { teamMoney, nextBid, blocked } from "./rules.js";
const need = (c, m) => { if (!c) throw new Error(m); };
const str = (v, what, max = 60) => { const s = String(v ?? "").trim(); need(s && s.length <= max, `${what} is required (up to ${max} characters)`); return s; };
const int = (v, what, min = 1, max = 1e9) => { const n = Number(v); need(Number.isInteger(n) && n >= min && n <= max, `${what} must be a whole number from ${min} to ${max}`); return n; };
const lines = v => String(v ?? "").split("\n").map(s => s.trim()).filter(Boolean);
const password = v => { const s = String(v ?? ""); need(s.length >= 4 && s.length <= 72, "Passwords need 4 to 72 characters"); return s; };

function build(input, old, organizer) {
  const c = input ?? {};
  const cfg = { name: str(c.name, "Auction name"), currency: str(c.currency, "Currency", 20), purse: int(c.purse, "Purse"), base: int(c.base, "Base price"),
    teamSize: int(c.teamSize, "Team size", 2, 100), maxBid: int(c.maxBid, "Maximum bid"), step: int(c.step, "Bid step"), seconds: int(c.seconds, "Timer", 5, 600), duplicates: !!c.duplicates };
  need(cfg.maxBid >= cfg.base, "Maximum bid cannot be below the base price");
  need(Array.isArray(c.teams) && c.teams.length >= 2 && c.teams.length <= 50, "Add 2 to 50 teams");
  const players = [], users = new Set([organizer.toLowerCase()]), names = new Set(), seen = new Set();
  const add = p => { const k = p.name.toLowerCase(); need(cfg.duplicates || !seen.has(k), `Duplicate player: ${p.name}`); seen.add(k); players.push({ id: players.length, ...p }); };
  const teams = c.teams.map((t, id) => {
    const name = str(t.name, `Team ${id + 1} name`), user = str(t.user, `${name} username`, 30).toLowerCase();
    need(!users.has(user), `Username ${user} is already used`); users.add(user);
    need(!names.has(name.toLowerCase()), `Duplicate team: ${name}`); names.add(name.toLowerCase());
    const prev = old?.teams.find(x => x.user === user), pw = String(t.password ?? "");
    need(pw || prev, `${name}: set a captain password`);
    const team = { id, name, captain: str(t.captain, `${name} captain`), user, purse: t.purse === "" || t.purse == null ? cfg.purse : int(t.purse, `${name} purse`),
      retained: String(t.retained ?? ""), hash: pw ? bcrypt.hashSync(password(pw), 10) : prev.hash, v: pw ? Date.now() : prev.v, seen: prev?.seen };
    for (const line of lines(t.retained)) {
      add({ name: str(line.split(",")[0], "Player name"), team: id, price: 0, status: "retained" });
    }
    const m = teamMoney(cfg, team, players);
    need(m.size <= cfg.teamSize, `${name} has more preselected players than the squad allows`);
    need(m.left >= m.slots * cfg.base, `${name} cannot afford its remaining ${m.slots} players at base price`);
    return team;
  });
  const pool = lines(c.players); need(pool.length && pool.length <= 2000, "Add 1 to 2000 auction players");
  for (const n of pool) add({ name: str(n, "Player name"), team: null, price: 0, status: "pending" });
  return { id: old?.id ?? String(Date.now()), cfg, teams, players, order: players.filter(p => p.status === "pending").map(p => p.id),
    status: "ready", i: 0, bid: cfg.base, bidder: null, end: 0, left: cfg.seconds * 1000, v: (old?.v ?? 0) + 1, log: [], note: "" };
}

// db: { organizer, auctions[] } held in memory; `persist` writes it. One process = bids are handled one at a time.
export function createApp({ db, persist, secret, origin, root }) {
  const app = express(), server = http.createServer(app);
  app.get("/health", (_, res) => res.send("ok"));
  app.use(express.static(path.join(root, "public")));
  const io = new Server(server, { cors: { origin: origin ? origin.split(",") : "*" }, maxHttpBufferSize: 2e5 });
  let queue = Promise.resolve(), timer;
  const save = () => queue = queue.then(() => persist(db)).catch(e => console.error("SAVE FAILED", e));
  const cur = () => db.auctions.at(-1);
  const player = a => a.players[a.order[a.i]];
  for (const a of db.auctions) if (a.status === "live") { a.status = "paused"; a.left = Math.max(1000, a.end - Date.now()); }

  const who = token => { // checked against current data on every use
    try {
      const d = jwt.verify(String(token), secret);
      if (d.role === "organizer") return d.v === db.organizer.v ? { role: "organizer", user: db.organizer.user } : null;
      const a = cur(), t = a?.id === d.a && a.teams.find(t => t.user === d.user && t.v === d.v);
      return t ? { role: "captain", user: t.user, team: t.id } : null;
    } catch { return null; }
  };
  const view = me => {
    const a = cur(); if (!a) return { auction: null, me };
    const own = me?.role === "organizer", open = a.status !== "ready";
    if (!open && !me) return { auction: null, me };
    const here = new Set(own ? [...io.sockets.sockets.values()].map(s => who(s.handshake.auth.token)).filter(u => u?.role === "captain").map(u => u.team) : []);
    return { me, auction: { id: a.id, cfg: a.cfg, status: a.status, i: a.i, total: a.order.length, bid: a.bid, bidder: a.bidder, v: a.v, note: a.note,
      next: nextBid(a), left: a.status === "live" ? Math.max(0, a.end - Date.now()) : a.left, current: player(a), players: a.players, log: a.log.slice(0, 15),
      teams: a.teams.map(({ hash, v, user, retained, seen, ...t }) => ({ ...t, ...(own && { user, retained, online: here.has(t.id), loggedIn: seen === v }), ...teamMoney(a.cfg, t, a.players), why: blocked(a, t) })) } };
  };
  const send = s => s.emit("state", view(who(s.handshake.auth.token)));
  function close(a, sold) {
    const p = player(a); if (p.status !== "pending") return;
    Object.assign(p, sold ? { status: "sold", team: a.bidder, price: a.bid } : { status: "unsold" }); a.v++;
  }
  function fresh(a) { Object.assign(a, { bid: a.cfg.base, bidder: null, left: a.cfg.seconds * 1000, end: Date.now() + a.cfg.seconds * 1000, log: [], v: a.v + 1 }); }
  function arm() {
    clearTimeout(timer); const a = cur();
    if (a?.status === "live" && player(a).status === "pending") timer = setTimeout(() => { close(a, a.bidder != null); push(); }, Math.max(0, a.end - Date.now()));
  }
  function push() { arm(); for (const s of io.sockets.sockets.values()) send(s); save(); }

  const organizer = {
    saveConfig({ config }) { const a = cur(); need(!a || ["ready", "done"].includes(a.status), "An auction is running"); const next = build(config, a?.status === "ready" ? a : null, db.organizer.user);
      a?.status === "ready" ? db.auctions[db.auctions.length - 1] = next : db.auctions.push(next); },
    control({ cmd }) {
      const a = cur(); need(a, "No auction");
      if (cmd === "delete") return void db.auctions.pop();
      if (cmd === "start") { need(a.status === "ready", "Already started"); a.status = "live"; return fresh(a); }
      need(a.status === "live" || a.status === "paused", "The auction is not running");
      const pending = player(a).status === "pending";
      if (cmd === "pause" && a.status === "live") { a.left = Math.max(0, a.end - Date.now()); a.status = "paused"; }
      else if (cmd === "resume" && a.status === "paused") { a.status = "live"; a.end = Date.now() + a.left; }
      else if (cmd === "restart" && pending) { a.left = a.cfg.seconds * 1000; a.end = Date.now() + a.left; }
      else if (cmd === "sold" && pending) { need(a.bidder != null, "No team has bid yet"); close(a, true); }
      else if (cmd === "unsold" && pending) close(a, false);
      else if (cmd === "next") { need(!pending, "Mark this player sold or unsold first"); need(a.i < a.order.length - 1, "That was the last player. Press Complete auction."); a.i++; a.status = "live"; return fresh(a); }
      else if (cmd === "complete") { for (const p of a.players) if (p.status === "pending") p.status = "unsold"; a.status = "done"; }
      else need(false, "Not possible right now");
      a.v++;
    },
    captain({ team, user, pass }) {
      const a = cur(), t = a?.teams.find(t => t.id === Number(team)); need(t, "No such team");
      const name = str(user, "Username", 30).toLowerCase();
      need(name !== db.organizer.user.toLowerCase() && !a.teams.some(x => x !== t && x.user === name), "Username is already used");
      if (pass) t.hash = bcrypt.hashSync(password(pass), 10);
      t.user = name; t.v = Date.now();
    },
    account({ user, pass, currentPass }) {
      const o = db.organizer; need(bcrypt.compareSync(String(currentPass ?? ""), o.hash), "Current password is wrong");
      const name = str(user, "Username", 30); need(!cur()?.teams.some(t => t.user === name.toLowerCase()), "A captain uses that username");
      if (pass) o.hash = bcrypt.hashSync(password(pass), 10);
      o.user = name; o.v++;
    },
    reset({ confirm }) { need(confirm === "RESET", "Type RESET to confirm"); db.auctions = []; },
  };

  const tries = new Map();
  io.on("connection", s => {
    const count = () => io.emit("watching", io.of("/").sockets.size);
    const presence = () => { for (const x of io.sockets.sockets.values()) if (who(x.handshake.auth.token)?.role === "organizer") send(x); };
    count(); send(s); presence(); s.on("disconnect", () => { count(); presence(); });
    const on = (ev, fn) => s.on(ev, (msg, ack) => { if (typeof ack !== "function") return; try { ack(fn(msg ?? {}) ?? {}); } catch (e) { send(s); ack({ error: e.message }); } });
    on("login", ({ user, pass }) => {
      const name = String(user ?? "").trim().toLowerCase(), key = s.handshake.address + name, now = Date.now();
      const r = tries.get(key)?.at > now - 60000 ? tries.get(key) : { n: 0, at: now }; tries.set(key, r);
      need(++r.n <= 10, "Too many attempts. Wait a minute.");
      const o = db.organizer, a = cur(), t = a?.teams.find(t => t.user === name), x = name === o.user.toLowerCase() ? o : t;
      need(x && bcrypt.compareSync(String(pass ?? ""), x.hash), "Wrong username or password");
      r.n = 0;
      if (t && x === t) { t.seen = t.v; push(); }
      return { token: jwt.sign(x === o ? { role: "organizer", v: o.v } : { role: "captain", a: a.id, user: t.user, v: t.v }, secret, { expiresIn: "7d" }) };
    });
    on("act", ({ type, ...d }) => {
      const me = who(s.handshake.auth.token); need(me, "Log in again");
      if (type === "logout") { if (me.role === "captain") cur().teams[me.team].seen = 0; }
      else if (type === "bid") {
        const a = cur(); need(me.role === "captain", "Only captains can bid");
        need(a.status === "live" && player(a).status === "pending" && Date.now() < a.end, "Bidding is closed");
        need(d.v === a.v, "The price just changed. Check it and bid again.");
        const why = blocked(a, a.teams[me.team]); need(!why, why);
        const amount = nextBid(a);
        Object.assign(a, { bid: amount, bidder: me.team, end: Date.now() + a.cfg.seconds * 1000, v: a.v + 1 }); a.log.unshift({ team: me.team, amount });
      } else {
        need(me.role === "organizer", "Not allowed");
        if (type === "announce") {
          const text = str(d.text, "Announcement", 300);
          if (cur()) cur().note = text;
          io.emit("announce", { id: `${Date.now()}-${Math.random()}`, text });
        } else { need(Object.hasOwn(organizer, type), "Unknown action"); organizer[type](d); }
      }
      push();
    });
  });
  arm(); save();
  return { server, io };
}
