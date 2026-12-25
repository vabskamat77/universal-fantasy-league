
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAVngcjvvWPFSC9WCRY-zsblTbcK3KMZEs",
  authDomain: "universal-fantasy-league.firebaseapp.com",
  projectId: "universal-fantasy-league",
  appId: "1:1021263052599:web:21e30c2fba943c4ff8a4b2"
};

const API_BASE = "https://universal-fantasy-league.vercel.app";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const $ = selector => document.querySelector(selector);

async function api(path, options = {}) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function showAdmin(yes) {
  $("#admin-login").classList.toggle("hidden", yes);
  $("#admin-panel").classList.toggle("hidden", !yes);
}

// MAIN ADMIN TABS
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
  });
});

// FIXTURE SUB-TABS
document.querySelectorAll("[data-fixture-tab]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-fixture-tab]").forEach(tab =>
      tab.classList.toggle("active", tab === button)
    );

    document.querySelectorAll(".fixture-tab-panel").forEach(panel =>
      panel.classList.toggle(
        "hidden",
        panel.id !== `fixture-tab-${button.dataset.fixtureTab}`
      )
    );
  });
});

// PLAYER MANAGEMENT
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

      const name = document.createElement("strong");
      name.textContent = player.name;

      const status = document.createElement("span");
      status.className = player.active ? "status-active" : "status-inactive";
      status.textContent = player.active ? "Active" : "Inactive";

      row.append(name, status);
      list.append(row);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

