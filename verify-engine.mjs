// Structural + simulation checks for engine.js. Run with: node verify-engine.mjs
// Catches the failure mode that matters most here: a hand-derived board graph
// (points/lines/adjacency) that's subtly wrong — asymmetric adjacency, a line
// pointing at a nonexistent point, a game that can never finish placement.

import {
  GAMES,
  createInitialState,
  legalPlacementPoints,
  legalMoveTargets,
  applyPlacement,
  applyMove,
  shisimaStartOptions,
  applyShisimaSetup,
} from "./engine.js";

let failures = 0;
function check(label, ok) {
  if (ok) {
    console.log(`  ok   ${label}`);
  } else {
    console.log(`  FAIL ${label}`);
    failures++;
  }
}

for (const game of Object.values(GAMES)) {
  console.log(`\n${game.name} (${game.id})`);
  const ids = new Set(game.points.map((p) => p.id));

  check("point ids are unique", ids.size === game.points.length);

  const linesOk = game.lines.every((line) => line.length === 3 && line.every((id) => ids.has(id)));
  check("every line has exactly 3 valid points", linesOk);

  const everyPointInALine = [...ids].every((id) => game.lines.some((line) => line.includes(id)));
  check("every point appears in at least one line", everyPointInALine);

  const renderEdgesOk = game.renderEdges.every(([a, b]) => ids.has(a) && ids.has(b) && a !== b);
  check("renderEdges all reference two distinct valid points", renderEdgesOk);

  if (game.movementMode !== "anywhere") {
    let symmetric = true;
    let validRefs = true;
    for (const [id, neighbors] of Object.entries(game.adjacency)) {
      if (!ids.has(id)) validRefs = false;
      for (const n of neighbors) {
        if (!ids.has(n)) validRefs = false;
        if (!(game.adjacency[n] || []).includes(id)) symmetric = false;
      }
    }
    check("adjacency references valid points", validRefs);
    check("adjacency is symmetric (A neighbors B <=> B neighbors A)", symmetric);
  }

  check(
    "board has room for both players to fully place (2 x piecesPerPlayer <= points)",
    game.piecesPerPlayer * 2 <= game.points.length
  );
}

// --- Simulate random full games for the two "alternating" games ------------

function randomOf(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulateAlternatingGame(gameId, seed) {
  const rng = mulberry32(seed);
  let state = createInitialState(gameId);
  let turns = 0;
  const maxTurns = 500; // generous ceiling; a real stall should be caught, not silently capped

  while (state.phase !== "gameover" && turns < maxTurns) {
    turns++;
    if (state.phase === "placement") {
      const options = legalPlacementPoints(state);
      if (options.length === 0) throw new Error(`${gameId}: no placement options but phase is still "placement"`);
      applyPlacement(state, randomOf(options, rng));
    } else if (state.phase === "movement") {
      const mine = Object.keys(state.owner).filter((id) => state.owner[id] === state.currentPlayer);
      const withMoves = mine.filter((id) => legalMoveTargets(state, id).length > 0);
      if (withMoves.length === 0) throw new Error(`${gameId}: stuck — current player has no legal moves and no pass happened`);
      const from = randomOf(withMoves, rng);
      const to = randomOf(legalMoveTargets(state, from), rng);
      applyMove(state, from, to);
    }
  }
  return { state, turns };
}

for (const gameId of ["achi", "threeMensMorris"]) {
  console.log(`\nSimulating ${gameId} (20 random games)`);
  let wins = 0;
  let maxedOut = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { state, turns } = simulateAlternatingGame(gameId, seed);
    if (state.phase === "gameover") wins++;
    if (turns >= 500) maxedOut++;
  }
  check(`all 20 simulated games reached a winner`, wins === 20);
  check(`no simulated game hit the turn ceiling (would indicate a stall)`, maxedOut === 0);
}

// --- Shisima setup: verify the forced-arc derivation for every start point --

console.log(`\nShisima setup (all 8 rotations)`);
let allValid = true;
for (const start of shisimaStartOptions()) {
  const state = createInitialState("shisima");
  applyShisimaSetup(state, start);
  const p1 = Object.keys(state.owner).filter((id) => state.owner[id] === "p1");
  const p2 = Object.keys(state.owner).filter((id) => state.owner[id] === "p2");
  const empties = Object.keys(state.owner).filter((id) => state.owner[id] === null);
  const noOverlap = p1.length === 3 && p2.length === 3 && new Set([...p1, ...p2]).size === 6;
  // 9 points total, 6 occupied (3+3) leaves 3 empty: the center (nobody
  // starts there) plus exactly one rim gap buffering each end of both arcs.
  const centerEmpty = state.owner.C === null;
  const exactlyTwoRimGaps = empties.length === 3 && empties.includes("C") && empties.filter((id) => id !== "C").length === 2;
  if (!noOverlap || !centerEmpty || !exactlyTwoRimGaps) {
    allValid = false;
    console.log(`  FAIL start=${start}: p1=${p1} p2=${p2} empties=${empties}`);
  }
}
check("every rotation places 3+3 with no overlap, empty center, 2 rim gaps", allValid);

// Simulate a few Shisima games post-setup to make sure movement doesn't stall.
console.log(`\nSimulating shisima (10 random games from random start points)`);
{
  const rng = mulberry32(99);
  let wins = 0;
  for (let i = 0; i < 10; i++) {
    let state = createInitialState("shisima");
    applyShisimaSetup(state, randomOf(shisimaStartOptions(), rng));
    let turns = 0;
    while (state.phase !== "gameover" && turns < 500) {
      turns++;
      const mine = Object.keys(state.owner).filter((id) => state.owner[id] === state.currentPlayer);
      const withMoves = mine.filter((id) => legalMoveTargets(state, id).length > 0);
      if (withMoves.length === 0) throw new Error("shisima: stuck with no legal moves and no pass");
      const from = randomOf(withMoves, rng);
      const to = randomOf(legalMoveTargets(state, from), rng);
      applyMove(state, from, to);
    }
    if (state.phase === "gameover") wins++;
  }
  check("shisima: all 10 simulated games reached a winner", wins === 10);
}

console.log(`\n${failures === 0 ? "All checks passed." : `${failures} check(s) FAILED.`}`);
process.exit(failures === 0 ? 0 : 1);
