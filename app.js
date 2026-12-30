
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
  getAuth,
  signInWithCustomToken,
  signOut,
  onAuthStateChanged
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

const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const loginForm = document.querySelector("#login-form");
const loginButton = document.querySelector("#login-button");
const loginMessage = document.querySelector("#login-message");
const playerSelect = document.querySelector("#player-name");

// PAST RESULTS ELEMENTS
const resultsMatchSelect = document.querySelector("#results-match-select");
const resultsPlayerSelect = document.querySelector("#results-player-select");
const pastResultsContent = document.querySelector("#past-results-content");

let dashboardLoaded = false;
let currentFixture = null;
let winnerLocked = true;
let momLocked = true;
let impactPlayerLocked = true;
let powerplayLocked = true;
let powerplayAvailable = true;
let powerplayRemaining = 5;
let powerplayUsedLimit = 5;

let adminWinnerMomPPLocked = false;
let adminScoreLocked = false;

function updateSavedPrediction(displayId, buttonId, value, isSaved) {
  const display = document.querySelector(`#${displayId}`);
  const button = document.querySelector(`#${buttonId}`);

  display.textContent = isSaved ? String(value) : "";
  button.textContent = isSaved ? "Change/Update" : "Submit";
}

// ALL PLAYER PREDICTIONS ELEMENTS
const allPredictionsMatchSelect = document.querySelector("#all-predictions-match-select");
const allPredictionsContent = document.querySelector("#all-predictions-content");


// ------------------------------
// LOAD ACTIVE PLAYER NAMES
// ------------------------------

async function loadActivePlayers() {
  playerSelect.disabled = true;
  playerSelect.innerHTML = "";

  const loadingOption = document.createElement("option");
  loadingOption.value = "";
  loadingOption.textContent = "Loading players...";
  playerSelect.appendChild(loadingOption);

  try {
    const response = await fetch(`${API_BASE}/api/player-list`);
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load players.");
    }

    playerSelect.innerHTML = "";

    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = "Select your name";
    playerSelect.appendChild(defaultOption);

    const players = Array.isArray(result.players)
      ? result.players
      : [];

    players.forEach(name => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      playerSelect.appendChild(option);
    });

    if (players.length === 0) {
      defaultOption.textContent = "No active players available";
      playerSelect.disabled = true;
      return;
    }

    playerSelect.disabled = false;

  } catch (error) {
    console.error("Player list loading error:", error);

    playerSelect.innerHTML = "";

    const errorOption = document.createElement("option");
    errorOption.value = "";
    errorOption.textContent = "Unable to load players";
    playerSelect.appendChild(errorOption);

    loginMessage.textContent =
      "Unable to load player names. Please refresh the page.";
  }
}

// ------------------------------
// LOGIN AND DASHBOARD VISIBILITY
// ------------------------------

function showDashboard(name) {
  loginView.classList.add("hidden");
  dashboardView.classList.remove("hidden");

  document.querySelector("#welcome-name").textContent =
    name || "Player";
}

function showLogin() {
  dashboardView.classList.add("hidden");
  loginView.classList.remove("hidden");
}


// ------------------------------
// CURRENT PLAYER STANDINGS
// ------------------------------

async function loadStandings() {
  const content = document.querySelector("#standings-content");

  content.textContent = "Loading current standings...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-standings`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load standings.");
    }

    content.innerHTML = "";

    if (!result.lastCompletedMatch || !result.standings?.length) {
      content.textContent =
        "Standings will appear here once match points are published.";
      return;
    }

    const heading = document.createElement("h4");
    heading.textContent =
      `Standings after Match ${result.lastCompletedMatch}`;
    content.appendChild(heading);

    const table = document.createElement("table");
    table.className = "standings-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    ["Rank", "Player", "Points", "Bingo", "MOM", "Wins", "PP"].forEach(label => {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    result.standings.forEach(player => {
      const row = document.createElement("tr");

      const values = [
        player.rank,
        player.active ? player.name : `${player.name} (Inactive)`,
        player.totalPoints,
        player.bingo,
        player.mom,
        player.wins,
        player.powerplayUsed ?? 0
      ];

      values.forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.appendChild(cell);
      });

      tbody.appendChild(row);
    });

    table.appendChild(tbody);
    content.appendChild(table);

  } catch (error) {
    console.error("Player standings loading error:", error);
    content.textContent = error.message;
  }
}

// ------------------------------
// DASHBOARD TAB NAVIGATION
// ------------------------------

document.querySelectorAll("[data-player-tab]").forEach(button => {
  button.addEventListener("click", async () => {
    const selectedTab = button.dataset.playerTab;

    document.querySelectorAll("[data-player-tab]").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

    document.querySelectorAll(".player-tab-panel").forEach(panel => {
      panel.classList.add("hidden");
    });

    const selectedPanel = document.querySelector(
      `#player-tab-${selectedTab}`
    );

    if (selectedPanel) {
      selectedPanel.classList.remove("hidden");
    }

    if (selectedTab === "standings" && auth.currentUser) {
  await loadStandings();
}

if (selectedTab === "season-predictions" && auth.currentUser) {
  await loadSeasonPredictions();
}
  });
});

// PREDICTIONS & RESULTS SUB-TAB NAVIGATION
document.querySelectorAll("[data-results-tab]").forEach(button => {
  button.addEventListener("click", () => {
    const selectedTab = button.dataset.resultsTab;

    document.querySelectorAll("[data-results-tab]").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

document.querySelectorAll(".results-subtab").forEach(panel => {
  panel.classList.add("hidden");
});

    const selectedPanel = document.querySelector(
      `#results-subtab-${selectedTab}`
    );

    if (selectedPanel) {
      selectedPanel.classList.remove("hidden");
    }
  });
});

// ------------------------------
// SEASON PREDICTIONS – P1 / R1
// ------------------------------

let seasonPredictionData = null;

