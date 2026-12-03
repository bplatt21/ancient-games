import {
  GAMES,
  createInitialState,
  legalPlacementPoints,
  legalMoveTargets,
  applyPlacement,
  applyMove,
  shisimaStartOptions,
  applyShisimaSetup,
  legalDaraPlacementPoints,
  applyDaraPlacement,
  legalDaraCaptureTargets,
  applyDaraMove,
  applyDaraCapture,
} from "./engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLAYER_LABEL = { p1: "Blue", p2: "Gold" };

const pickerScreen = document.getElementById("picker-screen");
const gameScreen = document.getElementById("game-screen");
const gameCardsEl = document.getElementById("game-cards");
const howToPlayBtn = document.getElementById("how-to-play");
const turnIndicatorEl = document.getElementById("turn-indicator");
const phaseIndicatorEl = document.getElementById("phase-indicator");
const passMessageEl = document.getElementById("pass-message");
const boardEl = document.getElementById("board");
const winBannerEl = document.getElementById("win-banner");
const newGameBtn = document.getElementById("new-game");
const changeGameBtn = document.getElementById("change-game");

const tutorialOverlay = document.getElementById("tutorial-overlay");
const tutorialTitle = document.getElementById("tutorial-title");
const tutorialOrigin = document.getElementById("tutorial-origin");
const tutorialText = document.getElementById("tutorial-text");
const tutorialClose = document.getElementById("tutorial-close");
const tutorialSkip = document.getElementById("tutorial-skip");

let currentGameId = null;
let state = null;
let selected = null; // point id of the currently-selected piece, movement phase only

function pointById(game) {
  return Object.fromEntries(game.points.map((p) => [p.id, p]));
}

function computeLegalTargets() {
  if (!state || state.phase === "gameover") return [];
  if (state.phase === "setup") return shisimaStartOptions();
  if (state.phase === "placement") {
    const game = GAMES[currentGameId];
    return game.placementMode === "dara" ? legalDaraPlacementPoints(state) : legalPlacementPoints(state);
  }
  if (state.phase === "capture") return legalDaraCaptureTargets(state);
  if (state.phase === "movement") return selected ? legalMoveTargets(state, selected) : [];
  return [];
}

function renderPicker() {
  gameCardsEl.innerHTML = "";
  for (const game of Object.values(GAMES)) {
    const card = document.createElement("button");
    card.className = "game-card";
    card.innerHTML = `
      <p class="game-name">${game.name}</p>
      <p class="game-origin">${game.origin}</p>
      <p class="game-blurb">${game.blurb}</p>
    `;
    card.addEventListener("click", () => startGame(game.id));
    gameCardsEl.appendChild(card);
  }
}

function startGame(gameId) {
  currentGameId = gameId;
  state = createInitialState(gameId);
  selected = null;
  pickerScreen.hidden = true;
  gameScreen.hidden = false;
  howToPlayBtn.hidden = false;
  render();
}

function showPicker() {
  currentGameId = null;
  state = null;
  selected = null;
  pickerScreen.hidden = false;
  gameScreen.hidden = true;
  howToPlayBtn.hidden = true;
}

function renderBoard() {
  const game = GAMES[currentGameId];
  boardEl.setAttribute("viewBox", game.viewBox ?? "0 0 300 300");
  const points = pointById(game);
  const legalTargets = computeLegalTargets();
  boardEl.innerHTML = "";

  for (const [a, b] of game.renderEdges) {
    const pa = points[a];
    const pb = points[b];
    const isWin = !!(state.winningLine && state.winningLine.includes(a) && state.winningLine.includes(b));
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", pa.x);
    line.setAttribute("y1", pa.y);
    line.setAttribute("x2", pb.x);
    line.setAttribute("y2", pb.y);
    line.setAttribute("class", "board-edge" + (isWin ? " win-edge" : ""));
    boardEl.appendChild(line);
  }

  for (const p of game.points) {
    const isLegal = !state.owner[p.id] && legalTargets.includes(p.id);
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", p.x);
    dot.setAttribute("cy", p.y);
    dot.setAttribute("r", 8);
    dot.setAttribute("class", "board-point" + (isLegal ? " legal-target" : ""));
    boardEl.appendChild(dot);
  }

  for (const p of game.points) {
    const owner = state.owner[p.id];
    if (!owner) continue;
    const isSelected = selected === p.id;
    const isWinPiece = !!(state.winningLine && state.winningLine.includes(p.id));
    const isCapturable = legalTargets.includes(p.id);
    const piece = document.createElementNS(SVG_NS, "circle");
    piece.setAttribute("cx", p.x);
    piece.setAttribute("cy", p.y);
    piece.setAttribute("r", 16);
    piece.setAttribute(
      "class",
      `piece ${owner}` +
        (isSelected ? " selected" : "") +
        (isWinPiece ? " win" : "") +
        (isCapturable ? " capturable" : "")
    );
    boardEl.appendChild(piece);
  }

  // Big invisible hit targets drawn last (on top) so touch taps land reliably.
  // r=30 (not just the r=16 piece radius) — checked against the tightest
  // point spacing on either board (Shisima's ~84-unit rim chord between
  // adjacent perimeter points) to confirm neighboring hit-circles still
  // can't overlap even at this size.
  for (const p of game.points) {
    const hit = document.createElementNS(SVG_NS, "circle");
    hit.setAttribute("cx", p.x);
    hit.setAttribute("cy", p.y);
    hit.setAttribute("r", 30);
    hit.setAttribute("class", "point-hit");
    hit.addEventListener("click", () => handlePointClick(p.id));
    boardEl.appendChild(hit);
  }
}

