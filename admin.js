
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAVngcjvvwPFSC9WCRY-zsblTbcK3KMZEs",
  authDomain: "universal-fantasy-league.firebaseapp.com",
  projectId: "universal-fantasy-league",
  appId: "1:1021263052599:web:21e30c2fba943c4ff8a4b2"
};


const API_BASE = "https://universal-fantasy-league.vercel.app";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const $ = selector => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

async function api(path, options = {}) {
  const token = await auth.currentUser.getIdToken();

  const requestOptions = {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  };

  if (
    options.body &&
    typeof options.body !== "string"
  ) {
    requestOptions.body = JSON.stringify(options.body);
  }

  const response = await fetch(
    `${API_BASE}${path}`,
    requestOptions
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}


// --------------------------------------------------
// SEASON PREDICTIONS - MANUAL LOCK MANAGEMENT
// --------------------------------------------------

let seasonPredictionLocks = {
  p1Locked: false,
  r1Locked: false
};

async function loadSeasonPredictionLocks() {
  const message = $("#season-lock-message");
  const p1Status = $("#season-p1-lock-status");
  const r1Status = $("#season-r1-lock-status");
  const p1Button = $("#season-p1-lock-button");
  const r1Button = $("#season-r1-lock-button");

  message.textContent = "Loading Season Predictions lock status...";
  message.className = "message";

  p1Button.disabled = true;
  r1Button.disabled = true;

  try {
    const result = await api("/api/admin/fixture-locks");

    seasonPredictionLocks = {
      p1Locked: result.p1Locked === true,
      r1Locked: result.r1Locked === true
    };

    updateSeasonLockDisplay();

    message.textContent = "Lock status loaded successfully.";
    message.className = "message success";

  } catch (error) {
    p1Status.textContent = "Unable to load lock status.";
    r1Status.textContent = "Unable to load lock status.";

    p1Button.textContent = "Unavailable";
    r1Button.textContent = "Unavailable";

    message.textContent = error.message;
    message.className = "message";

  } finally {
    p1Button.disabled = false;
    r1Button.disabled = false;
  }
}

let seasonAdminData = null;
let seasonAdminTeams = [];

const seasonAdminEditing = {
  p1: false,
  r1: false
};

async function loadSeasonAdminData() {
  const message = document.getElementById("season-admin-message");
  const playerSelect = document.getElementById("season-admin-player-select");

  message.textContent = "";

  try {
    const [scoring, fixtureSettings] = await Promise.all([
      api("/api/admin/scoring"),
      api("/api/admin/fixture-settings")
    ]);

    seasonAdminData = scoring;
    console.log(
  "Season Predictions API data:",
  scoring.seasonPredictions
);

    seasonAdminTeams = Array.isArray(fixtureSettings.teams)
      ? fixtureSettings.teams.map(team => team.name)
      : [];

    const previousPlayer = playerSelect.value;

    playerSelect.innerHTML = '<option value="">Select player</option>';

    (scoring.players || [])
      .slice()
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
      .forEach(player => {
        const option = document.createElement("option");
        option.value = player.id;
        option.textContent = player.name;
        playerSelect.appendChild(option);
      });

    if (previousPlayer && (scoring.players || []).some(p => p.id === previousPlayer)) {
      playerSelect.value = previousPlayer;
    }

    renderSeasonAdminPrediction();
  } catch (error) {
    console.error("Error loading player season predictions:", error);
    message.textContent = error.message || "Unable to load season predictions.";
  }
}

function getSeasonAdminRecord() {
  const playerId = document.getElementById("season-admin-player-select").value;

  return (seasonAdminData?.seasonPredictions || []).find(
    item => item.playerId === playerId || item.id === playerId
  );
}

function renderSeasonAdminStage(stage) {
  const record = getSeasonAdminRecord();
  const prediction = record && record[stage];

  const display = document.getElementById(`season-admin-${stage}-display`);
  const editButton = document.getElementById(`season-admin-${stage}-edit-button`);
  const editForm = document.getElementById(`season-admin-${stage}-edit-form`);

  display.innerHTML = "";
  editButton.classList.add("hidden");
  editForm.classList.add("hidden");

  if (!prediction) {
    display.innerHTML = `
      <p class="muted">
        No ${stage.toUpperCase()} prediction has been saved.
      </p>
    `;
    return;
  }

  display.innerHTML = `
    <div class="scoring-card">
      <h4>${stage.toUpperCase()} — Top 4 Teams</h4>
      <ol>
        ${(prediction.topFour || []).map(team =>
          `<li>${escapeHtml(team)}</li>`
        ).join("")}
      </ol>
      <p>
        <strong>Final Winner:</strong>
        ${escapeHtml(prediction.finalWinner || "—")}
      </p>
    </div>
  `;

  editButton.classList.remove("hidden");
}

function renderSeasonAdminPenalty() {
  const penaltyDisplay = document.getElementById("season-admin-penalty-display");
  const record = getSeasonAdminRecord();

  penaltyDisplay.innerHTML = "";

  if (!record || !record.r1) {
    penaltyDisplay.innerHTML = `
      <p class="muted">
        R1 penalty information will appear once an R1 prediction is saved.
      </p>
    `;
    return;
  }

  const penalty = record.r1Penalty;

  if (!penalty) {
    penaltyDisplay.innerHTML = `
      <p class="muted">R1 penalty information is not available.</p>
    `;
    return;
  }

  penaltyDisplay.innerHTML = `
    <div class="scoring-card">
      <h4>R1 Revision Penalty Breakdown</h4>

      <p>
        <strong>Team changes:</strong>
        ${penalty.teamChanges || 0}
        × configured penalty rate
        = ${penalty.teamChangePenalty || 0} points
      </p>

      <p>
        <strong>Position shuffle:</strong>
        ${penalty.positionShuffled ? "Yes" : "No"}
        — ${penalty.positionShufflePenalty || 0} points
      </p>

      <p>
        <strong>Final winner changed:</strong>
        ${penalty.finalWinnerChanged ? "Yes" : "No"}
        — ${penalty.finalWinnerChangePenalty || 0} points
      </p>

      <hr>

      <h4>
        Total penalty: ${penalty.totalPenalty || 0} points
      </h4>
    </div>
  `;
}

function renderSeasonAdminPrediction() {
  const playerId = document.getElementById("season-admin-player-select").value;
  const message = document.getElementById("season-admin-message");

  message.textContent = "";

  seasonAdminEditing.p1 = false;
  seasonAdminEditing.r1 = false;

  document.getElementById("season-admin-p1-edit-form").classList.add("hidden");
  document.getElementById("season-admin-r1-edit-form").classList.add("hidden");

  if (!playerId || !seasonAdminData) {
    document.getElementById("season-admin-p1-display").innerHTML =
      '<p class="muted">Select a player to view P1 prediction.</p>';

    document.getElementById("season-admin-r1-display").innerHTML =
      '<p class="muted">Select a player to view R1 prediction.</p>';

    document.getElementById("season-admin-p1-edit-button").classList.add("hidden");
    document.getElementById("season-admin-r1-edit-button").classList.add("hidden");
    document.getElementById("season-admin-penalty-display").innerHTML = "";
    return;
  }

  renderSeasonAdminStage("p1");
  renderSeasonAdminStage("r1");
  renderSeasonAdminPenalty();
}

function startSeasonAdminEdit(stage) {
  const record = getSeasonAdminRecord();
  const prediction = record && record[stage];

  if (!prediction) return;

  if (stage === "r1" && !record.p1) {
    document.getElementById("season-admin-message").textContent =
      "P1 must be saved before R1 can be edited.";
    return;
  }

  const fields = [
    `season-admin-${stage}-team-1`,
    `season-admin-${stage}-team-2`,
    `season-admin-${stage}-team-3`,
    `season-admin-${stage}-team-4`,
    `season-admin-${stage}-final-winner`
  ];

  fields.forEach(id => {
    const select = document.getElementById(id);
    select.innerHTML = '<option value="">Select team</option>';

    seasonAdminTeams.forEach(team => {
      const option = document.createElement("option");
      option.value = team;
      option.textContent = team;
      select.appendChild(option);
    });
  });

  (prediction.topFour || []).forEach((team, index) => {
    document.getElementById(
      `season-admin-${stage}-team-${index + 1}`
    ).value = team;
  });

  document.getElementById(
    `season-admin-${stage}-final-winner`
  ).value = prediction.finalWinner || "";

  document.getElementById(
    `season-admin-${stage}-edit-form`
  ).classList.remove("hidden");

  seasonAdminEditing[stage] = true;

  document.getElementById("season-admin-message").textContent = "";
}

async function saveSeasonAdminPrediction(stage) {
  const playerId = document.getElementById("season-admin-player-select").value;
  const message = document.getElementById("season-admin-message");

  const topFour = [
    document.getElementById(`season-admin-${stage}-team-1`).value,
    document.getElementById(`season-admin-${stage}-team-2`).value,
    document.getElementById(`season-admin-${stage}-team-3`).value,
    document.getElementById(`season-admin-${stage}-team-4`).value
  ];

  const finalWinner = document.getElementById(
    `season-admin-${stage}-final-winner`
  ).value;

  if (!playerId) {
    message.textContent = "Select a player.";
    return;
  }

  if (topFour.some(team => !team) || !finalWinner) {
    message.textContent = "Select all four positions and the Final winner.";
    return;
  }

  if (new Set(topFour).size !== 4) {
    message.textContent = "Each Top 4 position must have a different team.";
    return;
  }

  message.textContent = `Saving ${stage.toUpperCase()} prediction...`;

  try {
    await api("/api/admin/scoring", {
      method: "POST",
      body: {
        type: "seasonPredictions",
        playerId,
        stage,
        topFour,
        finalWinner
      }
    });

    seasonAdminData = await api("/api/admin/scoring");

    seasonAdminEditing[stage] = false;

    renderSeasonAdminPrediction();

    message.textContent =
      `${stage.toUpperCase()} prediction updated successfully.`;

  } catch (error) {
    console.error("Error saving season prediction:", error);
    message.textContent =
      error.message || "Unable to save season prediction.";
  }
}

function cancelSeasonAdminEdit(stage) {
  seasonAdminEditing[stage] = false;

  document.getElementById(
    `season-admin-${stage}-edit-form`
  ).classList.add("hidden");

  document.getElementById("season-admin-message").textContent = "";
}

// Player selector
document.getElementById("season-admin-player-select")
  .addEventListener("change", renderSeasonAdminPrediction);

// P1 controls
document.getElementById("season-admin-p1-edit-button")
  .addEventListener("click", () => startSeasonAdminEdit("p1"));

document.getElementById("season-admin-p1-save-button")
  .addEventListener("click", () => saveSeasonAdminPrediction("p1"));

document.getElementById("season-admin-p1-cancel-button")
  .addEventListener("click", () => cancelSeasonAdminEdit("p1"));

// R1 controls
document.getElementById("season-admin-r1-edit-button")
  .addEventListener("click", () => startSeasonAdminEdit("r1"));

document.getElementById("season-admin-r1-save-button")
  .addEventListener("click", () => saveSeasonAdminPrediction("r1"));

document.getElementById("season-admin-r1-cancel-button")
  .addEventListener("click", () => cancelSeasonAdminEdit("r1"));

function updateSeasonLockDisplay() {
  const p1Locked = seasonPredictionLocks.p1Locked;
  const r1Locked = seasonPredictionLocks.r1Locked;

  const p1Status = $("#season-p1-lock-status");
  const r1Status = $("#season-r1-lock-status");

  const p1Button = $("#season-p1-lock-button");
  const r1Button = $("#season-r1-lock-button");

  p1Status.textContent = p1Locked
    ? "P1 submissions are LOCKED."
    : "P1 submissions are OPEN.";

  r1Status.textContent = r1Locked
    ? "R1 submissions are LOCKED."
    : "R1 submissions are OPEN.";

  p1Button.textContent = p1Locked
    ? "Unlock P1 Submissions"
    : "Lock P1 Submissions";

  r1Button.textContent = r1Locked
    ? "Unlock R1 Submissions"
    : "Lock R1 Submissions";

  [p1Button, r1Button].forEach(button => {
    button.style.backgroundColor = "";
    button.style.color = "";
    button.style.borderColor = "";
  });

  if (p1Locked) {
    p1Button.style.backgroundColor = "#222";
    p1Button.style.color = "#fff";
    p1Button.style.borderColor = "#222";
  }

  if (r1Locked) {
    r1Button.style.backgroundColor = "#222";
    r1Button.style.color = "#fff";
    r1Button.style.borderColor = "#222";
  }
}

async function changeSeasonPredictionLock(stage, locked) {
  const message = $("#season-lock-message");
  const button = stage === "p1"
    ? $("#season-p1-lock-button")
    : $("#season-r1-lock-button");

  const stageName = stage.toUpperCase();

  const action = locked ? "lock" : "unlock";

  if (!confirm(
    `Are you sure you want to ${action} ${stageName} submissions?`
  )) {
    return;
  }

  button.disabled = true;
  message.textContent = `Updating ${stageName} lock...`;
  message.className = "message";

  try {
    const result = await api("/api/admin/fixture-locks", {
      method: "PUT",
      body: {
  type: "seasonPrediction",
  stage,
  locked
}
    });

    seasonPredictionLocks = {
      p1Locked: result.p1Locked === true,
      r1Locked: result.r1Locked === true
    };

    updateSeasonLockDisplay();

    message.textContent =
      `${stageName} submissions ${locked ? "locked" : "unlocked"} successfully.`;

    message.className = "message success";

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";

    await loadSeasonPredictionLocks();

  } finally {
    button.disabled = false;
  }
}

// P1 lock button
$("#season-p1-lock-button").addEventListener("click", () => {
  changeSeasonPredictionLock(
    "p1",
    !seasonPredictionLocks.p1Locked
  );
});

// R1 lock button
$("#season-r1-lock-button").addEventListener("click", () => {
  changeSeasonPredictionLock(
    "r1",
    !seasonPredictionLocks.r1Locked
  );
});

function showAdmin(yes) {
  $("#admin-login").classList.toggle("hidden", yes);
  $("#admin-panel").classList.toggle("hidden", !yes);
}

// --------------------------------------------------
// MAIN TAB NAVIGATION
// --------------------------------------------------

document.querySelectorAll("[data-tab]").forEach(button => {
  button.addEventListener("click", async () => {
    document.querySelectorAll("[data-tab]").forEach(tab =>
      tab.classList.toggle("active", tab === button)
    );

    document.querySelectorAll(".admin-tab-panel").forEach(panel =>
      panel.classList.toggle("hidden", panel.id !== `tab-${button.dataset.tab}`)
    );

    if (button.dataset.tab === "fixtures") {
  await loadSettings();
  await loadFixtures();
}

if (button.dataset.tab === "points") {
  await loadPointsSettings();
}

if (button.dataset.tab === "predictions") {
  await loadScoringPlayers();
}

if (button.dataset.tab === "standings") {
  await loadStandings();
}
if (button.dataset.tab === "season-predictions") {
  await loadSeasonPredictionLocks();
  await loadSeasonAdminData();
}
    
  });
});

// --------------------------------------------------
// POINTS MANAGEMENT
// --------------------------------------------------

const pointsFields = {
  // League scoring
  winnerCorrect: "#winner-correct",
  winnerIncorrect: "#winner-incorrect",
  winnerNoPrediction: "#winner-no-prediction",

  momCorrect: "#mom-correct",
  momIncorrect: "#mom-incorrect",
  momNoPrediction: "#mom-no-prediction",

  scoreExact: "#score-exact",
  scoreRange5: "#score-range-5",
  scoreRange10: "#score-range-10",
  scoreRange15: "#score-range-15",
  scoreOutside: "#score-outside",
  scoreNoPrediction: "#score-no-prediction",

  perfectPredictionBonus: "#perfect-prediction-bonus",

  // Playoff scoring
  playoffWinnerCorrect: "#playoff-winner-correct",
  playoffWinnerIncorrect: "#playoff-winner-incorrect",
  playoffWinnerNoPrediction: "#playoff-winner-no-prediction",

  playoffMomCorrect: "#playoff-mom-correct",
  playoffMomIncorrect: "#playoff-mom-incorrect",
  playoffMomNoPrediction: "#playoff-mom-no-prediction",

  playoffScoreExact: "#playoff-score-exact",
  playoffScoreRange5: "#playoff-score-range-5",
  playoffScoreRange10: "#playoff-score-range-10",
  playoffScoreRange15: "#playoff-score-range-15",
  playoffScoreOutside: "#playoff-score-outside",
  playoffScoreNoPrediction: "#playoff-score-no-prediction",

  playoffPerfectPredictionBonus: "#playoff-perfect-prediction-bonus",

  // Impact Player
  playoffImpactPlayerCorrect: "#playoff-impact-player-correct",
  playoffImpactPlayerRuns: "#playoff-impact-player-runs",
  playoffImpactPlayerWickets: "#playoff-impact-player-wickets",
  playoffImpactPlayerMom: "#playoff-impact-player-mom",

  // Shared Powerplay settings
  powerplayLimit: "#powerplay-limit",
  powerplayMultiplier: "#powerplay-multiplier",

// Season Predictions
seasonP1LockMatch: "#season-p1-lock-match",
seasonR1LockMatch: "#season-r1-lock-match",

seasonTop4ExactPosition: "#season-top4-exact-position",
seasonTop4CorrectWrongPosition: "#season-top4-correct-wrong-position",
seasonTop4AllCorrectWrongOrderBonus:
  "#season-top4-all-correct-wrong-order-bonus",
seasonTop4AllCorrectExactOrderBonus:
  "#season-top4-all-correct-exact-order-bonus",

seasonFinalWinnerCorrect: "#season-final-winner-correct",

seasonTeamChangePenalty: "#season-team-change-penalty",
seasonPositionShufflePenalty: "#season-position-shuffle-penalty",
seasonFinalWinnerChangePenalty: "#season-final-winner-change-penalty"
  
};

async function loadPointsSettings() {
  const message = $("#scoring-settings-message");

  message.textContent = "Loading points settings...";
  message.className = "message";

  try {
    const result = await api("/api/admin/points");
    const settings = result.settings;

    Object.entries(pointsFields).forEach(([key, selector]) => {
      const field = $(selector);

      if (field && settings[key] !== undefined) {
        field.value = settings[key];
      }
    });

    message.textContent = "Points settings loaded successfully.";
    message.className = "message success";

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";
  }
}

// --------------------------------------------------
// POINTS STRUCTURE EDIT MODE
// --------------------------------------------------

const editPointsButton = $("#edit-scoring-settings");
const savePointsButton = $("#save-scoring-settings");

function setPointsEditing(editing) {
  Object.values(pointsFields).forEach(selector => {
    const field = $(selector);
    if (field) field.readOnly = !editing;
  });

  editPointsButton.classList.toggle("hidden", editing);
  savePointsButton.classList.toggle("hidden", !editing);
}

editPointsButton.addEventListener("click", () => {
  $("#scoring-settings-message").textContent = "";
  $("#scoring-settings-message").className = "message";
  setPointsEditing(true);
});

$("#scoring-settings-form").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("#save-scoring-settings");
  const message = $("#scoring-settings-message");

  button.disabled = true;
  message.textContent = "";

  try {
    const settings = {};

    Object.entries(pointsFields).forEach(([key, selector]) => {
      const field = $(selector);

      if (!field || field.value.trim() === "") {
        throw new Error("Please complete all points settings.");
      }

      const value = Number(field.value);

      if (!Number.isFinite(value)) {
        throw new Error("Enter valid numbers for all points settings.");
      }

      settings[key] = value;
    });

    if (
  !Number.isInteger(settings.powerplayLimit) ||
  !Number.isInteger(settings.powerplayMultiplier) ||
  settings.powerplayLimit < 0 ||
  settings.powerplayMultiplier < 1
) {
  throw new Error("Invalid Powerplay settings.");
}

// Validate Season Predictions lock matches
if (
  !Number.isInteger(settings.seasonP1LockMatch) ||
  settings.seasonP1LockMatch < 1 ||
  settings.seasonP1LockMatch > 74 ||
  !Number.isInteger(settings.seasonR1LockMatch) ||
  settings.seasonR1LockMatch < 1 ||
  settings.seasonR1LockMatch > 74 ||
  settings.seasonP1LockMatch >= settings.seasonR1LockMatch
) {
  throw new Error(
    "Season Predictions: lock matches must be between 1 and 74, and P1 must lock before R1."
  );
}

// Validate Season Predictions points and penalties
const seasonNonNegativeFields = [
  "seasonTop4ExactPosition",
  "seasonTop4CorrectWrongPosition",
  "seasonTop4AllCorrectWrongOrderBonus",
  "seasonTop4AllCorrectExactOrderBonus",
  "seasonFinalWinnerCorrect",
  "seasonTeamChangePenalty",
  "seasonPositionShufflePenalty",
  "seasonFinalWinnerChangePenalty"
];

for (const key of seasonNonNegativeFields) {
  if (!Number.isInteger(settings[key]) || settings[key] < 0) {
    throw new Error(
      "Season Predictions points and penalties must be non-negative whole numbers."
    );
  }
}

    await api("/api/admin/points", {
      method: "PUT",
      body: JSON.stringify(settings)
    });

    message.textContent = "Points structure saved successfully.";
    message.className = "message success";
    setPointsEditing(false);

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";
  } finally {
    button.disabled = false;
  }
});