const seasonStages = {
  p1: {
    fields: ["p1-first", "p1-second", "p1-third", "p1-fourth"],
    finalWinner: "p1-final-winner",
    button: "save-p1",
    status: "p1-status",
    details: "p1-saved-details"
  },
  r1: {
    fields: ["r1-first", "r1-second", "r1-third", "r1-fourth"],
    finalWinner: "r1-final-winner",
    button: "save-r1",
    status: "r1-status",
    details: "r1-saved-details"
  }
};

function getSeasonTopFour(stage) {
  return seasonStages[stage].fields.map(id =>
    document.querySelector(`#${id}`).value
  );
}

function getSeasonFinalWinner(stage) {
  return document.querySelector(
    `#${seasonStages[stage].finalWinner}`
  ).value;
}

function populateSeasonTeamDropdowns(teams) {
  Object.values(seasonStages).forEach(config => {
    [...config.fields, config.finalWinner].forEach(id => {
      const select = document.querySelector(`#${id}`);

      select.innerHTML = "";

      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Select team";
      select.appendChild(placeholder);

      teams.forEach(team => {
        const option = document.createElement("option");
        option.value = team;
        option.textContent = team;
        select.appendChild(option);
      });
    });
  });
}

function updateSeasonTeamUniqueness(stage) {
  const config = seasonStages[stage];
  const selects = config.fields.map(id =>
    document.querySelector(`#${id}`)
  );

  selects.forEach(select => {
    const selectedByOthers = new Set(
      selects
        .filter(other => other !== select)
        .map(other => other.value)
        .filter(Boolean)
    );

    [...select.options].forEach(option => {
      if (!option.value) return;

      option.disabled =
        selectedByOthers.has(option.value) &&
        option.value !== select.value;
    });
  });
}

function displaySavedSeasonPrediction(stage, prediction) {
  const config = seasonStages[stage];
  const container = document.querySelector(`#${config.details}`);

  container.innerHTML = "";

  if (!prediction) {
    container.textContent = "No prediction submitted yet.";
    return;
  }

  const heading = document.createElement("h4");
  heading.textContent = "Your saved prediction";
  container.appendChild(heading);

  const labels = [
    "1st Position",
    "2nd Position",
    "3rd Position",
    "4th Position"
  ];

  prediction.topFour.forEach((team, index) => {
    const line = document.createElement("p");
    line.textContent = `${labels[index]}: ${team}`;
    container.appendChild(line);
  });

  const winner = document.createElement("p");
  winner.textContent =
    `Final Winner: ${prediction.finalWinner}`;

  container.appendChild(winner);
}

function calculateProjectedSeasonPenalty() {
  const preview = document.querySelector("#r1-penalty-preview");

  if (!seasonPredictionData?.p1) {
    preview.textContent =
      "Submit your P1 prediction before preparing R1.";
    return null;
  }

  const p1 = seasonPredictionData.p1;
  const r1 = {
    topFour: getSeasonTopFour("r1"),
    finalWinner: getSeasonFinalWinner("r1")
  };

  if (
    r1.topFour.some(team => !team) ||
    !r1.finalWinner
  ) {
    preview.textContent =
      "Complete all four positions and select your Final winner to see the projected penalty.";
    return null;
  }

  const settings = seasonPredictionData.penaltySettings || {};

  const teamChangeRate = Number(settings.teamChange ?? 50);
  const shuffleRate = Number(settings.positionShuffle ?? 50);
  const finalWinnerRate = Number(settings.finalWinnerChange ?? 50);

  const p1Teams = new Set(p1.topFour);
  const r1Teams = new Set(r1.topFour);

  const teamChanges = [...p1Teams].filter(
    team => !r1Teams.has(team)
  ).length;

  const positionShuffled = p1.topFour.some((team, index) => {
    const newPosition = r1.topFour.indexOf(team);
    return newPosition !== -1 && newPosition !== index;
  });

  const finalWinnerChanged =
    p1.finalWinner !== r1.finalWinner;

  const teamChangePenalty = teamChanges * teamChangeRate;
  const positionShufflePenalty =
    positionShuffled ? shuffleRate : 0;
  const finalWinnerChangePenalty =
    finalWinnerChanged ? finalWinnerRate : 0;

  const totalPenalty =
    teamChangePenalty +
    positionShufflePenalty +
    finalWinnerChangePenalty;

  preview.innerHTML = "";

  const heading = document.createElement("strong");
  heading.textContent = "Projected R1 Revision Penalty";
  preview.appendChild(heading);

  const lines = [
    `Team changes: ${teamChanges} × ${teamChangeRate} = -${teamChangePenalty}`,
    `Position shuffle: ${positionShuffled ? `Yes = -${positionShufflePenalty}` : "No = 0"}`,
    `Final winner changed: ${finalWinnerChanged ? `Yes = -${finalWinnerChangePenalty}` : "No = 0"}`,
    `Total projected penalty: -${totalPenalty} points`
  ];

  lines.forEach(value => {
    const line = document.createElement("p");
    line.textContent = value;
    preview.appendChild(line);
  });

  return {
    teamChanges,
    teamChangePenalty,
    positionShuffled,
    positionShufflePenalty,
    finalWinnerChanged,
    finalWinnerChangePenalty,
    totalPenalty
  };
}

function updateSeasonStageControls() {
  if (!seasonPredictionData) return;

  const p1Saved = !!seasonPredictionData.p1;
  const p1Locked = seasonPredictionData.p1Locked === true;
  const r1Locked = seasonPredictionData.r1Locked === true;

  const stages = [
    {
      stage: "p1",
      saved: p1Saved,
      locked: p1Locked,
      available: true
    },
    {
      stage: "r1",
      saved: !!seasonPredictionData.r1,
      locked: r1Locked,
      available: p1Saved
    }
  ];

  stages.forEach(({ stage, saved, locked, available }) => {
    const config = seasonStages[stage];

    const controls = [
      ...config.fields,
      config.finalWinner
    ];

    controls.forEach(id => {
      document.querySelector(`#${id}`).disabled =
        locked || !available;
    });

    const button = document.querySelector(`#${config.button}`);

    button.disabled = locked || !available;
    button.textContent = locked
      ? "Locked"
      : !available
        ? "Submit P1 First"
        : saved
          ? "Change/Update"
          : `Submit ${stage.toUpperCase()} Predictions`;

    document.querySelector(`#${config.status}`).textContent =
      locked
        ? `${stage.toUpperCase()} is locked by the administrator.`
        : saved
          ? `${stage.toUpperCase()} prediction submitted. Updates are available.`
          : available
            ? `${stage.toUpperCase()} is open for submission.`
            : "Submit P1 before submitting R1.";
  });
}

