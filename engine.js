// Pure, dependency-free game engine for three ancient 3-in-a-row games.
// No DOM, no network — safe to unit test directly (see verify-engine.mjs)
// and to run identically offline in a wrapped app.
//
// All three games share one shape: a small point-and-line graph, pieces
// placed then moved, first 3-in-a-row wins. What differs per game is board
// topology, piece count, and movement rule — encoded as data in GAMES below,
// verified against primary rule sources rather than assumed. Shisima's setup
// is NOT alternating single placement (see applyShisimaSetup) so it is kept
// out of the generic placement path rather than forcing a false shared shape.

// --- Board layouts -------------------------------------------------------

// Achi and Three Men's Morris share the same 3x3 point grid (9 intersections
// of a tic-tac-toe-style board), 300x300 viewBox, 50px margin, 100px pitch.
const GRID9_POINTS = [
  { id: "A", x: 50, y: 50 }, { id: "B", x: 150, y: 50 }, { id: "C", x: 250, y: 50 },
  { id: "D", x: 50, y: 150 }, { id: "E", x: 150, y: 150 }, { id: "F", x: 250, y: 150 },
  { id: "G", x: 50, y: 250 }, { id: "H", x: 150, y: 250 }, { id: "I", x: 250, y: 250 },
];

const GRID9_LINES = [
  ["A", "B", "C"], ["D", "E", "F"], ["G", "H", "I"], // rows
  ["A", "D", "G"], ["B", "E", "H"], ["C", "F", "I"], // columns
  ["A", "E", "I"], ["C", "E", "G"],                   // diagonals
];

// Adjacency = positional neighbor along a shared line, not "any line-mate."
// Center (E) touches all 8 others; corners and edge-midpoints touch 3 each.
const GRID9_ADJACENCY = {
  A: ["B", "D", "E"],
  B: ["A", "C", "E"],
  C: ["B", "F", "E"],
  D: ["A", "E", "G"],
  E: ["A", "B", "C", "D", "F", "G", "H", "I"],
  F: ["E", "C", "I"],
  G: ["H", "D", "E"],
  H: ["G", "I", "E"],
  I: ["H", "F", "E"],
};

// Shisima: octagon perimeter (P0..P7) plus a center point (C). Each of the
// 4 winning lines is a diameter through the center, so "3 in a row" is
// structurally impossible without the center — no separate rule needed.
function buildShisimaPoints() {
  const points = [{ id: "C", x: 150, y: 150 }];
  for (let i = 0; i < 8; i++) {
    const angle = (-90 + i * 45) * (Math.PI / 180);
    points.push({
      id: `P${i}`,
      x: Math.round((150 + 110 * Math.cos(angle)) * 10) / 10,
      y: Math.round((150 + 110 * Math.sin(angle)) * 10) / 10,
    });
  }
  return points;
}

const SHISIMA_POINTS = buildShisimaPoints();
const SHISIMA_LINES = [["P0", "C", "P4"], ["P1", "C", "P5"], ["P2", "C", "P6"], ["P3", "C", "P7"]];
const SHISIMA_ADJACENCY = { C: ["P0", "P1", "P2", "P3", "P4", "P5", "P6", "P7"] };
for (let i = 0; i < 8; i++) {
  const prev = `P${(i + 7) % 8}`;
  const next = `P${(i + 1) % 8}`;
  SHISIMA_ADJACENCY[`P${i}`] = [prev, next, "C"];
}
// The 4 diameters cover every spoke (Pi-C), but the octagon's rim edges
// (Pi to its neighbor) are real move paths that no winning line passes
// through — without them drawn, half the board's legal moves look illegal.
const SHISIMA_RIM_EDGES = Array.from({ length: 8 }, (_, i) => [`P${i}`, `P${(i + 1) % 8}`]);

// Dara: 5-column × 6-row grid (30 points), viewBox 0 0 300 350.
// Columns x = 30,90,150,210,270 (pitch 60); rows y = 25,85,145,205,265,325 (pitch 60).
function buildDaraPoints() {
  const pts = [];
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 5; c++)
      pts.push({ id: `R${r}C${c}`, x: 30 + c * 60, y: 25 + r * 60 });
  return pts;
}

// All 3-consecutive-point segments (horizontal + vertical only — no diagonals in Dara).
function buildDaraLines() {
  const lines = [];
  for (let r = 0; r < 6; r++)
    for (let c = 0; c <= 2; c++)
      lines.push([`R${r}C${c}`, `R${r}C${c + 1}`, `R${r}C${c + 2}`]);
  for (let c = 0; c < 5; c++)
    for (let r = 0; r <= 3; r++)
      lines.push([`R${r}C${c}`, `R${r + 1}C${c}`, `R${r + 2}C${c}`]);
  return lines;
}