// --------------------------------------------------
// PLAYER MANAGEMENT
// --------------------------------------------------

let editingPlayerId = null;

function createPlayerEditor() {
  const editor = document.createElement("form");
  editor.id = "edit-player-form";
  editor.className = "admin-form hidden";

  const heading = document.createElement("h3");
  heading.textContent = "Edit Player";

  const nameLabel = document.createElement("label");
  nameLabel.textContent = "Player name";
  nameLabel.htmlFor = "edit-player-name";

  const nameInput = document.createElement("input");
  nameInput.id = "edit-player-name";
  nameInput.maxLength = 60;
  nameInput.required = true;

  const codeLabel = document.createElement("label");
  codeLabel.textContent = "New 4-digit access code";
  codeLabel.htmlFor = "edit-player-code";

  const codeInput = document.createElement("input");
  codeInput.id = "edit-player-code";
  codeInput.type = "password";
  codeInput.inputMode = "numeric";
  codeInput.pattern = "[0-9]{4}";
  codeInput.maxLength = 4;
  codeInput.placeholder = "Leave blank to keep current code";
  codeInput.autocomplete = "new-password";

  const save = document.createElement("button");
  save.type = "submit";
  save.className = "primary-button";
  save.textContent = "Save Changes";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "quiet-button";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", closePlayerEditor);

  const message = document.createElement("p");
  message.id = "edit-player-message";
  message.className = "message";

  editor.append(
    heading,
    nameLabel,
    nameInput,
    codeLabel,
    codeInput,
    save,
    cancel,
    message
  );

  editor.addEventListener("submit", savePlayerChanges);

  return editor;
}