async function loadSeasonPredictions() {
  const message = document.querySelector(
    "#season-predictions-message"
  );

  message.textContent = "Loading your season predictions...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?type=seasonPredictions`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.error || "Unable to load season predictions."
      );
    }

    seasonPredictionData = result;

    populateSeasonTeamDropdowns(result.teams || []);

    ["p1", "r1"].forEach(stage => {
      const prediction = result[stage];

      if (prediction) {
        seasonStages[stage].fields.forEach((id, index) => {
          document.querySelector(`#${id}`).value =
            prediction.topFour[index] || "";
        });

        document.querySelector(
          `#${seasonStages[stage].finalWinner}`
        ).value = prediction.finalWinner || "";
      }

      displaySavedSeasonPrediction(stage, prediction);
      updateSeasonTeamUniqueness(stage);
    });

    updateSeasonStageControls();
    calculateProjectedSeasonPenalty();

    message.textContent = "";

  } catch (error) {
    console.error("Season Predictions loading error:", error);
    message.textContent = error.message;
  }
}

async function saveSeasonPrediction(stage) {
  const config = seasonStages[stage];
  const button = document.querySelector(`#${config.button}`);
  const message = document.querySelector(
    "#season-predictions-message"
  );

  const topFour = getSeasonTopFour(stage);
  const finalWinner = getSeasonFinalWinner(stage);

  if (topFour.some(team => !team) || !finalWinner) {
    message.textContent =
      "Please complete all four positions and select your Final winner.";
    return;
  }

  if (new Set(topFour).size !== 4) {
    message.textContent =
      "Each finishing position must have a different team.";
    return;
  }

  let projectedPenalty = null;

  if (stage === "r1") {
    projectedPenalty = calculateProjectedSeasonPenalty();

    if (!projectedPenalty) {
      message.textContent =
        "Unable to calculate the R1 revision penalty.";
      return;
    }

    const confirmation = [
      "Confirm your R1 revised predictions?",
      "",
      `Team changes: -${projectedPenalty.teamChangePenalty}`,
      `Position shuffle: -${projectedPenalty.positionShufflePenalty}`,
      `Final winner change: -${projectedPenalty.finalWinnerChangePenalty}`,
      "",
      `Total revision penalty: -${projectedPenalty.totalPenalty} points`,
      "",
      "Select OK to confirm or Cancel to discard."
    ].join("\n");

    if (!window.confirm(confirmation)) {
      message.textContent =
        "R1 submission cancelled. Your saved prediction remains unchanged.";
      return;
    }
  } else if (!window.confirm(
    "Confirm submission of your P1 initial predictions?"
  )) {
    return;
  }

  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          type: "seasonPredictions",
          stage,
          topFour,
          finalWinner
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.error || "Unable to save season prediction."
      );
    }

    if (stage === "r1" && result.penalty) {
      const actual = result.penalty;

      message.textContent =
        `R1 saved successfully. Server-calculated revision penalty: -${actual.totalPenalty} points.`;
    } else {
      message.textContent =
        "P1 initial predictions saved successfully.";
    }

    await loadSeasonPredictions();

  } catch (error) {
    console.error(`${stage.toUpperCase()} saving error:`, error);
    message.textContent = error.message;

  } finally {
    updateSeasonStageControls();
  }
}

// Team selection listeners.
Object.entries(seasonStages).forEach(([stage, config]) => {
  config.fields.forEach(id => {
    document.querySelector(`#${id}`).addEventListener(
      "change",
      () => {
        updateSeasonTeamUniqueness(stage);

        if (stage === "r1") {
          calculateProjectedSeasonPenalty();
        }
      }
    );
  });

  document.querySelector(`#${config.finalWinner}`).addEventListener(
    "change",
    () => {
      if (stage === "r1") {
        calculateProjectedSeasonPenalty();
      }
    }
  );

  document.querySelector(`#${config.button}`).addEventListener(
    "click",
    () => saveSeasonPrediction(stage)
  );
});

// ------------------------------
// IST AND LOCAL TIME DISPLAY
// ------------------------------

function formatMatchTimes(timestamp) {
  const date = new Date(timestamp);

  const istDate = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date);

  const istTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(date);

  const localTime = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  }).format(date);

  return { istDate, istTime, localTime };
}

// ------------------------------
// WINNER PREDICTION
// ------------------------------

async function loadWinnerPrediction(fixture) {
  const winnerSelect = document.querySelector("#prediction-winner");
  const saveButton = document.querySelector("#save-winner");
  const predictionMessage = document.querySelector("#prediction-message");

  const startTimestamp = Number(fixture.startTimestamp);

  winnerSelect.disabled = true;
  saveButton.disabled = true;

  predictionMessage.textContent = "Loading your winner prediction...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?matchId=${encodeURIComponent(fixture.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();
adminWinnerMomPPLocked = result.lockWinnerMomPP === true;
adminScoreLocked = result.lockScore === true;
  winnerLocked =
  adminWinnerMomPPLocked ||
  !Number.isFinite(startTimestamp) ||
  Date.now() >= startTimestamp;

    
    if (!response.ok) {
      throw new Error(result.error || "Unable to load your prediction.");
    }

    winnerSelect.value = result.winner || "";
    updateSavedPrediction(
  "saved-winner",
  "save-winner",
  result.winner || "",
  !!result.winner
);

    if (winnerLocked) {
      winnerSelect.disabled = true;
      saveButton.disabled = true;
      saveButton.textContent = "Locked";

      predictionMessage.textContent =
        "Winner prediction is locked because the match has started or is no longer scheduled.";

    } else {
      winnerSelect.disabled = false;
      saveButton.disabled = false;

      predictionMessage.textContent = result.winner
        ? "Your saved winner prediction is shown above. You can change it until the match starts."
        : "Select your predicted winning team and save your prediction.";
    }

  } catch (error) {
    console.error("Winner prediction loading error:", error);

    winnerSelect.disabled = true;
    saveButton.disabled = true;

    predictionMessage.textContent = error.message;
  }
}

