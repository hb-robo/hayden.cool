import { test } from "node:test";
import assert from "node:assert/strict";
import { filterGames, filterQuery, readFilters } from "../../src/ow/filters.js";

const game = (id, o) => ({ id, hero_id: 1, role: "Support", map_id: 10, mode_type: "Escort", format: "5v5_role", competitive: 1, stack_size: 1, ...o });
const GAMES = [
  game(1),
  game(2, { hero_id: 2, role: "Tank" }),
  game(3, { format: "6v6_open", stack_size: 3 }),
  game(4, { competitive: 0, map_id: 11, mode_type: "Control" }),
  game(5, { hero_id: 2, role: "Tank", format: "6v6_role", competitive: 0, stack_size: 2 }),
];
const ids = (q) => filterGames(readFilters(new URLSearchParams(q)), GAMES).map((g) => g.id);

test("each filter, and any mix of them", () => {
  assert.deepEqual(ids(""), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids("hero=2"), [2, 5]);
  assert.deepEqual(ids("role=Support"), [1, 3, 4]);
  assert.deepEqual(ids("map=11"), [4]);
  assert.deepEqual(ids("maptype=Escort"), [1, 2, 3, 5]);
  assert.deepEqual(ids("format=6v6_open"), [3]);
  assert.deepEqual(ids("mode=qp"), [4, 5]);
  assert.deepEqual(ids("mode=comp"), [1, 2, 3]);
  assert.deepEqual(ids("group=solo"), [1, 2, 4]);
  assert.deepEqual(ids("group=stacked"), [3, 5]);
  assert.deepEqual(ids("role=Tank&mode=qp&group=stacked"), [5]);
  assert.deepEqual(ids("role=Support&format=6v6_role"), []);
});

test("malformed values are ignored, and set ones go back into links", () => {
  assert.deepEqual(ids("hero=x&role=Healer&format=qp&mode=ranked&group=duo&maptype=<b>"), [1, 2, 3, 4, 5]);
  assert.equal(filterQuery(readFilters(new URLSearchParams("hero=2&mode=qp&role=bad"))), "&amp;hero=2&amp;mode=qp");
});
