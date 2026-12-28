export function teamMoney(cfg, team, players) {
  const squad = players.filter(p => p.team === team.id);
  const spent = squad.filter(p => p.status !== "retained").reduce((a, p) => a + p.price, 0) // preselected players are free;
  const slots = Math.max(0, cfg.teamSize - 1 - squad.length); // captain holds one slot
  const left = team.purse - spent;
  const max = slots ? Math.max(0, Math.min(cfg.maxBid, left - (slots - 1) * cfg.base)) : 0;
  return { spent, left, slots, max, size: squad.length + 1 };
}
export const nextBid = a => a.bidder == null ? a.cfg.base : a.bid + a.cfg.step;
export function blocked(a, team) {
  const m = teamMoney(a.cfg, team, a.players), n = nextBid(a);
  if (!m.slots) return "Your squad is full";
  if (a.bidder === team.id) return "You are leading";
  if (n > a.cfg.maxBid) return `Next bid ${n} is above the ${a.cfg.maxBid} limit per player`;
  if (n > m.max) return `You can bid up to ${m.max}; the rest is reserved for ${m.slots - 1} more players at base price`;
  return "";
}