async function saveWinnerPrediction() {
  const winnerSelect = document.querySelector("#prediction-winner");
  const saveButton = document.querySelector("#save-winner");
  const predictionMessage = document.querySelector("#prediction-message");

  if (!currentFixture || winnerLocked) {
    predictionMessage.textContent =
      "Winner predictions are currently locked.";
    return;
  }

  const winner = winnerSelect.value;

  if (!winner) {
    predictionMessage.textContent =
      "Please select your predicted winning team.";
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: currentFixture.id,
          winner
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to save prediction.");
    }
updateSavedPrediction(
  "saved-winner",
  "save-winner",
  result.winner,
  true
);
    
    predictionMessage.textContent =
      `Success! Your winner prediction (${result.winner}) has been saved.`;

  } catch (error) {
    console.error("Winner prediction saving error:", error);

    predictionMessage.textContent = error.message;

  } finally {
  saveButton.textContent = winnerLocked
    ? "Locked"
    : (document.querySelector("#saved-winner").textContent
        ? "Change/Update"
        : "Submit");

  if (!winnerLocked) {
    saveButton.disabled = false;
  }
}
}

document.querySelector("#save-winner").addEventListener(
  "click",
  saveWinnerPrediction
);


// ------------------------------
// MAN OF THE MATCH PREDICTION
// ------------------------------

async function loadMomPrediction(fixture) {
  const momSelect = document.querySelector("#prediction-mom");
  const saveButton = document.querySelector("#save-mom");
  const predictionMessage = document.querySelector("#prediction-message");

  const startTimestamp = Number(fixture.startTimestamp);

  momSelect.disabled = true;
  saveButton.disabled = true;

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?matchId=${encodeURIComponent(fixture.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();
    adminWinnerMomPPLocked = result.lockWinnerMomPP === true;
    adminScoreLocked = result.lockScore === true;

  momLocked =
  adminWinnerMomPPLocked ||
  !Number.isFinite(startTimestamp) ||
  Date.now() >= startTimestamp;

    if (!response.ok) {
      throw new Error(result.error || "Unable to load Man of the Match prediction.");
    }

    momSelect.value = result.mom || "";
    updateSavedPrediction(
  "saved-mom",
  "save-mom",
  result.mom || "",
  !!result.mom
);

   if (momLocked) {
  momSelect.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = "Locked";
} else {
      momSelect.disabled = false;
      saveButton.disabled = false;
    }

  } catch (error) {
    console.error("Man of the Match loading error:", error);

    momSelect.disabled = true;
    saveButton.disabled = true;
  }
}

async function saveMomPrediction() {
  const momSelect = document.querySelector("#prediction-mom");
  const saveButton = document.querySelector("#save-mom");
  const predictionMessage = document.querySelector("#prediction-message");

  if (!currentFixture || momLocked) {
    predictionMessage.textContent =
      "Man of the Match predictions are currently locked.";
    return;
  }

  const mom = momSelect.value;

  if (!mom) {
    predictionMessage.textContent =
      "Please select your Man of the Match prediction.";
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: currentFixture.id,
          mom
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to save Man of the Match prediction.");
    }
updateSavedPrediction(
  "saved-mom",
  "save-mom",
  result.mom,
  true
);
    predictionMessage.textContent =
      `Success! Your Man of the Match prediction (${result.mom}) has been saved.`;

  } catch (error) {
    console.error("Man of the Match saving error:", error);
    predictionMessage.textContent = error.message;

 } finally {
  saveButton.textContent = momLocked
    ? "Locked"
    : (document.querySelector("#saved-mom").textContent
        ? "Change/Update"
        : "Submit");

  if (!momLocked) {
    saveButton.disabled = false;
  }
}
}

document.querySelector("#save-mom").addEventListener(
  "click",
  saveMomPrediction
);

// ------------------------------
// IMPACT PLAYER PREDICTION
// ------------------------------

async function loadImpactPlayerPrediction(fixture) {
  const impactSelect = document.querySelector("#prediction-impact-player");
  const saveButton = document.querySelector("#save-impact-player");

  const startTimestamp = Number(fixture.startTimestamp);

  impactSelect.disabled = true;
  saveButton.disabled = true;

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?matchId=${encodeURIComponent(fixture.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    adminWinnerMomPPLocked = result.lockWinnerMomPP === true;

    impactPlayerLocked =
      adminWinnerMomPPLocked ||
      !Number.isFinite(startTimestamp) ||
      Date.now() >= startTimestamp;

    if (!response.ok) {
      throw new Error(result.error || "Unable to load Impact Player prediction.");
    }

    impactSelect.value = result.impactPlayer || "";

    updateSavedPrediction(
      "saved-impact-player",
      "save-impact-player",
      result.impactPlayer || "",
      !!result.impactPlayer
    );

    if (impactPlayerLocked) {
      impactSelect.disabled = true;
      saveButton.disabled = true;
      saveButton.textContent = "Locked";
    } else {
      impactSelect.disabled = false;
      saveButton.disabled = false;
    }

  } catch (error) {
    console.error("Impact Player loading error:", error);

    impactSelect.disabled = true;
    saveButton.disabled = true;
  }
}


async function saveImpactPlayerPrediction() {
  const impactSelect = document.querySelector("#prediction-impact-player");
  const saveButton = document.querySelector("#save-impact-player");
  const predictionMessage = document.querySelector("#prediction-message");

  if (!currentFixture || impactPlayerLocked) {
    predictionMessage.textContent =
      "Impact Player predictions are currently locked.";
    return;
  }

  const impactPlayer = impactSelect.value;

  if (!impactPlayer) {
    predictionMessage.textContent =
      "Please select your Impact Player prediction.";
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: currentFixture.id,
          impactPlayer
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to save Impact Player prediction.");
    }

    updateSavedPrediction(
      "saved-impact-player",
      "save-impact-player",
      result.impactPlayer,
      true
    );

    predictionMessage.textContent =
      `Success! Your Impact Player prediction (${result.impactPlayer}) has been saved.`;

  } catch (error) {
    console.error("Impact Player saving error:", error);
    predictionMessage.textContent = error.message;

  } finally {
    saveButton.textContent = impactPlayerLocked
      ? "Locked"
      : (document.querySelector("#saved-impact-player").textContent
          ? "Change/Update"
          : "Submit");

    if (!impactPlayerLocked) {
      saveButton.disabled = false;
    }
  }
}

