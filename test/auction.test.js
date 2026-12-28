import test from "node:test"; import assert from "node:assert";
import { teamMoney } from "../lib/rules.js";
const cfg = { teamSize: 9, base: 5, maxBid: 50 };
const kept = [0, 1].map(() => ({ team: 0, price: 0, status: "retained" }));
test("purse, slots and configured cap", () => assert.deepEqual(teamMoney(cfg, { id: 0, purse: 100 }, kept), { spent: 0, left: 100, slots: 6, max: 50, size: 3 }));
test("reserve for remaining slots", () => assert.equal(teamMoney({ ...cfg, teamSize: 6 }, { id: 0, purse: 30 }, []).max, 10));
test("full squad cannot bid", () => assert.equal(teamMoney({ ...cfg, teamSize: 3 }, { id: 0, purse: 100 }, kept).max, 0));