function buildDaraRenderEdges() {
  const edges = [];
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 4; c++)
      edges.push([`R${r}C${c}`, `R${r}C${c + 1}`]);
  for (let c = 0; c < 5; c++)
    for (let r = 0; r < 5; r++)
      edges.push([`R${r}C${c}`, `R${r + 1}C${c}`]);
  return edges;
}

function buildDaraAdjacency() {
  const adj = {};
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 5; c++) {
      const id = `R${r}C${c}`;
      adj[id] = [];
      if (r > 0) adj[id].push(`R${r - 1}C${c}`);
      if (r < 5) adj[id].push(`R${r + 1}C${c}`);
      if (c > 0) adj[id].push(`R${r}C${c - 1}`);
      if (c < 4) adj[id].push(`R${r}C${c + 1}`);
    }
  }
  return adj;
}

const DARA_POINTS = buildDaraPoints();
const DARA_LINES = buildDaraLines();
const DARA_RENDER_EDGES = buildDaraRenderEdges();
const DARA_ADJACENCY = buildDaraAdjacency();

// --- Game definitions ------------------------------------------------------

export const GAMES = {
  achi: {
    id: "achi",
    name: "Achi",
    origin: "Ghana",
    blurb: "Played by children with pebbles on boards scratched into the dirt. Place all four of your pieces, then slide them along the lines — three in a row, any direction, wins.",
    rules: "Each player has 4 pieces. Take turns placing one piece on any empty point — if you complete three in a row (straight or diagonal) while placing, you win immediately. Once all 8 pieces are down, take turns sliding one of your pieces along a line to an adjacent empty point. First to line up three in a row wins.",
    piecesPerPlayer: 4,
    points: GRID9_POINTS,
    lines: GRID9_LINES,
    renderEdges: GRID9_LINES.map((line) => [line[0], line[line.length - 1]]),
    adjacency: GRID9_ADJACENCY,
    movementMode: "adjacent", // move only to a directly-linked empty point
    placementMode: "alternating",
  },
  threeMensMorris: {
    id: "threeMensMorris",
    name: "Three Men's Morris",
    origin: "Found worldwide — carved into Roman ruins, Egyptian temple roofs, and medieval cathedrals",
    blurb: "One of the most widely-discovered ancient games on Earth. Place your three pieces, then fly any piece to any empty point each turn — three in a row wins.",
    rules: "Each player has 3 pieces. Take turns placing one piece on any empty point — completing three in a row while placing wins outright. Once all 6 pieces are down, take turns moving: unlike Achi, a piece can fly to ANY empty point on the board, not just an adjacent one. First to line up three in a row wins.",
    piecesPerPlayer: 3,
    points: GRID9_POINTS,
    lines: GRID9_LINES,
    renderEdges: GRID9_LINES.map((line) => [line[0], line[line.length - 1]]),
    adjacency: GRID9_ADJACENCY,
    movementMode: "anywhere", // classic ruleset: fly to any empty point, not just adjacent
    placementMode: "alternating",
  },
  dara: {
    id: "dara",
    name: "Dara",
    origin: "Nigeria",
    blurb: "A West African game for two. Place 12 pieces each without making a row of three. Then slide and capture — form a row of three to remove an opponent's piece. Win by leaving them with fewer than three pieces.",
    rules: "Each player has 12 pieces on a 5×6 board. Placement phase: take turns placing one piece — you cannot place where it would immediately form three of your pieces in a row. Movement phase: take turns sliding one piece to an adjacent (up/down/left/right) empty space. Each time you form a new row of three, remove one opponent piece (not one that is itself part of a row of three, unless all their pieces are). Win when your opponent has fewer than three pieces and can no longer form a row.",
    piecesPerPlayer: 12,
    viewBox: "0 0 300 350",
    points: DARA_POINTS,
    lines: DARA_LINES,
    renderEdges: DARA_RENDER_EDGES,
    adjacency: DARA_ADJACENCY,
    movementMode: "adjacent",
    placementMode: "dara",
  },
  shisima: {
    id: "shisima",
    name: "Shisima",
    origin: "Kenya",
    blurb: "\"Shisima\" means body of water — pieces are imbalavali, water bugs skimming the surface. No jumping: slide around the rim or dart through the center to line up three.",
    rules: "Each player has 3 pieces, set out as one block of 3 along the rim (tap a starting point — your pieces and your opponent's are placed automatically, with a gap on each side). There's no separate placement phase after that: every one of the 4 winning lines passes straight through the center, so you can only win by getting a piece there. Take turns sliding one piece to an adjacent rim point or into the center — no jumping. First three in a row (always through the center) wins.",
    piecesPerPlayer: 3,
    points: SHISIMA_POINTS,
    lines: SHISIMA_LINES,
    renderEdges: [...SHISIMA_LINES.map((line) => [line[0], line[2]]), ...SHISIMA_RIM_EDGES],
    adjacency: SHISIMA_ADJACENCY,
    movementMode: "adjacent",
    placementMode: "shisima-arc", // special-cased: see applyShisimaSetup
  },
};