document.querySelector("#save-impact-player").addEventListener(
  "click",
  saveImpactPlayerPrediction
);

 // ------------------------------
 // SCORE PREDICTION
 // ------------------------------

async function loadScorePrediction(fixture) {
  const scoreInput = document.querySelector("#prediction-score");
  const saveButton = document.querySelector("#save-score");

  scoreInput.disabled = true;
  saveButton.disabled = true;

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?matchId=${encodeURIComponent(fixture.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();
    adminWinnerMomPPLocked = result.lockWinnerMomPP === true;
    adminScoreLocked = result.lockScore === true;

    if (!response.ok) {
      throw new Error(result.error || "Unable to load score prediction.");
    }

    scoreInput.value =
      result.score !== null && result.score !== undefined
        ? result.score
        : "";
    updateSavedPrediction(
  "saved-score",
  "save-score",
  result.score,
  result.score !== null && result.score !== undefined
);

if (adminScoreLocked) {
  scoreInput.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = "Locked";
} else {
  // Score prediction remains editable even after match start.
  scoreInput.disabled = false;
  saveButton.disabled = false;
}

  } catch (error) {
    console.error("Score prediction loading error:", error);
    scoreInput.disabled = true;
    saveButton.disabled = true;
  }
}

async function saveScorePrediction() {
  const scoreInput = document.querySelector("#prediction-score");
  const saveButton = document.querySelector("#save-score");
  const predictionMessage = document.querySelector("#prediction-message");

  const score = scoreInput.value.trim();
    if (adminScoreLocked) {
    predictionMessage.textContent =
      "1st Innings Score prediction is locked by the administrator.";
    return;
  }

  if (!/^\d{1,3}$/.test(score)) {
    predictionMessage.textContent =
      "Enter a whole number between 0 and 999.";
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: currentFixture.id,
          score: Number(score)
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to save score prediction.");
    }
updateSavedPrediction(
  "saved-score",
  "save-score",
  result.score,
  true
);
    predictionMessage.textContent =
      `Success! Your 1st innings score prediction (${result.score}) has been saved.`;

  } catch (error) {
    console.error("Score prediction saving error:", error);
    predictionMessage.textContent = error.message;

  } finally {
  saveButton.textContent = adminScoreLocked
    ? "Locked"
    : (document.querySelector("#saved-score").textContent
        ? "Change/Update"
        : "Submit");

  saveButton.disabled = adminScoreLocked;
}
}

document.querySelector("#save-score").addEventListener(
  "click",
  saveScorePrediction
);


 // ------------------------------
 // POWERPLAY PREDICTION
 // ------------------------------

async function loadPowerplayPrediction(fixture) {
  const powerplayInput = document.querySelector("#prediction-powerplay");
  const saveButton = document.querySelector("#save-powerplay");

  const startTimestamp = Number(fixture.startTimestamp);

  powerplayInput.disabled = true;
  saveButton.disabled = true;

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions?matchId=${encodeURIComponent(fixture.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();
    powerplayAvailable = result.powerplayAvailable === true;
powerplayRemaining = Number(result.powerplayRemaining ?? 0);
powerplayUsedLimit = Number(result.powerplayLimit ?? 5);
powerplayUsedLimit =
  Number(result.powerplayUsed || 0) + powerplayRemaining;
    adminWinnerMomPPLocked = result.lockWinnerMomPP === true;
    adminScoreLocked = result.lockScore === true;
    powerplayLocked =
  adminWinnerMomPPLocked ||
  !Number.isFinite(startTimestamp) ||
  Date.now() >= startTimestamp;

    if (!response.ok) {
      throw new Error(result.error || "Unable to load Powerplay prediction.");
    }
   
    document.querySelector("#powerplays-remaining").textContent =
  `Remaining: ${powerplayRemaining}`;

    powerplayInput.checked = result.powerplay === true;
    updateSavedPrediction(
  "saved-powerplay",
  "save-powerplay",
  result.powerplay === true ? "Yes" : "No",
  result.powerplay !== null && result.powerplay !== undefined
);

if (powerplayLocked) {
  powerplayInput.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = "Locked";

} else if (!powerplayAvailable) {
  powerplayInput.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = "Unavailable";

  document.querySelector("#prediction-message").textContent =
    `You have already used all ${powerplayUsedLimit} Powerplays. Powerplay is unavailable for this match.`;

} else {
  powerplayInput.disabled = false;
  saveButton.disabled = false;
}

  } catch (error) {
    console.error("Powerplay prediction loading error:", error);
    powerplayInput.disabled = true;
    saveButton.disabled = true;
  }
}

async function savePowerplayPrediction() {
  const powerplayInput = document.querySelector("#prediction-powerplay");
  const saveButton = document.querySelector("#save-powerplay");
  const predictionMessage = document.querySelector("#prediction-message");

  if (!currentFixture || powerplayLocked) {
    predictionMessage.textContent =
      "Powerplay predictions are locked because the match has started.";
    return;
  }
if (!powerplayAvailable && powerplayInput.checked) {
  predictionMessage.textContent =
    `You have already used all ${powerplayUsedLimit} Powerplays.`;
  return;
}
  const powerplay = powerplayInput.checked;

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: currentFixture.id,
          powerplay
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to save Powerplay prediction.");
    }
updateSavedPrediction(
  "saved-powerplay",
  "save-powerplay",
  result.powerplay ? "Yes" : "No",
  true
);
    predictionMessage.textContent =
      `Success! Your Powerplay prediction (${result.powerplay ? "Yes" : "No"}) has been saved.`;

  } catch (error) {
    console.error("Powerplay prediction saving error:", error);
    predictionMessage.textContent = error.message;

 } finally {
  saveButton.textContent = powerplayLocked
    ? "Locked"
    : (document.querySelector("#saved-powerplay").textContent
        ? "Change/Update"
        : "Submit");

  if (!powerplayLocked) {
    saveButton.disabled = false;
  }
}
}