function closePlayerEditor() {
  editingPlayerId = null;

  const editor = $("#edit-player-form");
  if (editor) {
    editor.reset();
    editor.classList.add("hidden");
    $("#edit-player-message").textContent = "";
  }
}

async function savePlayerChanges(event) {
  event.preventDefault();

  const button = event.target.querySelector('button[type="submit"]');
  const message = $("#edit-player-message");

  const name = $("#edit-player-name").value.trim();
  const code = $("#edit-player-code").value.trim();

  message.textContent = "";
  button.disabled = true;

  try {
    if (!editingPlayerId) {
      throw new Error("No player selected for editing.");
    }

    if (!name) {
      throw new Error("Enter a player name.");
    }

    if (code && !/^\d{4}$/.test(code)) {
      throw new Error("The new access code must contain exactly 4 digits.");
    }

    await api("/api/admin/players", {
      method: "PUT",
      body: JSON.stringify({
        id: editingPlayerId,
        name,
        code
      })
    });

    closePlayerEditor();

    $("#add-player-message").textContent =
      "Player details updated successfully.";
    $("#add-player-message").className = "message success";

    await loadPlayers();

  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function loadPlayers() {
  const list = $("#player-list");
  list.textContent = "Loading players…";

  try {
    const { players } = await api("/api/admin/players");

    list.innerHTML = "";

    if (!players.length) {
      list.textContent = "No players have been added yet.";
      return;
    }

    players.forEach(player => {
      const row = document.createElement("div");
      row.className = "player-row";
      row.style.flexWrap = "wrap";
      row.style.gap = "10px";

      const details = document.createElement("div");
      details.style.flex = "1";
      details.style.minWidth = "140px";

      const name = document.createElement("strong");
      name.textContent = player.name;

      const status = document.createElement("span");
      status.className = player.active
        ? "status-active"
        : "status-inactive";
      status.textContent = player.active ? "Active" : "Inactive";

      details.append(name, document.createTextNode(" "), status);

      const edit = makeActionButton(
        "Edit",
        "quiet-button",
        () => {
          editingPlayerId = player.id;

          $("#edit-player-name").value = player.name;
          $("#edit-player-code").value = "";
          $("#edit-player-message").textContent = "";

          $("#edit-player-form").classList.remove("hidden");
          $("#edit-player-form").scrollIntoView({
            behavior: "smooth",
            block: "center"
          });

          $("#edit-player-name").focus();
        }
      );

      row.append(details, edit);

     
      if (player.active) {
        const deactivate = makeActionButton(
          "Delete",
          "quiet-button",
          async () => {
            const confirmed = confirm(
              `Deactivate ${player.name}?\n\n` +
              "This will prevent the player from logging in. " +
              "Historical predictions and records will be retained."
            );

            if (!confirmed) return;

            deactivate.disabled = true;

            try {
              await api("/api/admin/players", {
                method: "DELETE",
                body: JSON.stringify({ id: player.id })
              });

              closePlayerEditor();
              await loadPlayers();

              $("#add-player-message").textContent =
                `${player.name} has been deactivated.`;
              $("#add-player-message").className = "message success";

            } catch (error) {
              alert(error.message);
              deactivate.disabled = false;
            }
          }
        );

        row.append(deactivate);

      } else {
        const reactivate = makeActionButton(
          "Reactivate",
          "primary-button",
          async () => {
            if (!confirm(`Reactivate ${player.name}?`)) return;

            reactivate.disabled = true;

            try {
              await api("/api/admin/players", {
                method: "PUT",
                body: JSON.stringify({
                  id: player.id,
                  active: true
                })
              });

              await loadPlayers();

              $("#add-player-message").textContent =
                `${player.name} has been reactivated successfully.`;
              $("#add-player-message").className = "message success";

            } catch (error) {
              alert(error.message);
              reactivate.disabled = false;
            }
          }
        );

        row.append(reactivate);
      }
      list.append(row);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}


// --------------------------------------------------
// PREDICTIONS - PLAYER AND MATCH SELECTION
// --------------------------------------------------

let scoringData = null;
let scoringSquads = [];
let selectedScoringFixture = null;
let predictionEditing = false;

async function loadScoringPlayers() {
  const select = $("#scoring-player-select");
  const fixtureSelect = $("#scoring-fixture-select");
  const list = $("#scoring-fixtures-list");
  const message = $("#player-scoring-message");

  select.innerHTML = '<option value="">Loading players...</option>';
  fixtureSelect.innerHTML = '<option value="">Select match</option>';
  fixtureSelect.disabled = true;

  list.innerHTML =
    '<p class="muted">Select a player and match to view predictions.</p>';

  $("#prediction-edit-actions").classList.add("hidden");
  message.textContent = "";
  scoringData = null;
  selectedScoringFixture = null;
  predictionEditing = false;

  try {
    const { players } = await api("/api/admin/players");

    select.innerHTML = '<option value="">Select player</option>';

    [...players]
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach(player => {
        const option = document.createElement("option");
        option.value = player.id;
        option.textContent = player.active
          ? player.name
          : `${player.name} (Inactive)`;
        select.append(option);
      });

  } catch (error) {
    select.innerHTML = '<option value="">Unable to load players</option>';
    message.textContent = error.message;
  }
}

function getCompletedScoringFixtures() {
  if (!scoringData) return [];

  return scoringData.fixtures
    .filter(fixture =>
      fixture.status === "Completed" &&
      fixture.winningTeam &&
      fixture.manOfTheMatch &&
      fixture.innings1 &&
      fixture.innings1.runs !== null &&
      fixture.innings1.runs !== undefined
    )
    .sort((a, b) =>
      Number(a.matchNumber) - Number(b.matchNumber)
    );
}

function getViewablePredictionFixtures() {
  if (!scoringData) return [];

  return scoringData.fixtures
    .filter(fixture =>
      fixture.status === "Scheduled" ||
      fixture.status === "Completed"
    )
    .sort((a, b) =>
      Number(a.matchNumber) - Number(b.matchNumber)
    );
}

async function loadPlayerScoringData(playerId) {
  const fixtureSelect = $("#scoring-fixture-select");
  const list = $("#scoring-fixtures-list");
  const message = $("#player-scoring-message");

  scoringData = null;
  selectedScoringFixture = null;
  predictionEditing = false;

  fixtureSelect.innerHTML = '<option value="">Loading matches...</option>';
  fixtureSelect.disabled = true;

  $("#prediction-edit-actions").classList.add("hidden");

  list.innerHTML =
    '<p class="muted">Loading completed matches...</p>';

  message.textContent = "";
  message.className = "message";

  if (!playerId) {
    fixtureSelect.innerHTML = '<option value="">Select match</option>';
    list.innerHTML =
      '<p class="muted">Select a player and match to view predictions.</p>';
    return;
  }

  try {
    scoringData = await api("/api/admin/scoring");
    const fixtureSettings = await api("/api/admin/fixture-settings");
    scoringSquads = fixtureSettings.squads || [];

    const viewable = getViewablePredictionFixtures();

    fixtureSelect.innerHTML = '<option value="">Select match</option>';

    viewable.slice().reverse().forEach(fixture => {
      const option = document.createElement("option");
      option.value = fixture.id;
      option.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

      fixtureSelect.append(option);
    });

    fixtureSelect.disabled = false;

    if (!viewable.length) {
      list.innerHTML =
        '<p class="muted">No Scheduled or Completed matches found.</p>';
    } else {
      list.innerHTML =
        '<p class="muted">Select a match to view this player’s predictions.</p>';
    }

  } catch (error) {
    scoringData = null;
    fixtureSelect.innerHTML = '<option value="">Unable to load matches</option>';
    list.textContent = error.message;
    message.textContent = error.message;
  }
}

// --------------------------------------------------
// PREDICTIONS - DISPLAY SELECTED MATCH
// --------------------------------------------------

function createPredictionField(labelText, type, value, attribute) {
  const wrapper = document.createElement("div");
  wrapper.style.marginBottom = "12px";

  const label = document.createElement("label");
  label.textContent = labelText;

  const input = document.createElement("input");
  input.type = type;
  input.dataset.predictionField = attribute;
  input.value = value ?? "";
  input.disabled = true;

  if (type === "number") {
    input.step = "1";
    input.min = "0";
  }

  wrapper.append(label, input);
  return wrapper;
}

function createPredictionSelect(labelText, options, selected, attribute) {
  const wrapper = document.createElement("div");
  wrapper.style.marginBottom = "12px";

  const label = document.createElement("label");
  label.textContent = labelText;

  const select = document.createElement("select");
  select.dataset.predictionField = attribute;
  select.disabled = true;

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "No prediction";
  select.append(placeholder);

  options.forEach(value => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  });

  select.value = selected || "";

  wrapper.append(label, select);
  return wrapper;
}

function getSelectedPlayerPrediction(fixtureId, playerId) {
  return scoringData.predictions.find(item =>
    item.matchId === fixtureId &&
    item.playerId === playerId
  ) || {};
}

function getSelectedPlayerScore(fixtureId, playerId) {
  return scoringData.scores.find(item =>
    item.matchId === fixtureId &&
    item.playerId === playerId
  ) || {};
}

function renderSelectedPrediction() {
  const list = $("#scoring-fixtures-list");
  const playerId = $("#scoring-player-select").value;
  const fixtureId = $("#scoring-fixture-select").value;

  list.innerHTML = "";
  $("#prediction-edit-actions").classList.add("hidden");

  predictionEditing = false;
  selectedScoringFixture = null;

  if (!playerId || !fixtureId || !scoringData) {
    list.innerHTML =
      '<p class="muted">Select a player and match to view predictions.</p>';
    return;
  }

  const fixture = scoringData.fixtures.find(item =>
    item.id === fixtureId
  );

  if (!fixture) {
    list.textContent = "Selected match could not be found.";
    return;
  }

  selectedScoringFixture = fixture;

  const canEditAndScore =
  fixture.status === "Completed" &&
  !!fixture.winningTeam &&
  !!fixture.manOfTheMatch &&
  fixture.innings1 &&
  fixture.innings1.runs !== null &&
  fixture.innings1.runs !== undefined;

  const prediction = getSelectedPlayerPrediction(fixtureId, playerId);
  const score = getSelectedPlayerScore(fixtureId, playerId);

  const isPlayoffMatch =
    Number(fixture.matchNumber) >= 71 &&
    Number(fixture.matchNumber) <= 74;

  const card = document.createElement("div");
  card.className = "admin-form scoring-fixture-card";
  card.style.marginTop = "20px";

  const heading = document.createElement("h3");
  heading.textContent =
    `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

  const result = document.createElement("p");
  result.className = "muted";

if (canEditAndScore) {
  result.textContent =
    `Actual Winner: ${fixture.winningTeam} · ` +
    `Actual MOM: ${fixture.manOfTheMatch} · ` +
    `1st Innings Score: ${fixture.innings1.runs}`;
} else {
  result.textContent =
    `Match status: ${fixture.status} — results are not available yet.`;
}

  const predictionHeading = document.createElement("h4");
  predictionHeading.textContent = "Player Predictions";

  const winner = createPredictionSelect(
    "Predicted Winner",
    [fixture.team1, fixture.team2],
    prediction.winner,
    "winner"
  );

  const momNames = scoringSquads
  .filter(player =>
    player.team === fixture.team1 ||
    player.team === fixture.team2
  )
  .map(player => player.name);

const uniqueMomNames = [...new Set(momNames)];

if (
  prediction.mom &&
  !uniqueMomNames.includes(prediction.mom)
) {
  uniqueMomNames.push(prediction.mom);
}

const mom = createPredictionSelect(
  "Predicted Man of the Match",
  uniqueMomNames,
  prediction.mom || "",
  "mom"
);

  const predictedScore = createPredictionField(
    "Predicted 1st Innings Score",
    "number",
    prediction.score,
    "score"
  );

  const fields = [winner, mom, predictedScore];

  if (isPlayoffMatch) {
    const impactPlayerNames = scoringSquads
  .filter(player =>
    player.team === fixture.team1 ||
    player.team === fixture.team2
  )
  .map(player => player.name);

const uniqueImpactPlayerNames = [...new Set(impactPlayerNames)];

if (
  prediction.impactPlayer &&
  !uniqueImpactPlayerNames.includes(prediction.impactPlayer)
) {
  uniqueImpactPlayerNames.push(prediction.impactPlayer);
}

const impactPlayer = createPredictionSelect(
  "Predicted Impact Player",
  uniqueImpactPlayerNames,
  prediction.impactPlayer || "",
  "impactPlayer"
);

    fields.push(impactPlayer);
  }

  const powerplay = document.createElement("p");
  powerplay.textContent =
    `Powerplay: ${prediction.powerplay === true ? "Used" : "Not used"}`;

  const pointsHeading = document.createElement("h4");
  pointsHeading.textContent = "Calculated Points";

  const points = document.createElement("div");

  [
    ["Winner", "winnerPoints"],
    ["MOM", "momPoints"],
    ["First Innings Score", "scorePoints"],
    ["Impact Player Correct", "impactPlayerPoints"],
    ["Impact Player 50+ Runs", "impactPlayerRunsPoints"],
    ["Impact Player 3+ Wickets", "impactPlayerWicketsPoints"],
    ["Impact Player also MOM", "impactPlayerMomPoints"],
    ["Perfect Prediction Bonus", "bonusPoints"]
  ].forEach(([label, key]) => {
    const row = document.createElement("p");
    row.textContent = `${label}: ${score[key] ?? 0}`;
    points.append(row);
  });

  const multiplier = document.createElement("p");
  multiplier.textContent =
    `Powerplay multiplier: ${score.multiplier ?? 1}x`;

  const total = document.createElement("h3");
  total.textContent = `Total Points: ${score.totalPoints ?? 0}`;

  card.append(
    heading,
    result,
    predictionHeading,
    ...fields,
    powerplay,
    pointsHeading,
    points,
    multiplier,
    total
  );

list.append(card);

if (canEditAndScore) {
  $("#prediction-edit-actions").classList.remove("hidden");
  $("#edit-player-predictions").disabled = false;
  $("#calculate-player-score").disabled = true;
} else {
  $("#prediction-edit-actions").classList.add("hidden");
}
}

// --------------------------------------------------
// PREDICTIONS - EDIT AND CALCULATE SCORE
// --------------------------------------------------

$("#scoring-player-select").addEventListener("change", event => {
  loadPlayerScoringData(event.target.value);
});

$("#scoring-fixture-select").addEventListener("change", () => {
  renderSelectedPrediction();
});

$("#edit-player-predictions").addEventListener("click", () => {
  if (!selectedScoringFixture) return;

  predictionEditing = true;

  document.querySelectorAll("[data-prediction-field]").forEach(field => {
    field.disabled = false;
  });

  $("#edit-player-predictions").disabled = true;
  $("#calculate-player-score").disabled = false;

  $("#player-scoring-message").textContent =
    "Edit the predictions, then click Calculate Score.";
  $("#player-scoring-message").className = "message";
});

$("#calculate-player-score").addEventListener("click", async () => {
  const playerId = $("#scoring-player-select").value;
  const fixture = selectedScoringFixture;
  const button = $("#calculate-player-score");
  const message = $("#player-scoring-message");

  message.textContent = "";
  message.className = "message";

  if (!playerId || !fixture) {
    message.textContent = "Select a player and match first.";
    return;
  }

  if (!predictionEditing) {
    message.textContent = "Click Edit before changing predictions.";
    return;
  }

  const getValue = field => {
    const input = document.querySelector(
      `[data-prediction-field="${field}"]`
    );

    return input ? input.value.trim() : "";
  };

  const prediction = {
    winner: getValue("winner"),
    mom: getValue("mom"),
    score: getValue("score"),
    impactPlayer: getValue("impactPlayer")
  };

  if (
    prediction.score !== "" &&
    (!Number.isFinite(Number(prediction.score)) ||
      Number(prediction.score) < 0)
  ) {
    message.textContent = "Enter a valid first innings score.";
    return;
  }

  button.disabled = true;
  message.textContent = "Saving predictions and calculating score...";

  try {
    await api("/api/admin/scoring", {
      method: "POST",
      body: JSON.stringify({
        playerId,
        matchId: fixture.id,
        prediction
      })
    });

    scoringData = await api("/api/admin/scoring");

    predictionEditing = false;
    renderSelectedPrediction();

    message.textContent =
      "Predictions saved and score calculated successfully.";
    message.className = "message success";

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";
  } finally {
    button.disabled = false;
  }
});


 // --------------------------------------------------
 // STANDINGS - LOAD AND CALCULATE
 // --------------------------------------------------

let standingsData = null;

async function loadStandings() {
  const content = $("#standings-content");
  const fixtureSelect = $("#standings-fixture-select");

  content.textContent = "Loading standings...";

  try {
    standingsData = await api("/api/admin/scoring");

    const completed = standingsData.fixtures
      .filter(fixture => fixture.status === "Completed")
      .sort((a, b) =>
        Number(a.matchNumber) - Number(b.matchNumber)
      );

    fixtureSelect.innerHTML =
      '<option value="">Latest completed fixture</option>';

    completed.slice().reverse().forEach(fixture => {
      const option = document.createElement("option");
      option.value = fixture.id;
      option.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;
      fixtureSelect.append(option);
    });

    fixtureSelect.value = "";
    renderStandings();

  } catch (error) {
    standingsData = null;
    content.textContent =
      `Unable to load standings: ${error.message}`;
  }
}

function renderStandings() {
  const content = $("#standings-content");

  if (!standingsData) return;

  const completed = standingsData.fixtures
    .filter(fixture => fixture.status === "Completed")
    .sort((a, b) =>
      Number(a.matchNumber) - Number(b.matchNumber)
    );

  const selectedFixtureId = $("#standings-fixture-select").value;

  let includedFixtures = completed;

  if (selectedFixtureId) {
    const selectedIndex = completed.findIndex(
      fixture => fixture.id === selectedFixtureId
    );

    includedFixtures = selectedIndex === -1
      ? []
      : completed.slice(0, selectedIndex + 1);
  }

  const includedFixtureIds = new Set(
    includedFixtures.map(fixture => fixture.id)
  );

  const rows = standingsData.players.map(player => {
    const playerScores = standingsData.scores.filter(score =>
      score.playerId === player.id &&
      includedFixtureIds.has(score.matchId)
    );

const powerplaysUsed = standingsData.predictions.filter(prediction =>
  prediction.playerId === player.id &&
  includedFixtureIds.has(prediction.matchId) &&
  prediction.powerplay === true
).length;
    
    const totalPoints = playerScores.reduce(
      (sum, score) => sum + Number(score.totalPoints || 0),
      0
    );

    const bingo = playerScores.filter(
      score => score.exactScore === true
    ).length;

    const mom = playerScores.filter(
      score => score.momCorrect === true
    ).length;

    const wins = playerScores.filter(
      score => score.winnerCorrect === true
    ).length;

    return {
      name: player.name,
      active: player.active,
      totalPoints,
      bingo,
      mom,
      wins,
      powerplaysUsed
    };
  });

  rows.sort((a, b) =>
    b.totalPoints - a.totalPoints ||
    b.bingo - a.bingo ||
    b.mom - a.mom ||
    b.wins - a.wins ||
    a.name.localeCompare(b.name)
  );

  content.innerHTML = "";

  if (!includedFixtures.length) {
    content.textContent =
      "No completed fixtures found for this selection.";
    return;
  }

  const heading = document.createElement("p");
  heading.className = "muted";
  heading.textContent =
    `Standings after Match ${
      includedFixtures[includedFixtures.length - 1].matchNumber
    }`;
  content.append(heading);

  const table = document.createElement("table");
  table.className = "standings-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");

  ["Rank", "Player", "Points", "Bingo", "MOM", "Wins", "PP"]
    .forEach(label => {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.append(th);
    });

  thead.append(headerRow);

  const tbody = document.createElement("tbody");

  rows.forEach((player, index) => {
    const row = document.createElement("tr");

    const values = [
      index + 1,
      player.active
        ? player.name
        : `${player.name} (Inactive)`,
      player.totalPoints,
      player.bingo,
      player.mom,
      player.wins,
      player.powerplaysUsed
    ];

    values.forEach((value, columnIndex) => {
      const cell = document.createElement("td");
      cell.textContent = value;

      if (columnIndex === 0) {
        cell.style.fontWeight = "bold";
      }

      row.append(cell);
    });

    tbody.append(row);
  });

  table.append(thead, tbody);
  content.append(table);
}

$("#standings-fixture-select").addEventListener("change", () => {
  renderStandings();
});

// COPY ADMIN STANDINGS AS IMAGE
$("#copy-admin-standings-image")
  .addEventListener("click", async function () {
    const button = this;
    const content = $("#standings-content");

    if (!content || !content.querySelector("table")) {
      alert("Standings are not available yet.");
      return;
    }

    if (!window.html2canvas) {
      alert("Image capture library is not available.");
      return;
    }

    if (!navigator.clipboard || !window.ClipboardItem) {
      alert("Your browser does not support copying images to the clipboard.");
      return;
    }

    const originalText = button.textContent;
    button.textContent = "Copying...";
    button.disabled = true;

    try {
      const canvas = await window.html2canvas(content, {
        backgroundColor: "#ffffff",
        scale: 2
      });

      const blob = await new Promise(resolve =>
        canvas.toBlob(resolve, "image/png")
      );

      if (!blob) {
        throw new Error("Unable to create the image.");
      }

      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob })
      ]);

      button.textContent = "Copied!";

    } catch (error) {
      console.error("Copy Admin Standings image error:", error);
      alert("Unable to copy the standings image. Please try again.");
      button.textContent = originalText;

    } finally {
      button.disabled = false;

      if (button.textContent === "Copying...") {
        button.textContent = originalText;
      }

      if (button.textContent === "Copied!") {
        setTimeout(() => {
          button.textContent = originalText;
        }, 2000);
      }
    }
  });

// Create the edit form dynamically without changing Admin HTML.
const playerEditor = createPlayerEditor();
$("#player-list").parentElement.insertBefore(
  playerEditor,
  $("#player-list")
);


// --------------------------------------------------
// ADMIN LOGIN
// --------------------------------------------------

$("#admin-login-form").addEventListener("submit", async event => {
  event.preventDefault();
  $("#admin-login-message").textContent = "";

  const button = $("#admin-login-button");
  button.disabled = true;

  try {
    await signInWithEmailAndPassword(
      auth,
      $("#admin-email").value.trim(),
      $("#admin-password").value
    );

    const token = await auth.currentUser.getIdTokenResult(true);

    if (token.claims.admin !== true && token.claims.role !== "admin") {
      throw new Error("This account is not authorized as a UFL administrator.");
    }

     showAdmin(true);
    await loadPlayers();

    document.querySelector('[data-tab="fixtures"]').click();
  } catch (error) {
    await signOut(auth);
    $("#admin-login-message").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// --------------------------------------------------
// ADD PLAYER
// --------------------------------------------------

// Keep the message visible even when the form is closed.
$("#add-player-form").after($("#add-player-message"));

// Open Add Player form
$("#toggle-add-player").addEventListener("click", () => {
  $("#add-player-form").classList.remove("hidden");
  $("#add-player-message").textContent = "";
  $("#add-player-message").className = "message";

  $("#add-player-form").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  $("#new-player-name").focus();
});

// Cancel Add Player
$("#cancel-add-player").addEventListener("click", () => {
  $("#add-player-form").reset();
  $("#add-player-form").classList.add("hidden");

  $("#add-player-message").textContent = "";
  $("#add-player-message").className = "message";
});

// Submit Add Player form
$("#add-player-form").addEventListener("submit", async event => {
  event.preventDefault();

  const message = $("#add-player-message");
  const button = $("#add-player-button");

  message.textContent = "";
  message.className = "message";
  button.disabled = true;

  try {
    const name = $("#new-player-name").value.trim();
    const code = $("#new-player-code").value.trim();

    await api("/api/admin/players", {
      method: "POST",
      body: JSON.stringify({ name, code })
    });

    event.target.reset();

    message.textContent = `${name} was added successfully.`;
    message.className = "message success";

    await loadPlayers();

    // Close the form after successful addition.
    $("#add-player-form").classList.add("hidden");

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";

  } finally {
    button.disabled = false;
  }
});

// Refresh player list
$("#refresh-players").addEventListener("click", loadPlayers);

// --------------------------------------------------
// FIXTURE SETTINGS DATA
// --------------------------------------------------

let settings = {
  teams: [],
  venues: [],
  squads: []
};

let fixtures = [];

const settingEditors = {
  teams: {
    form: "#team-settings-form",
    input: "#team-name-input",
    list: "#team-settings-list",
    message: "#team-settings-message",
    save: "#save-team-button",
    cancel: "#cancel-team-edit",
    addButton: "#toggle-add-team",
    label: "Team",
    addLabel: "Add Team"
  },
  venues: {
    form: "#venue-settings-form",
    input: "#venue-name-input",
    list: "#venue-settings-list",
    message: "#venue-settings-message",
    save: "#save-venue-button",
    cancel: "#cancel-venue-edit",
    addButton: "#toggle-add-venue",
    label: "Venue",
    addLabel: "Add Venue"
  },
 
};

const editing = {
  teams: null,
  venues: null,
  squads: null
};

function settingValue(item) {
  return item.name;
}

function option(select, value, label) {
  const el = document.createElement("option");
  el.value = value;
  el.textContent = label;
  select.append(el);
}

function fillSelect(selector, items, placeholder, valueFn, labelFn) {
  const select = $(selector);
  if (!select) return;

  const previous = select.value;
  select.innerHTML = "";
  option(select, "", placeholder);

  items.forEach(item => {
    option(select, valueFn(item), labelFn(item));
  });

  if (items.some(item => valueFn(item) === previous)) {
    select.value = previous;
  }
}

async function loadSettings() {
  try {
    settings = await api("/api/admin/fixture-settings");

    settings.teams ||= [];
    settings.venues ||= [];
    settings.squads ||= [];

    renderSettings();
    populateFixtureSettings();
  } catch (error) {
    console.error("Unable to load fixture settings:", error);
    const list = $("#team-settings-list");
    if (list) list.textContent = error.message;
  }
}

// --------------------------------------------------
// FIXTURE SETTINGS - RENDERING
// --------------------------------------------------

function makeActionButton(label, className, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className || "quiet-button";
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function renderSimpleSettings(type) {
  const config = settingEditors[type];
  const list = $(config.list);
  if (!list) return;

  list.innerHTML = "";

  const items = settings[type];

  if (!items.length) {
    list.textContent = `No ${config.label.toLowerCase()} entries have been added yet.`;
    return;
  }

  items.forEach(item => {
    const row = document.createElement("div");
    row.className = "player-row";
    row.style.flexWrap = "wrap";
    row.style.gap = "10px";

    const name = document.createElement("strong");
    name.textContent = settingValue(item, type);
    name.style.flex = "1";

   const edit = makeActionButton("Edit", "quiet-button", () => {
  editing[type] = item.id;

  $(config.input).value = settingValue(item, type);
  $(config.save).textContent = "Update";
  $(config.cancel).classList.remove("hidden");
  $(config.message).textContent = "";
  $(config.message).className = "message";

  $(config.form).classList.remove("hidden");
  $(config.form).scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  $(config.input).focus();
});
    
    const remove = makeActionButton("Delete", "quiet-button", async () => {
      if (!confirm(`Delete this ${config.label.toLowerCase()}?`)) return;

      try {
        await api("/api/admin/fixture-settings", {
          method: "DELETE",
          body: JSON.stringify({ type, id: item.id })
        });

        editing[type] = null;
        await loadSettings();
      } catch (error) {
        $(config.message).textContent = error.message;
      }
    });

    row.append(name, edit, remove);
    list.append(row);
  });
}

function renderSquads() {
  const list = $("#squad-settings-list");
  if (!list) return;

  list.innerHTML = "";

  const selectedTeam = $("#squad-team-select").value;
  const members = settings.squads.filter(player => player.team === selectedTeam);

  if (!selectedTeam) {
    list.textContent = "Select a team to view its squad.";
    return;
  }

  if (!members.length) {
    list.textContent = "No squad members have been added for this team.";
    return;
  }

  members.forEach(player => {
    const row = document.createElement("div");
    row.className = "player-row";
    row.style.flexWrap = "wrap";
    row.style.gap = "10px";

    const name = document.createElement("strong");
    name.textContent = player.name;
    name.style.flex = "1";

   const edit = makeActionButton("Edit", "quiet-button", () => {
  editing.squads = player.id;

  $("#squad-player-name").value = player.name;
  $("#save-squad-button").textContent = "Update";
  $("#cancel-squad-edit").classList.remove("hidden");

  $("#squad-settings-message").textContent = "";
  $("#squad-settings-message").className = "message";

  $("#squad-settings-form").classList.remove("hidden");
  $("#squad-settings-form").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  $("#squad-player-name").focus();
});

    const remove = makeActionButton("Delete", "quiet-button", async () => {
      if (!confirm(`Remove ${player.name} from this squad?`)) return;

      try {
        await api("/api/admin/fixture-settings", {
          method: "DELETE",
          body: JSON.stringify({ type: "squads", id: player.id })
        });

        editing.squads = null;
        await loadSettings();
      } catch (error) {
        $("#squad-settings-message").textContent = error.message;
      }
    });

    row.append(name, edit, remove);
    list.append(row);
  });
}

function renderSettings() {
  renderSimpleSettings("teams");
  renderSimpleSettings("venues");

  fillSelect(
    "#squad-team-select",
    settings.teams,
    "Select team",
    team => team.name,
    team => team.name
  );

  renderSquads();
}

// --------------------------------------------------
// FIXTURE SETTINGS - ADD / EDIT
// --------------------------------------------------

Object.entries(settingEditors).forEach(([type, config]) => {

  // Open Add form
  $(config.addButton).addEventListener("click", () => {
    editing[type] = null;

    $(config.form).reset();
 $(config.save).textContent = config.addLabel;
$(config.cancel).classList.remove("hidden");

    $(config.message).textContent = "";
    $(config.message).className = "message";

    $(config.form).classList.remove("hidden");
    $(config.form).scrollIntoView({
      behavior: "smooth",
      block: "center"
    });

    $(config.input).focus();
  });

  // Save or update
  $(config.form).addEventListener("submit", async event => {
    event.preventDefault();

    const message = $(config.message);
    const button = $(config.save);
    const value = $(config.input).value.trim();

    message.textContent = "";
    message.className = "message";
    button.disabled = true;

    try {
      if (!value) {
        throw new Error(`Enter a ${config.label.toLowerCase()}.`);
      }

      await api("/api/admin/fixture-settings", {
        method: editing[type] ? "PUT" : "POST",
        body: JSON.stringify({
          type,
          id: editing[type],
          value
        })
      });

      editing[type] = null;
      $(config.form).reset();
      $(config.form).classList.add("hidden");

      button.textContent = config.addLabel;
      $(config.cancel).classList.add("hidden");

      message.textContent = `${config.label} saved successfully.`;
      message.className = "message success";

      await loadSettings();

    } catch (error) {
      message.textContent = error.message;
      message.className = "message";
    } finally {
      button.disabled = false;
    }
  });

  // Cancel Add or Edit
  $(config.cancel).addEventListener("click", () => {
    editing[type] = null;

    $(config.form).reset();
    $(config.form).classList.add("hidden");

    $(config.save).textContent = config.addLabel;
    $(config.cancel).classList.add("hidden");

    $(config.message).textContent = "";
    $(config.message).className = "message";
  });

});

// --------------------------------------------------
// TEAM SQUAD - ADD / EDIT
// --------------------------------------------------

// Open Add Player form
$("#toggle-add-squad-player").addEventListener("click", () => {
  const team = $("#squad-team-select").value;
  const message = $("#squad-settings-message");

  if (!team) {
    message.textContent = "Select a team first.";
    message.className = "message";
    return;
  }

  editing.squads = null;

  $("#squad-settings-form").reset();
$("#save-squad-button").textContent = "Add Player";
$("#cancel-squad-edit").classList.remove("hidden");

  message.textContent = "";
  message.className = "message";

  $("#squad-settings-form").classList.remove("hidden");
  $("#squad-settings-form").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  $("#squad-player-name").focus();
});

// Changing team closes and resets the form
$("#squad-team-select").addEventListener("change", () => {
  editing.squads = null;

  $("#squad-settings-form").reset();
  $("#squad-settings-form").classList.add("hidden");

  $("#save-squad-button").textContent = "Add Player";
  $("#cancel-squad-edit").classList.add("hidden");

  $("#squad-settings-message").textContent = "";
  $("#squad-settings-message").className = "message";

  renderSquads();
});

// Save or update squad member
$("#squad-settings-form").addEventListener("submit", async event => {
  event.preventDefault();

  const message = $("#squad-settings-message");
  const button = $("#save-squad-button");
  const team = $("#squad-team-select").value;
  const name = $("#squad-player-name").value.trim();

  message.textContent = "";
  message.className = "message";
  button.disabled = true;

  try {
    if (!team) throw new Error("Select a team first.");
    if (!name) throw new Error("Enter a player name.");

    await api("/api/admin/fixture-settings", {
      method: editing.squads ? "PUT" : "POST",
      body: JSON.stringify({
        type: "squads",
        id: editing.squads,
        value: name,
        team
      })
    });

    editing.squads = null;

    $("#squad-settings-form").reset();
    $("#squad-settings-form").classList.add("hidden");

    button.textContent = "Add Player";
    $("#cancel-squad-edit").classList.add("hidden");

    message.textContent = "Squad member saved successfully.";
    message.className = "message success";

    await loadSettings();

    $("#squad-team-select").value = team;
    renderSquads();

  } catch (error) {
    message.textContent = error.message;
    message.className = "message";
  } finally {
    button.disabled = false;
  }
});

// Cancel Add or Edit
$("#cancel-squad-edit").addEventListener("click", () => {
  editing.squads = null;

  $("#squad-settings-form").reset();
  $("#squad-settings-form").classList.add("hidden");

  $("#save-squad-button").textContent = "Add Player";
  $("#cancel-squad-edit").classList.add("hidden");

  $("#squad-settings-message").textContent = "";
  $("#squad-settings-message").className = "message";
});

// --------------------------------------------------
// FIXTURE SUB-TAB NAVIGATION
// --------------------------------------------------

document.querySelectorAll("[data-fixture-tab]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-fixture-tab]").forEach(tab =>
      tab.classList.toggle("active", tab === button)
    );

    document.querySelectorAll(".fixture-tab-panel").forEach(panel => {
      panel.classList.toggle(
        "hidden",
        panel.id !== `fixture-tab-${button.dataset.fixtureTab}`
      );
    });

    if (button.dataset.fixtureTab === "squads") renderSquads();
  });
});

// --------------------------------------------------
// FIXTURE DROPDOWNS
// --------------------------------------------------

function populateFixtureSettings() {
  fillSelect(
    "#match-team1",
    settings.teams,
    "Select Team 1",
    team => team.name,
    team => team.name
  );

  fillSelect(
    "#match-team2",
    settings.teams,
    "Select Team 2",
    team => team.name,
    team => team.name
  );

  fillSelect(
    "#match-venue",
    settings.venues,
    "Select venue",
    venue => venue.name,
    venue => venue.name
  );

  fillSelect(
    "#squad-team-select",
    settings.teams,
    "Select team",
    team => team.name,
    team => team.name
  );

  populateTeamOptions();
  populateManOfMatchOptions();
}

function populateTeamOptions() {
  const teams = [
    $("#match-team1").value,
    $("#match-team2").value
  ].filter(Boolean);

 ["#winning-team"].forEach(selector => {
    const select = $(selector);
    if (!select) return;

    const previous = select.value;
    const placeholder = selector === "#winning-team"
      ? "Not entered"
      : "Select team";

    select.innerHTML = "";
    option(select, "", placeholder);

    teams.forEach(team => option(select, team, team));

    if (teams.includes(previous)) select.value = previous;
  });

  populateManOfMatchOptions();
  populateImpactPlayerOptions();
}

function populateManOfMatchOptions(existingValue = "") {
  const select = $("#man-of-match");
  if (!select) return;

  const team1 = $("#match-team1").value;
  const team2 = $("#match-team2").value;

  const names = settings.squads
    .filter(player => player.team === team1 || player.team === team2)
    .map(player => player.name);

  const uniqueNames = [...new Set(names)];
  const previous = existingValue || select.value;

  select.innerHTML = "";
  option(select, "", "Select player");

  uniqueNames.forEach(name => option(select, name, name));

  // Preserve an older saved value if it is not in the current squad list.
  if (previous && !uniqueNames.includes(previous)) {
    option(select, previous, `${previous} (existing entry)`);
  }

  select.value = previous;
}

function populateImpactPlayerOptions(
  existingPlayer1 = "",
  existingPlayer2 = ""
) {
  const team1 = $("#match-team1").value;
  const team2 = $("#match-team2").value;

  const playerFields = [
    {
      selector: "#impact-player1",
      team: team1,
      existing: existingPlayer1
    },
    {
      selector: "#impact-player2",
      team: team2,
      existing: existingPlayer2
    }
  ];

  playerFields.forEach(field => {
    const select = $(field.selector);
    if (!select) return;

    const previous = field.existing || select.value;

    const names = settings.squads
      .filter(player => player.team === field.team)
      .map(player => player.name);

    select.innerHTML = "";
    option(select, "", "Select player");

    [...new Set(names)].forEach(name => {
      option(select, name, name);
    });

    // Preserve an existing saved player even if no longer in the squad.
    if (previous && !names.includes(previous)) {
      option(select, previous, `${previous} (existing entry)`);
    }

    select.value = previous;
  });
}

$("#match-team1").addEventListener("change", () => {
  populateTeamOptions();
});

$("#match-team2").addEventListener("change", () => {
  populateTeamOptions();
});

// --------------------------------------------------
// FIXTURE FORM
// --------------------------------------------------

function toggleMatchResultFields() {
  const status = $("#match-status").value.trim();

  $("#match-result-fields").hidden = status !== "Completed";
}

function toggleImpactPlayerResultFields() {
  const matchNumber = Number($("#match-number").value);

  const isPlayoffMatch =
    matchNumber >= 71 && matchNumber <= 74;

  $("#impact-player-result-fields").classList.toggle(
    "hidden",
    !isPlayoffMatch
  );
}

function showFixtureForm(fixture = null) {
  $("#fixture-form").classList.remove("hidden");
  $("#fixture-form-title").textContent = fixture ? "Edit Match" : "Add Match";
  $("#fixture-form").reset();

  populateFixtureSettings();

  $("#fixture-id").value = fixture?.id || "";
  $("#match-number").value = fixture?.matchNumber ?? "";

  $("#match-team1").value = fixture?.team1 || "";
  $("#match-team2").value = fixture?.team2 || "";

  $("#match-date").value = fixture?.date
    ? String(fixture.date).slice(0, 10)
    : "";

  $("#match-start-time").value = fixture?.startTime || "";
  $("#match-venue").value = fixture?.venue || "";
  $("#match-status").value = fixture?.status || "Planned";

  populateTeamOptions();

  $("#winning-team").value = fixture?.winningTeam || "";
  $("#innings1-runs").value = fixture?.innings1?.runs ?? "";

  populateManOfMatchOptions(fixture?.manOfTheMatch || "");

  populateImpactPlayerOptions(
  fixture?.impactPlayer1?.player || "",
  fixture?.impactPlayer2?.player || ""
);

$("#impact-player1-runs").value =
  fixture?.impactPlayer1?.runs ?? "";

$("#impact-player1-wickets").value =
  fixture?.impactPlayer1?.wickets ?? "";

$("#impact-player2-runs").value =
  fixture?.impactPlayer2?.runs ?? "";

$("#impact-player2-wickets").value =
  fixture?.impactPlayer2?.wickets ?? "";

toggleImpactPlayerResultFields();

  toggleMatchResultFields();

  $("#fixture-message").textContent = "";
  $("#fixture-form").scrollIntoView({ behavior: "smooth" });
}

$("#add-fixture-button").addEventListener("click", () => showFixtureForm());

$("#match-status").addEventListener("change", toggleMatchResultFields);

$("#match-number").addEventListener(
  "input",
  toggleImpactPlayerResultFields
);

$("#cancel-fixture-button").addEventListener("click", () => {
  $("#fixture-form").classList.add("hidden");
});

function makeCell(text) {
  const cell = document.createElement("span");
  cell.textContent = text;
  return cell;
}

// --------------------------------------------------
// LOAD FIXTURES
// --------------------------------------------------


async function loadFixtures() {
  const list = $("#fixture-list");
  list.textContent = "Loading fixtures…";

  try {
    const result = await api("/api/admin/fixtures");
    fixtures = result.fixtures || [];
    list.innerHTML = "";

    if (!fixtures.length) {
      list.textContent = "No fixtures have been added yet.";
      return;
    }

    fixtures.forEach(fixture => {
      const card = document.createElement("div");
      card.className = "player-row";
      card.style.flexWrap = "wrap";
      card.style.gap = "12px";

      const details = document.createElement("div");
      details.style.flex = "1";
      details.style.minWidth = "220px";

      const title = document.createElement("strong");
      title.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

      const info = document.createElement("p");
      info.className = "muted";

      const dateTime = [
        fixture.date || "Date not set",
        fixture.startTime || "Time not set",
        fixture.venue || "Venue not set"
      ].join(" · ");

      info.textContent = `${dateTime} · ${fixture.status}`;

      details.append(title, info);

      const edit = makeActionButton("Edit","quiet-button",() => showFixtureForm(fixture));
      const refresh = makeActionButton("Refresh", "quiet-button", () => refreshFixture(fixture));
      const lockWinnerMomPP = makeActionButton(
        fixture.lockWinnerMomPP === true
          ? "Unlock Winner/MOM/PP"
          : "Lock Winner/MOM/PP",
        "quiet-button",
        async () => {
          await updateFixtureLock(
            fixture,
            "lockWinnerMomPP",
            fixture.lockWinnerMomPP !== true
          );
        }
      );

      const lockScore = makeActionButton(
        fixture.lockScore === true
          ? "Unlock Score"
          : "Lock Score",
        "quiet-button",
        async () => {
          await updateFixtureLock(
            fixture,
            "lockScore",
            fixture.lockScore !== true
          );
        }
      );

      // Style locked buttons
if (fixture.lockWinnerMomPP === true) {
  lockWinnerMomPP.style.backgroundColor = "#222";
  lockWinnerMomPP.style.color = "#fff";
  lockWinnerMomPP.style.borderColor = "#222";
}

if (fixture.lockScore === true) {
  lockScore.style.backgroundColor = "#222";
  lockScore.style.color = "#fff";
  lockScore.style.borderColor = "#222";
}
      
      card.append(
        details,
        edit,
        refresh,
        lockWinnerMomPP,
        lockScore
      );

      list.append(card);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

async function updateFixtureLock(fixture, field, locked) {
  const labels = {
    lockWinnerMomPP: "Winner/MOM/PP predictions",
    lockScore: "1st Innings Score prediction"
  };

  try {
    await api("/api/admin/fixture-locks", {
      method: "PUT",
      body: JSON.stringify({
        id: fixture.id,
        field,
        locked
      })
    });

    await loadFixtures();
  } catch (error) {
    alert(
      `Unable to update ${labels[field]} lock: ${error.message}`
    );
  }
}

async function refreshFixture(fixture) {
  if (!confirm("Are you sure you want to reset this fixture?")) {
    return;
  }

  try {
    await api("/api/admin/fixtures", {
      method: "POST",
      body: JSON.stringify({
        action: "refresh",
        id: fixture.id
      })
    });

    alert("Fixture refreshed successfully.");
    await loadFixtures();
  } catch (error) {
    alert(error.message || "Unable to refresh fixture.");
  }
}

// --------------------------------------------------
// SAVE OR UPDATE FIXTURE
// --------------------------------------------------

$("#fixture-form").addEventListener("submit", async event => {
  event.preventDefault();

  const message = $("#fixture-message");
  const button = $("#save-fixture-button");

  button.disabled = true;
  message.textContent = "";

  try {
    const team1 = $("#match-team1").value;
    const team2 = $("#match-team2").value;
    const date = $("#match-date").value;
    const startTime = $("#match-start-time").value;
    const venue = $("#match-venue").value;

    const matchNumber = Number($("#match-number").value);
const currentFixtureId = $("#fixture-id").value;

if (
  !Number.isInteger(matchNumber) ||
  matchNumber < 1 ||
  matchNumber > 74
) {
  throw new Error("Match number must be a whole number between 1 and 74.");
}

const duplicateFixture = fixtures.find(fixture =>
  Number(fixture.matchNumber) === matchNumber &&
  fixture.id !== currentFixtureId
);

if (duplicateFixture) {
  throw new Error(
    `Match ${matchNumber} is already scheduled. Please choose another match number.`
  );
}

    if (!team1 || !team2 || team1 === team2) {
      throw new Error("Select two different teams.");
    }

    if (!date || !startTime || !venue) {
      throw new Error("Select the match date, start time and venue.");
    }

      const fixture = {
      matchNumber,
      team1,
      team2,
      date,
      startTime,
      venue,
      status: $("#match-status").value,
      winningTeam: $("#winning-team").value,
      innings1: {
        runs: $("#innings1-runs").value
      },
      manOfTheMatch: $("#man-of-match").value,

      impactPlayer1: {
        player: $("#impact-player1").value,
        runs: $("#impact-player1-runs").value,
        wickets: $("#impact-player1-wickets").value
      },

      impactPlayer2: {
        player: $("#impact-player2").value,
        runs: $("#impact-player2-runs").value,
        wickets: $("#impact-player2-wickets").value
      }
    };

    const id = $("#fixture-id").value;

    await api("/api/admin/fixtures", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify({ ...fixture, id })
    });

    message.textContent = "Match saved successfully.";
    message.className = "message success";

    $("#fixture-form").classList.add("hidden");
    await loadFixtures();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// --------------------------------------------------
// LOGOUT AND SESSION RESTORE
// --------------------------------------------------

$("#admin-logout").addEventListener("click", async () => {
  await signOut(auth);
  showAdmin(false);
});

onAuthStateChanged(auth, async user => {
  if (!user) {
    showAdmin(false);
    return;
  }

  try {
    const token = await user.getIdTokenResult(true);

    if (token.claims.admin === true || token.claims.role === "admin") {
          showAdmin(true);
      await loadPlayers();

      document.querySelector('[data-tab="fixtures"]').click();
    } else {
      await signOut(auth);
      showAdmin(false);
    }
  } catch {
    await signOut(auth);
    showAdmin(false);
  }
});
