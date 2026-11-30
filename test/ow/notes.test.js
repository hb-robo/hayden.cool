import { test } from "node:test";
import assert from "node:assert/strict";
import { guessLessons } from "../../src/ow/notes.js";

const heroes = ["Orisa", "Soldier: 76", "Sierra", "Vendetta", "Winston", "Reaper", "Junker Queen"].map((name, id) => ({ id, name }));
const maps = ["Numbani", "Circuit Royal", "Junkertown", "King's Row", "Suravasa"].map((name, id) => ({ id, name }));
const guess = (note) => guessLessons(note, { heroes, maps });

test("one lesson per line, targeted by its prefix", () => {
  assert.deepEqual(guess("Orisa: can't knifepull.\nNumbani: pathing through close quarters"), [
    { about: "vs Orisa", body: "can't knifepull." },
    { about: "Numbani", body: "pathing through close quarters" },
  ]);
});

test("short names match a map or hero they start, and several heroes give one lesson each", () => {
  assert.deepEqual(guess("Circuit: play extremity"), [{ about: "Circuit Royal", body: "play extremity" }]);
  assert.deepEqual(guess("Soldier/Sierra: ego pushes"), [
    { about: "vs Soldier: 76", body: "ego pushes" },
    { about: "vs Sierra", body: "ego pushes" },
  ]);
  assert.deepEqual(guess("King's Row: use high ground"), [{ about: "King's Row", body: "use high ground" }]);
});

test("anything unrecognised stays whole as a general lesson", () => {
  assert.deepEqual(guess("Vs. Dive: I was bait"), [{ about: "general", body: "Vs. Dive: I was bait" }]);
  assert.deepEqual(guess("Vendetta/Bob: save CDs"), [{ about: "general", body: "Vendetta/Bob: save CDs" }]);
  assert.deepEqual(guess("Rough game, mostly variance."), [{ about: "general", body: "Rough game, mostly variance." }]);
  assert.deepEqual(guess("Su: too short to guess"), [{ about: "general", body: "Su: too short to guess" }]);
  assert.deepEqual(guess("\n  \n"), []);
});

test("an exact hero name wins over a map it prefixes", () => {
  const h = [...heroes, { id: 99, name: "Junker" }];
  assert.deepEqual(guessLessons("Junker: x", { heroes: h, maps }), [{ about: "vs Junker", body: "x" }]);
});