document.querySelector("#save-powerplay").addEventListener(
  "click",
  savePowerplayPrediction
);


 // ------------------------------
 // PAST RESULTS
 // ------------------------------

async function loadPastResultsOptions() {
  resultsMatchSelect.disabled = true;
  resultsPlayerSelect.disabled = true;

  pastResultsContent.textContent = "Loading completed matches and players...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-past-results`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load past results.");
    }

    resultsMatchSelect.innerHTML =
      '<option value="">Select completed match</option>';

    result.fixtures.forEach(fixture => {
      const option = document.createElement("option");
      option.value = fixture.id;
      option.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;
      resultsMatchSelect.appendChild(option);
    });

    resultsPlayerSelect.innerHTML =
      '<option value="">Select player</option>';

    result.players.forEach(player => {
      const option = document.createElement("option");
      option.value = player.id;
      option.textContent = player.name;
      resultsPlayerSelect.appendChild(option);
    });

    resultsMatchSelect.disabled = result.fixtures.length === 0;
    resultsPlayerSelect.disabled = result.players.length === 0;

    pastResultsContent.textContent =
      result.fixtures.length === 0
        ? "No completed matches are available yet."
        : "Select a completed match and a player to view their predictions and points.";

  } catch (error) {
    console.error("Past Results options loading error:", error);
    pastResultsContent.textContent = error.message;
  }
}

// LOAD MATCH OPTIONS FOR ALL PLAYER PREDICTIONS
async function loadAllPredictionsOptions() {
  if (!allPredictionsMatchSelect) return;

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-past-results?view=allPredictions`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load matches.");
    }

    allPredictionsMatchSelect.innerHTML =
      '<option value="">Select a match</option>';

    (result.fixtures || []).forEach(fixture => {
      const option = document.createElement("option");

      option.value = fixture.id;

      option.textContent =
        `${fixture.team1 || ""} vs ${fixture.team2 || ""} — ${fixture.status || ""}`;

      allPredictionsMatchSelect.appendChild(option);
    });

  } catch (error) {
    console.error("Error loading all-player prediction matches:", error);

    allPredictionsMatchSelect.innerHTML =
      '<option value="">Unable to load matches</option>';
  }
}

// LOAD ALL PLAYERS' PREDICTIONS FOR SELECTED MATCH
async function loadAllPredictionsForMatch() {
  const fixtureId = allPredictionsMatchSelect.value;

  if (!fixtureId) {
    allPredictionsContent.textContent =
      "Select a match to view player predictions.";
    return;
  }

  allPredictionsContent.textContent = "Loading player predictions...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-past-results?view=allPredictions&fixtureId=${encodeURIComponent(fixtureId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load player predictions.");
    }

    const visibility = result.visibility || {};

    const table = document.createElement("table");
    table.className = "standings-table all-predictions-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    ["Player Name", "Winner", "MOM", "Score", "PP"].forEach(label => {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    (result.players || []).forEach(player => {
      const row = document.createElement("tr");

      function addCell(value) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
      }

      addCell(player.playerName || "Unknown Player");

      addCell(
        visibility.winner
          ? (player.winner || "No Prediction")
          : "Hidden until locked"
      );

      addCell(
        visibility.mom
          ? (player.mom || "No Prediction")
          : "Hidden until locked"
      );

      addCell(
        visibility.score
          ? (player.score ?? "No Prediction")
          : "Hidden until locked"
      );

      addCell(
        visibility.powerplay
          ? (
              player.powerplay === null || player.powerplay === undefined
                ? "No Prediction"
                : player.powerplay
                  ? "Yes"
                  : "No"
            )
          : "Hidden until locked"
      );

      tbody.appendChild(row);
    });

    table.appendChild(tbody);

    allPredictionsContent.innerHTML = "";

    if (!result.players || result.players.length === 0) {
      allPredictionsContent.textContent =
        "No active players found.";
      return;
    }

    allPredictionsContent.appendChild(table);

  } catch (error) {
    console.error("All-player predictions loading error:", error);
    allPredictionsContent.textContent = error.message;
  }
}


async function loadSelectedPastResult() {
  const fixtureId = resultsMatchSelect.value;
  const playerId = resultsPlayerSelect.value;

  if (!fixtureId || !playerId) {
    pastResultsContent.textContent =
      "Select a completed match and a player to view their predictions and points.";
    return;
  }

  pastResultsContent.textContent = "Loading past results...";

  try {
    const token = await auth.currentUser.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-past-results?fixtureId=${encodeURIComponent(fixtureId)}&playerId=${encodeURIComponent(playerId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load past results.");
    }

    const { fixture, player, prediction, score } = result;

    pastResultsContent.innerHTML = "";

    // Match heading
    const heading = document.createElement("h3");
    heading.className = "past-results-heading";
    heading.textContent =
      `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

    pastResultsContent.appendChild(heading);

    // Player subtitle
    const subtitle = document.createElement("p");
    subtitle.className = "past-results-subtitle";
    subtitle.textContent = `Predictions by ${player.name}`;

    pastResultsContent.appendChild(subtitle);

    // Main results table
    const table = document.createElement("table");
    table.className = "past-results-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    ["", "Prediction", "Actual", "Points"].forEach(label => {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    function addTableRow(label, predicted, actual, points) {
      const row = document.createElement("tr");

      [label, predicted, actual, points].forEach(value => {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.appendChild(cell);
      });

      tbody.appendChild(row);
    }

    addTableRow(
      "Match Winner",
      prediction.winner || "No Prediction",
      fixture.winningTeam || "Not available",
      score.winnerPoints ?? 0
    );

    addTableRow(
      "Man of the Match",
      prediction.mom || "No Prediction",
      fixture.manOfTheMatch || "Not available",
      score.momPoints ?? 0
    );

    addTableRow(
      "1st Innings Score",
      prediction.score ?? "No Prediction",
      fixture.innings1?.runs ?? "Not available",
      score.scorePoints ?? 0
    );

    table.appendChild(tbody);
    pastResultsContent.appendChild(table);

    // Bottom summary row
    const summaryTable = document.createElement("table");
    summaryTable.className = "past-results-summary-table";

    const summaryBody = document.createElement("tbody");
    const summaryRow = document.createElement("tr");

    const summaryValues = [
      "Powerplay",
      prediction.powerplay ? "Yes" : "No",
      "Total points",
      score.totalPoints ?? 0
    ];

    summaryValues.forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      summaryRow.appendChild(cell);
    });

    summaryBody.appendChild(summaryRow);
    summaryTable.appendChild(summaryBody);

    pastResultsContent.appendChild(summaryTable);

  } catch (error) {
    console.error("Past Results loading error:", error);
    pastResultsContent.textContent = error.message;
  }
}

