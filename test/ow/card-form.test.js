import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCardForm } from "../../src/ow/cards.js";

const heroes = [{ id: 1, name: "Orisa" }, { id: 2, name: "Wuyang" }];
const maps = [{ id: 10, name: "Numbani" }, { id: 11, name: "Ilios" }];
const parse = (about, body = "lesson") => parseCardForm(new Map([["about", about], ["body", body]]), { heroes, maps });

test("about: a map, vs a hero, or general, any case", () => {
  assert.deepEqual(parse(" numbani ").row, { kind: "map", map_id: 10, vs_hero_id: null, body: "lesson" });
  assert.deepEqual(parse("VS  orisa").row, { kind: "matchup", map_id: null, vs_hero_id: 1, body: "lesson" });
  assert.deepEqual(parse("General").row, { kind: "general", map_id: null, vs_hero_id: null, body: "lesson" });
});

test("unknown targets and an empty lesson are errors", () => {
  assert.equal(parse("vs Nobody").errors.about, 'no hero called "Nobody"');
  assert.equal(parse("Atlantis").errors.about, 'no map called "Atlantis"');
  assert.equal(parse("").errors.about, "pick a map, a matchup or general");
  assert.equal(parse("Ilios", "  ").errors.body, "write the lesson");
});