// --- State -----------------------------------------------------------------

const OTHER = { p1: "p2", p2: "p1" };

export function createInitialState(gameId) {
  const game = GAMES[gameId];
  if (!game) throw new Error(`Unknown game "${gameId}"`);
  const owner = {};
  for (const p of game.points) owner[p.id] = null;
  const state = {
    gameId,
    owner,
    phase: game.placementMode === "shisima-arc" ? "setup" : "placement",
    currentPlayer: "p1",
    piecesPlaced: { p1: 0, p2: 0 },
    winner: null,
    winningLine: null,
    message: null,
  };
  if (game.placementMode === "dara") state.lastCaptureLineKeys = { p1: null, p2: null };
  return state;
}

function emptyPoints(state) {
  return Object.keys(state.owner).filter((id) => state.owner[id] === null);
}

export function legalPlacementPoints(state) {
  const game = GAMES[state.gameId];
  if (game.placementMode !== "alternating" || state.phase !== "placement") return [];
  return emptyPoints(state);
}

export function legalMoveTargets(state, fromId) {
  const game = GAMES[state.gameId];
  if (state.phase !== "movement") return [];
  if (state.owner[fromId] !== state.currentPlayer) return [];
  if (game.movementMode === "anywhere") return emptyPoints(state);
  return (game.adjacency[fromId] || []).filter((id) => state.owner[id] === null);
}

export function hasAnyLegalMove(state, player) {
  const game = GAMES[state.gameId];
  const mine = Object.keys(state.owner).filter((id) => state.owner[id] === player);
  if (game.movementMode === "anywhere") return mine.length > 0 && emptyPoints(state).length > 0;
  return mine.some((id) => (game.adjacency[id] || []).some((n) => state.owner[n] === null));
}

function checkWinner(state, player) {
  const game = GAMES[state.gameId];
  for (const line of game.lines) {
    if (line.every((id) => state.owner[id] === player)) return line;
  }
  return null;
}

function finishTurn(state, justMoved) {
  const win = checkWinner(state, justMoved);
  if (win) {
    state.winner = justMoved;
    state.winningLine = win;
    state.phase = "gameover";
    return state;
  }
  const next = OTHER[justMoved];
  state.currentPlayer = next;
  state.message = null;
  if (state.phase === "movement" && !hasAnyLegalMove(state, next)) {
    // No legal moves: pass back rather than soft-locking the game. No source
    // consulted specified a "forfeit" rule for this edge case, so passing is
    // the conservative choice — it never ends the game on an unverified rule.
    state.currentPlayer = justMoved;
    state.message = `${next} has no legal moves — turn passes back.`;
  }
  return state;
}

export function applyPlacement(state, pointId) {
  const game = GAMES[state.gameId];
  if (!legalPlacementPoints(state).includes(pointId)) {
    throw new Error(`Illegal placement at "${pointId}"`);
  }
  const player = state.currentPlayer;
  state.owner[pointId] = player;
  state.piecesPlaced[player] += 1;

  const win = checkWinner(state, player);
  if (win) {
    state.winner = player;
    state.winningLine = win;
    state.phase = "gameover";
    return state;
  }

  const bothDone =
    state.piecesPlaced.p1 === game.piecesPerPlayer && state.piecesPlaced.p2 === game.piecesPerPlayer;
  state.currentPlayer = OTHER[player];
  if (bothDone) {
    state.phase = "movement";
    if (!hasAnyLegalMove(state, state.currentPlayer)) {
      state.currentPlayer = player;
      state.message = "No legal moves for the other side — turn passes back.";
    }
  }
  return state;
}

export function applyMove(state, fromId, toId) {
  if (!legalMoveTargets(state, fromId).includes(toId)) {
    throw new Error(`Illegal move ${fromId} -> ${toId}`);
  }
  const player = state.currentPlayer;
  state.owner[toId] = player;
  state.owner[fromId] = null;
  return finishTurn(state, player);
}

// --- Shisima setup (not alternating single-point placement) ---------------
//
// Rule (verified): each player places all 3 pieces as one contiguous arc of
// perimeter points, and there must be an empty point on both ends of each
// player's arc. With 8 perimeter points and 3+3=6 pieces, only 2 empty
// points remain — so once player 1 picks a starting arc, player 2's arc and
// both gaps are mathematically forced (the middle 3 of the remaining 5-point
// arc). No free placement choice for player 2; the engine derives it.

export function shisimaStartOptions() {
  return Array.from({ length: 8 }, (_, i) => `P${i}`);
}