resultsMatchSelect.addEventListener(
  "change",
  loadSelectedPastResult
);

resultsPlayerSelect.addEventListener(
  "change",
  loadSelectedPastResult
);

allPredictionsMatchSelect.addEventListener(
  "change",
  loadAllPredictionsForMatch
);

const copyPredictionsImageButton = document.querySelector(
  "#copy-predictions-image"
);

// COPY PLAYER PAST RESULTS AS IMAGE
document.querySelector("#copy-past-results-image")
  .addEventListener("click", async function () {
    const button = this;
    const content = document.querySelector("#past-results-content");

    if (!content || !content.querySelector("table")) {
      alert("Please load a completed match result first.");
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
      console.error("Copy Results image error:", error);
      alert("Unable to copy the results image. Please try again.");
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

// COPY PLAYER STANDINGS AS IMAGE
document.querySelector("#copy-player-standings-image")
  .addEventListener("click", async function () {
    const button = this;
    const content = document.querySelector("#standings-content");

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
      console.error("Copy Standings image error:", error);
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

copyPredictionsImageButton.addEventListener("click", async () => {
  const table = allPredictionsContent.querySelector("table");

  if (!table) {
    alert("Please select a match and wait for the predictions table to load.");
    return;
  }

  if (!window.html2canvas) {
    alert("Image capture is unavailable. Please refresh the page and try again.");
    return;
  }

  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    alert("Your browser does not support copying images. Please use Chrome or Edge.");
    return;
  }

  const originalText = copyPredictionsImageButton.textContent;

  copyPredictionsImageButton.disabled = true;
  copyPredictionsImageButton.textContent = "Copying...";

  try {
    const canvas = await window.html2canvas(table, {
      backgroundColor: "#ffffff",
      scale: 2
    });

    const blob = await new Promise(resolve => {
      canvas.toBlob(resolve, "image/png");
    });

    if (!blob) {
      throw new Error("Unable to create table image.");
    }

    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": blob
      })
    ]);

    copyPredictionsImageButton.textContent = "Copied!";

    setTimeout(() => {
      copyPredictionsImageButton.textContent = originalText;
      copyPredictionsImageButton.disabled = false;
    }, 2000);

  } catch (error) {
    console.error("Copy predictions image error:", error);

    alert("Unable to copy the table image. Please check clipboard permissions and try again.");

    copyPredictionsImageButton.textContent = originalText;
    copyPredictionsImageButton.disabled = false;
  }
});

// ------------------------------
// LOAD PLAYER DASHBOARD
// ------------------------------

let availableFixtures = [];