// ADMIN LOGIN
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
  } catch (error) {
    await signOut(auth);
    $("#admin-login-message").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

// ADD PLAYER
$("#add-player-form").addEventListener("submit", async event => {
  event.preventDefault();

  const message = $("#add-player-message");
  const button = $("#add-player-button");
  message.textContent = "";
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
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$("#refresh-players").addEventListener("click", loadPlayers);

// --------------------------------------------------
// FIXTURE SETTINGS
// --------------------------------------------------

const SETTINGS_URL = "/api/admin/fixture-settings";

let settings = {
  teams: [],
  venues: [],
  startTimes: [],
  squads: []
};

let editingSetting = {
  teams: null,
  venues: null,
  startTimes: null,
  squads: null
};

function addOption(select, value, label = value) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  select.append(option);
}

function fillSelect(selector, items, valueKey, placeholder) {
  const select = $(selector);
  if (!select) return;

  const previous = select.value;
  select.innerHTML = "";
  addOption(select, "", placeholder);

  items.forEach(item => {
    const value = item[valueKey];
    if (value) addOption(select, value);
  });

  if (items.some(item => item[valueKey] === previous)) {
    select.value = previous;
  }
}

async function loadSettings() {
  try {
    const result = await api(SETTINGS_URL);

    settings = {
      teams: result.teams || [],
      venues: result.venues || [],
      startTimes: result.startTimes || [],
      squads: result.squads || []
    };

    renderAllSettings();
    populateFixtureDropdowns();
    populateSquadTeamSelect();
  } catch (error) {
    const list = $("#team-settings-list");
    if (list) list.textContent = error.message;
  }
}

function populateSquadTeamSelect() {
  fillSelect("#squad-team-select", settings.teams, "name", "Select team");
}

function populateFixtureDropdowns() {
  fillSelect("#match-team1", settings.teams, "name", "Select Team 1");
  fillSelect("#match-team2", settings.teams, "name", "Select Team 2");
  fillSelect("#match-venue", settings.venues, "name", "Select venue");
  fillSelect("#match-start-time", settings.startTimes, "time", "Select start time");

  populateTeamOptions();
}

function populateTeamOptions() {
  const team1 = $("#match-team1")?.value || "";
  const team2 = $("#match-team2")?.value || "";
  const teams = [team1, team2].filter(Boolean);

  ["#winning-team", "#innings1-team", "#innings2-team"].forEach(selector => {
    const select = $(selector);
    if (!select) return;

    const previous = select.value;
    const placeholder =
      selector === "#winning-team" ? "Not entered" : "Select team";

    select.innerHTML = "";
    addOption(select, "", placeholder);

    teams.forEach(team => addOption(select, team));

    if (teams.includes(previous)) select.value = previous;
  });

  populateManOfMatchOptions();
}

function populateManOfMatchOptions(existingName = "") {
  const select = $("#man-of-match");
  if (!select) return;

  const team1 = $("#match-team1")?.value || "";
  const team2 = $("#match-team2")?.value || "";
  const eligibleTeams = [team1, team2];

  const names = settings.squads
    .filter(player => eligibleTeams.includes(player.team))
    .map(player => player.name);

  const previous = select.value;
  select.innerHTML = "";
  addOption(select, "", "Select player");

  [...new Set(names)].sort().forEach(name => addOption(select, name));

  // Preserve a previously saved name if it is not yet in the squad list.
  const preserve = existingName || previous;
  if (preserve && !names.includes(preserve)) {
    addOption(select, preserve, `${preserve} (existing)`);
  }

  if (preserve) select.value = preserve;
}

$("#match-team1").addEventListener("change", populateTeamOptions);
$("#match-team2").addEventListener("change", populateTeamOptions);

// Generic settings list renderer
function renderSettingsList(listSelector, items, type, valueKey, displayFn) {
  const list = $(listSelector);
  if (!list) return;

  list.innerHTML = "";

  if (!items.length) {
    list.textContent = "No entries have been added yet.";
    return;
  }

  items.forEach(item => {
    const row = document.createElement("div");
    row.className = "player-row";
    row.style.flexWrap = "wrap";
    row.style.gap = "10px";

    const label = document.createElement("strong");
    label.textContent = displayFn(item);
    label.style.flex = "1";

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "quiet-button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => editSetting(type, item));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet-button";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => deleteSetting(type, item));

    row.append(label, edit, remove);
    list.append(row);
  });
}

function renderAllSettings() {
  renderSettingsList(
    "#team-settings-list", settings.teams, "teams", "name",
    item => item.name
  );

  renderSettingsList(
    "#venue-settings-list", settings.venues, "venues", "name",
    item => item.name
  );

  renderSettingsList(
    "#time-settings-list", settings.startTimes, "startTimes", "time",
    item => item.time
  );

  renderSettingsList(
    "#squad-settings-list", settings.squads, "squads", "name",
    item => `${item.name} — ${item.team}`
  );
}

function settingFormDetails(type) {
  const details = {
    teams: {
      form: "#team-settings-form",
      input: "#team-name-input",
      message: "#team-settings-message",
      button: "#save-team-button",
      cancel: "#cancel-team-edit",
      key: "name"
    },
    venues: {
      form: "#venue-settings-form",
      input: "#venue-name-input",
      message: "#venue-settings-message",
      button: "#save-venue-button",
      cancel: "#cancel-venue-edit",
      key: "name"
    },
    startTimes: {
      form: "#time-settings-form",
      input: "#start-time-input",
      message: "#time-settings-message",
      button: "#save-time-button",
      cancel: "#cancel-time-edit",
      key: "time"
    },
    squads: {
      form: "#squad-settings-form",
      input: "#squad-player-name",
      message: "#squad-settings-message",
      button: "#save-squad-button",
      cancel: "#cancel-squad-edit",
      key: "name"
    }
  };

  return details[type];
}

function editSetting(type, item) {
  const detail = settingFormDetails(type);
  editingSetting[type] = item.id;

  $(detail.input).value = item[detail.key];

  if (type === "squads") {
    $("#squad-team-select").value = item.team;
  }

  $(detail.button).textContent = "Update";
  $(detail.message).textContent = `Editing: ${item[detail.key]}`;

  $(detail.form).scrollIntoView({ behavior: "smooth" });
}

function resetSettingForm(type) {
  const detail = settingFormDetails(type);
  editingSetting[type] = null;
  $(detail.form).reset();
  $(detail.button).textContent = "Save";
  $(detail.message).textContent = "";
}

async function saveSetting(type, event) {
  event.preventDefault();

  const detail = settingFormDetails(type);
  const message = $(detail.message);
  const button = $(detail.button);

  const value = $(detail.input).value.trim();
  const team = type === "squads" ? $("#squad-team-select").value : "";

  message.textContent = "";
  button.disabled = true;

  try {
    if (!value) throw new Error("Please enter a value.");
    if (type === "squads" && !team) {
      throw new Error("Please select a team for this player.");
    }

    const body = { type, value };
    if (type === "squads") body.team = team;

    const id = editingSetting[type];
    await api(SETTINGS_URL, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify({ ...body, id })
    });

    message.textContent = id ? "Entry updated successfully." : "Entry added successfully.";
    message.className = "message success";

    resetSettingForm(type);
    await loadSettings();
  } catch (error) {
    message.textContent = error.message;
    message.className = "message";
  } finally {
    button.disabled = false;
  }
}

async function deleteSetting(type, item) {
  const detail = settingFormDetails(type);
  const label = type === "squads"
    ? `${item.name} (${item.team})`
    : item[detail.key];

  if (!confirm(`Delete "${label}"?`)) return;

  try {
    await api(SETTINGS_URL, {
      method: "DELETE",
      body: JSON.stringify({ type, id: item.id })
    });

    await loadSettings();
    $(detail.message).textContent = "Entry deleted successfully.";
    $(detail.message).className = "message success";
  } catch (error) {
    $(detail.message).textContent = error.message;
    $(detail.message).className = "message";
  }
}

// Settings form events
$("#team-settings-form").addEventListener("submit", event =>
  saveSetting("teams", event)
);
$("#venue-settings-form").addEventListener("submit", event =>
  saveSetting("venues", event)
);
$("#time-settings-form").addEventListener("submit", event =>
  saveSetting("startTimes", event)
);
$("#squad-settings-form").addEventListener("submit", event =>
  saveSetting("squads", event)
);