function render() {
  const game = GAMES[currentGameId];

  turnIndicatorEl.textContent = `${PLAYER_LABEL[state.currentPlayer]}'s turn`;
  turnIndicatorEl.className = `turn-indicator ${state.currentPlayer}`;
  turnIndicatorEl.hidden = state.phase === "gameover";

  if (state.phase === "setup") {
    phaseIndicatorEl.textContent = "Tap a point to place your first arc of 3 pieces";
  } else if (state.phase === "placement") {
    phaseIndicatorEl.textContent = `Placing pieces (${state.piecesPlaced[state.currentPlayer]}/${game.piecesPerPlayer})`;
  } else if (state.phase === "capture") {
    phaseIndicatorEl.textContent = "Tap an opponent piece to remove it";
  } else if (state.phase === "movement") {
    phaseIndicatorEl.textContent = selected ? "Tap a highlighted point to move there" : "Tap one of your pieces to move it";
  } else {
    phaseIndicatorEl.textContent = "";
  }

  passMessageEl.textContent = state.message || "";

  if (state.phase === "gameover") {
    winBannerEl.hidden = false;
    winBannerEl.textContent =
      currentGameId === "dara"
        ? `${PLAYER_LABEL[state.winner]} wins! Opponent has fewer than 3 pieces.`
        : `${PLAYER_LABEL[state.winner]} wins! Three in a row.`;
  } else {
    winBannerEl.hidden = true;
  }

  renderBoard();
}

function handlePointClick(pointId) {
  if (!state || state.phase === "gameover") return;

  if (state.phase === "setup") {
    applyShisimaSetup(state, pointId);
    render();
    return;
  }

  if (state.phase === "placement") {
    const game = GAMES[currentGameId];
    if (game.placementMode === "dara") {
      if (legalDaraPlacementPoints(state).includes(pointId)) {
        applyDaraPlacement(state, pointId);
        render();
      }
    } else {
      if (legalPlacementPoints(state).includes(pointId)) {
        applyPlacement(state, pointId);
        render();
      }
    }
    return;
  }

  if (state.phase === "capture") {
    if (legalDaraCaptureTargets(state).includes(pointId)) {
      applyDaraCapture(state, pointId);
      selected = null;
      render();
    }
    return;
  }

  if (state.phase === "movement") {
    const owner = state.owner[pointId];
    if (selected === null) {
      if (owner === state.currentPlayer) {
        selected = pointId;
        render();
      }
      return;
    }
    if (pointId === selected) {
      selected = null;
      render();
      return;
    }
    if (owner === state.currentPlayer) {
      selected = pointId;
      render();
      return;
    }
    if (legalMoveTargets(state, selected).includes(pointId)) {
      if (currentGameId === "dara") {
        applyDaraMove(state, selected, pointId);
      } else {
        applyMove(state, selected, pointId);
      }
      selected = null;
      render();
    }
  }
}

function openTutorial() {
  const game = GAMES[currentGameId];
  tutorialTitle.textContent = `How to play ${game.name}`;
  tutorialOrigin.textContent = game.origin;
  tutorialText.textContent = game.rules;
  tutorialOverlay.hidden = false;
}

function closeTutorial() {
  tutorialOverlay.hidden = true;
}

howToPlayBtn.addEventListener("click", openTutorial);
tutorialClose.addEventListener("click", closeTutorial);
tutorialSkip.addEventListener("click", closeTutorial);
tutorialOverlay.addEventListener("click", (e) => {
  if (e.target === tutorialOverlay) closeTutorial();
});

newGameBtn.addEventListener("click", () => startGame(currentGameId));
changeGameBtn.addEventListener("click", showPicker);

renderPicker();
showPicker();