async function displaySelectedFixture(fixture) {
  if (!fixture) return;

  currentFixture = fixture;

  const matchTitle = document.querySelector("#match-title");
  const matchDetails = document.querySelector("#match-details");
  const matchMessage = document.querySelector("#match-message");
  const predictionMessage = document.querySelector("#prediction-message");

  const squads = fixture.squads || {};

  predictionMessage.textContent = "";
  matchMessage.textContent = "";

  document.querySelector("#prediction-section").classList.remove("hidden");

  // Clear previous match's saved prediction displays.
  [
    ["saved-winner", "save-winner", "prediction-winner"],
    ["saved-mom", "save-mom", "prediction-mom"],
    ["saved-impact-player", "save-impact-player", "prediction-impact-player"],
    ["saved-score", "save-score", "prediction-score"],
    ["saved-powerplay", "save-powerplay", "prediction-powerplay"]
  ].forEach(([displayId, buttonId, inputId]) => {
    document.querySelector(`#${displayId}`).textContent = "";
    document.querySelector(`#${buttonId}`).textContent = "Submit";

    const input = document.querySelector(`#${inputId}`);

    if (input.type === "checkbox") {
      input.checked = false;
    } else {
      input.value = "";
    }
  });

  // Reset lock states before loading the selected match.
  winnerLocked = true;
  momLocked = true;
  impactPlayerLocked = true;
  powerplayLocked = true;

  adminWinnerMomPPLocked = false;
  adminScoreLocked = false;

  // Display selected match.
  matchTitle.textContent =
    `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

  matchDetails.textContent =
    `${fixture.date} · ${fixture.venue}`;

  const times = formatMatchTimes(fixture.startTimestamp);

  document.querySelector("#match-ist-time").textContent =
    `${times.istTime} IST`;

  document.querySelector("#match-local-time").textContent =
    `Local time: ${times.localTime}`;

  // Populate winner dropdown.
  const winnerSelect = document.querySelector("#prediction-winner");

  winnerSelect.innerHTML =
    '<option value="">Select winning team</option>';

  [fixture.team1, fixture.team2].forEach(team => {
    const option = document.createElement("option");
    option.value = team;
    option.textContent = team;
    winnerSelect.appendChild(option);
  });

  // Populate Man of the Match dropdown.
  const momSelect = document.querySelector("#prediction-mom");

  momSelect.innerHTML = '<option value="">Select player</option>';

  [
    { team: fixture.team1, players: squads.team1 || [] },
    { team: fixture.team2, players: squads.team2 || [] }
  ].forEach(group => {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.team;

    group.players.forEach(player => {
      const option = document.createElement("option");
      option.value = player;
      option.textContent = player;
      optgroup.appendChild(option);
    });

    momSelect.appendChild(optgroup);
  });

  // Populate Impact Player dropdown.
  const impactSelect = document.querySelector("#prediction-impact-player");

  impactSelect.innerHTML =
    '<option value="">Select Impact Player</option>';

  [
    { team: fixture.team1, players: squads.team1 || [] },
    { team: fixture.team2, players: squads.team2 || [] }
  ].forEach(group => {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.team;

    group.players.forEach(player => {
      const option = document.createElement("option");
      option.value = player;
      option.textContent = player;
      optgroup.appendChild(option);
    });

    impactSelect.appendChild(optgroup);
  });

  // Show Impact Player prediction only for playoff matches (71–74).
  const isPlayoffMatch =
    Number(fixture.matchNumber) >= 71 &&
    Number(fixture.matchNumber) <= 74;

  document
    .querySelector("#impact-player-section")
    .classList.toggle("hidden", !isPlayoffMatch);

  // Disable all prediction controls while loading this match.
  document.querySelectorAll(
    "#prediction-form button, #prediction-form input, #prediction-form select"
  ).forEach(control => {
    control.disabled = true;
  });

  // Load this match's saved predictions and lock states.
  await loadWinnerPrediction(fixture);
  await loadMomPrediction(fixture);

  if (isPlayoffMatch) {
    await loadImpactPlayerPrediction(fixture);
  } else {
    impactSelect.disabled = true;
    document.querySelector("#save-impact-player").disabled = true;
  }

  await loadScorePrediction(fixture);
  await loadPowerplayPrediction(fixture);

  matchMessage.textContent =
    `Match ${fixture.matchNumber} selected. Your predictions are loaded.`;
}

// Scheduled Match dropdown selection.
document
  .querySelector("#future-match-select")
  .addEventListener("change", async event => {
    const fixture = availableFixtures.find(
      item => item.id === event.target.value
    );

    if (!fixture) return;

    await displaySelectedFixture(fixture);
  });

// Main dashboard loader.
async function loadDashboard() {
  const user = auth.currentUser;

  if (!user) return;

  const matchTitle = document.querySelector("#match-title");
  const matchDetails = document.querySelector("#match-details");
  const matchMessage = document.querySelector("#match-message");

  matchTitle.textContent = "Loading upcoming match...";
  matchDetails.textContent = "";
  matchMessage.textContent = "";

  try {
    const token = await user.getIdToken();

    const response = await fetch(
      `${API_BASE}/api/player-dashboard`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to load dashboard.");
    }

    const playerName = result.player?.name || "Player";

    sessionStorage.setItem("uflPlayerName", playerName);
    showDashboard(playerName);

    await loadPastResultsOptions();
    await loadAllPredictionsOptions();

    // Use all available Scheduled matches.
    availableFixtures = Array.isArray(result.fixtures)
      ? result.fixtures
      : (result.nextFixture
          ? [{ ...result.nextFixture, squads: result.squads || {} }]
          : []);

    // Sort by match number.
    availableFixtures.sort(
      (a, b) => Number(a.matchNumber) - Number(b.matchNumber)
    );

    const futureSelect = document.querySelector("#future-match-select");

    futureSelect.innerHTML =
      '<option value="">Select match</option>';

    availableFixtures.forEach(fixture => {
      const option = document.createElement("option");

      option.value = fixture.id;
      option.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

      futureSelect.appendChild(option);
    });

    if (availableFixtures.length === 0) {
      currentFixture = null;

      matchTitle.textContent = "No upcoming match";
      matchDetails.textContent =
        "There are currently no scheduled upcoming fixtures.";

      document.querySelector("#match-ist-time").textContent = "--:-- IST";
      document.querySelector("#match-local-time").textContent = "Local time: --";

      document.querySelector("#prediction-section").classList.add("hidden");

      dashboardLoaded = true;
      return;
    }

    // Default to the lowest match number.
    const defaultFixture = availableFixtures[0];

    futureSelect.value = defaultFixture.id;

    await displaySelectedFixture(defaultFixture);

    dashboardLoaded = true;

  } catch (error) {
    console.error("Dashboard loading error:", error);

    matchTitle.textContent = "Unable to load match details";
    matchDetails.textContent = error.message;

    matchMessage.textContent = error.message;
  }
}

// ------------------------------
// PLAYER LOGIN
// ------------------------------

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const name = playerSelect.value;
  const code = document.querySelector("#player-code").value.trim();

  loginMessage.textContent = "";
  loginMessage.className = "message";

  if (!name) {
    loginMessage.textContent = "Please select your name.";
    return;
  }

  if (!/^\d{4}$/.test(code)) {
    loginMessage.textContent = "Enter your 4-digit access code.";
    return;
  }

  loginButton.disabled = true;
  loginButton.textContent = "Signing in…";

  try {
    const response = await fetch(
      `${API_BASE}/api/player-login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ name, code })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to sign in.");
    }

    await signInWithCustomToken(auth, result.customToken);

    sessionStorage.setItem("uflPlayerName", result.playerName);

    await loadDashboard();

  } catch (error) {
    loginMessage.textContent =
      error.message || "Login failed. Please try again.";

  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Login to UFL";
  }
});

// ------------------------------
// LOGOUT
// ------------------------------

document.querySelector("#logout-button").addEventListener("click", async () => {
  await signOut(auth);

  sessionStorage.removeItem("uflPlayerName");

  dashboardLoaded = false;
  currentFixture = null;

  showLogin();
  await loadActivePlayers();
});

// ------------------------------
// RESTORE EXISTING SESSION
// ------------------------------

onAuthStateChanged(auth, async user => {
  if (user) {
    showDashboard(sessionStorage.getItem("uflPlayerName") || "Player");

    if (!dashboardLoaded) {
      await loadDashboard();
    }
  } else {
    dashboardLoaded = false;
    currentFixture = null;
    showLogin();
  }
});

// Load player names when the login page opens.
loadActivePlayers();