$("#cancel-team-edit").addEventListener("click", () => resetSettingForm("teams"));
$("#cancel-venue-edit").addEventListener("click", () => resetSettingForm("venues"));
$("#cancel-time-edit").addEventListener("click", () => resetSettingForm("startTimes"));
$("#cancel-squad-edit").addEventListener("click", () => resetSettingForm("squads"));

// --------------------------------------------------
// FIXTURE MANAGEMENT
// --------------------------------------------------

let fixtures = [];

function toggleMatchResultFields() {
  $("#match-result-fields").hidden =
    $("#match-status").value !== "Completed";
}

function showFixtureForm(fixture = null) {
  $("#fixture-form").classList.remove("hidden");
  $("#fixture-form-title").textContent = fixture ? "Edit Match" : "Add Match";
  $("#fixture-form").reset();

  // Populate saved settings before selecting existing fixture values.
  populateFixtureDropdowns();

  $("#fixture-id").value = fixture?.id || "";
  $("#match-number").value = fixture?.matchNumber ?? "";
  $("#match-team1").value = fixture?.team1 || "";
  $("#match-team2").value = fixture?.team2 || "";
  $("#match-date").value = fixture?.date
    ? String(fixture.date).slice(0, 10)
    : "";
  $("#match-start-time").value = fixture?.startTime || "";
  $("#match-venue").value = fixture?.venue || "";
  $("#match-status").value = fixture?.status || "Scheduled";

  populateTeamOptions();

  // Preserve legacy values if they are not in the settings list.
  [
    ["#match-team1", fixture?.team1],
    ["#match-team2", fixture?.team2],
    ["#match-venue", fixture?.venue],
    ["#match-start-time", fixture?.startTime]
  ].forEach(([selector, value]) => {
    const select = $(selector);
    if (value && ![...select.options].some(option => option.value === value)) {
      addOption(select, value, `${value} (existing)`);
      select.value = value;
    }
  });

  populateTeamOptions();

  $("#winning-team").value = fixture?.winningTeam || "";
  $("#innings1-team").value = fixture?.innings1?.team || "";
  $("#innings1-runs").value = fixture?.innings1?.runs ?? "";
  $("#innings1-wickets").value = fixture?.innings1?.wickets ?? "";
  $("#innings1-overs").value = fixture?.innings1?.overs ?? "";

  $("#innings2-team").value = fixture?.innings2?.team || "";
  $("#innings2-runs").value = fixture?.innings2?.runs ?? "";
  $("#innings2-wickets").value = fixture?.innings2?.wickets ?? "";
  $("#innings2-overs").value = fixture?.innings2?.overs ?? "";

  populateManOfMatchOptions(fixture?.manOfTheMatch || "");

  $("#match-status").value = fixture?.status || "Scheduled";
  toggleMatchResultFields();

  $("#result-description").value = fixture?.resultDescription || "";
  $("#fixture-message").textContent = "";

  $("#fixture-form").scrollIntoView({ behavior: "smooth" });
}

$("#add-fixture-button").addEventListener("click", () => showFixtureForm());

$("#match-status").addEventListener("change", toggleMatchResultFields);

$("#cancel-fixture-button").addEventListener("click", () => {
  $("#fixture-form").classList.add("hidden");
});

function makeCell(text) {
  const cell = document.createElement("span");
  cell.textContent = text;
  return cell;
}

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

      const title = document.createElement("strong");
      title.textContent =
        `Match ${fixture.matchNumber}: ${fixture.team1} vs ${fixture.team2}`;

      const info = document.createElement("p");
      info.className = "muted";
      info.textContent =
        `${fixture.date || "Date not set"} · ${fixture.startTime || "Time not set"} · ${fixture.venue || "Venue not set"} · ${fixture.status}`;

      details.append(title, info);

      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "quiet-button";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => showFixtureForm(fixture));

      card.append(details, edit);
      list.append(card);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

// SAVE OR UPDATE FIXTURE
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

    if (!team1 || !team2 || team1 === team2) {
      throw new Error("Select two different teams.");
    }
    if (!date || !startTime || !venue) {
      throw new Error("Select a match date, start time and venue.");
    }

    const fixture = {
      matchNumber: Number($("#match-number").value),
      team1,
      team2,
      date,
      startTime,
      venue,
      status: $("#match-status").value,
      winningTeam: $("#winning-team").value,
      resultDescription: $("#result-description").value.trim(),
      innings1: {
        team: $("#innings1-team").value,
        runs: $("#innings1-runs").value,
        wickets: $("#innings1-wickets").value,
        overs: $("#innings1-overs").value.trim()
      },
      innings2: {
        team: $("#innings2-team").value,
        runs: $("#innings2-runs").value,
        wickets: $("#innings2-wickets").value,
        overs: $("#innings2-overs").value.trim()
      },
      manOfTheMatch: $("#man-of-match").value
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
    message.className = "message";
  } finally {
    button.disabled = false;
  }
});

// LOGOUT AND SESSION RESTORE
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
    } else {
      await signOut(auth);
      showAdmin(false);
    }
  } catch {
    await signOut(auth);
    showAdmin(false);
  }
});