export function applyShisimaSetup(state, startId) {
  const game = GAMES.shisima;
  if (state.phase !== "setup") throw new Error("Shisima setup already complete");
  const start = Number(startId.slice(1));
  const p1Arc = [0, 1, 2].map((k) => `P${(start + k) % 8}`);
  const p2Arc = [4, 5, 6].map((k) => `P${(start + k) % 8}`); // middle 3 of the remaining 5-arc
  for (const id of p1Arc) state.owner[id] = "p1";
  for (const id of p2Arc) state.owner[id] = "p2";
  state.piecesPlaced.p1 = game.piecesPerPlayer;
  state.piecesPlaced.p2 = game.piecesPerPlayer;
  state.phase = "movement";
  state.currentPlayer = "p1";
  if (!hasAnyLegalMove(state, "p1")) {
    state.message = "No legal moves — turn passes to p2.";
    state.currentPlayer = "p2";
  }
  return state;
}

// --- Dara engine -----------------------------------------------------------
//
// Dara differs from the other three games in two ways:
// 1. Placement bans moves that would immediately form 3-in-a-row.
// 2. Winning is by capture (opponent drops to <3 pieces), not by forming a line.
//    Forming a 3-in-a-row triggers a "capture" phase where the current player
//    removes one opponent piece; the same line cannot trigger a second capture
//    without being broken and re-formed (tracked via lastCaptureLineKeys).

function daraLineKey(line) {
  return [...line].sort().join(",");
}

function countPieces(state, player) {
  return Object.values(state.owner).filter((o) => o === player).length;
}

function finishDaraTurn(state, movedPlayer) {
  const opponent = OTHER[movedPlayer];
  if (countPieces(state, opponent) < 3) {
    state.winner = movedPlayer;
    state.winningLine = null;
    state.phase = "gameover";
    return state;
  }
  state.currentPlayer = opponent;
  state.message = null;
  if (!hasAnyLegalMove(state, opponent)) {
    state.currentPlayer = movedPlayer;
    state.message = `${opponent} has no legal moves — turn passes back.`;
  }
  return state;
}

function wouldCreateDaraLine(state, pointId, player) {
  for (const line of DARA_LINES) {
    if (line.includes(pointId) && line.every((id) => id === pointId || state.owner[id] === player))
      return true;
  }
  return false;
}

export function legalDaraPlacementPoints(state) {
  if (state.phase !== "placement") return [];
  const player = state.currentPlayer;
  return Object.keys(state.owner).filter(
    (id) => state.owner[id] === null && !wouldCreateDaraLine(state, id, player)
  );
}

export function applyDaraPlacement(state, pointId) {
  if (!legalDaraPlacementPoints(state).includes(pointId))
    throw new Error(`Illegal Dara placement at "${pointId}"`);
  const game = GAMES.dara;
  const player = state.currentPlayer;
  state.owner[pointId] = player;
  state.piecesPlaced[player] += 1;
  state.currentPlayer = OTHER[player];
  if (state.piecesPlaced.p1 === game.piecesPerPlayer && state.piecesPlaced.p2 === game.piecesPerPlayer)
    state.phase = "movement";
  return state;
}

export function legalDaraCaptureTargets(state) {
  if (state.phase !== "capture") return [];
  const opponent = OTHER[state.currentPlayer];
  const inOpponentLine = new Set(
    DARA_LINES.filter((line) => line.every((id) => state.owner[id] === opponent)).flat()
  );
  const opponentPieces = Object.keys(state.owner).filter((id) => state.owner[id] === opponent);
  const freeTargets = opponentPieces.filter((id) => !inOpponentLine.has(id));
  return freeTargets.length > 0 ? freeTargets : opponentPieces;
}

export function applyDaraMove(state, fromId, toId) {
  if (!legalMoveTargets(state, fromId).includes(toId))
    throw new Error(`Illegal Dara move ${fromId} -> ${toId}`);
  const player = state.currentPlayer;
  state.owner[toId] = player;
  state.owner[fromId] = null;

  const restrictedKey = state.lastCaptureLineKeys?.[player] ?? null;
  const newLine = DARA_LINES.find(
    (line) =>
      line.includes(toId) &&
      line.every((id) => state.owner[id] === player) &&
      daraLineKey(line) !== restrictedKey
  );

  if (newLine) {
    state.phase = "capture";
    state.lastCaptureLineKeys[player] = daraLineKey(newLine);
    state.message = "Three in a row! Remove one opponent piece.";
    return state;
  }

  state.lastCaptureLineKeys[player] = null;
  return finishDaraTurn(state, player);
}

export function applyDaraCapture(state, pointId) {
  if (!legalDaraCaptureTargets(state).includes(pointId))
    throw new Error(`Illegal Dara capture at "${pointId}"`);
  const capturer = state.currentPlayer;
  state.owner[pointId] = null;
  state.phase = "movement";
  state.message = null;
  return finishDaraTurn(state, capturer);
}
