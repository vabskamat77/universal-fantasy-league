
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

// TAB NAVIGATION
document.querySelectorAll(".admin-tab").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".admin-tab").forEach(tab =>
      tab.classList.toggle("active", tab === button)
    );

    document.querySelectorAll(".admin-tab-panel").forEach(panel =>
      panel.classList.toggle("hidden", panel.id !== `tab-${button.dataset.tab}`)
    );

    if (button.dataset.tab === "fixtures") loadFixtures();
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

// FIXTURE MANAGEMENT
let fixtures = [];

function populateTeamOptions() {
  const teams = [
    $("#match-team1").value.trim(),
    $("#match-team2").value.trim()
  ].filter(Boolean);

  ["#winning-team", "#innings1-team", "#innings2-team"].forEach(selector => {
    const select = $(selector);
    const previous = select.value;
    const placeholder = selector === "#winning-team" ? "Not entered" : "Select team";

    select.innerHTML = "";
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = placeholder;
    select.append(empty);

    teams.forEach(team => {
      const option = document.createElement("option");
      option.value = team;
      option.textContent = team;
      select.append(option);
    });

    if (teams.includes(previous)) select.value = previous;
  });
}

$("#match-team1").addEventListener("input", populateTeamOptions);
$("#match-team2").addEventListener("input", populateTeamOptions);

function showFixtureForm(fixture = null) {
  $("#fixture-form").classList.remove("hidden");
  $("#fixture-form-title").textContent = fixture ? "Edit Match" : "Add Match";
  $("#fixture-form").reset();

  $("#fixture-id").value = fixture?.id || "";
  $("#match-number").value = fixture?.matchNumber || "";
  $("#match-team1").value = fixture?.team1 || "";
  $("#match-team2").value = fixture?.team2 || "";
  $("#match-date").value = fixture?.date || "";
  $("#match-venue").value = fixture?.venue || "";
  $("#match-status").value = fixture?.status || "Scheduled";
  toggleMatchResultFields();
  $("#result-description").value = fixture?.resultDescription || "";
  $("#man-of-match").value = fixture?.manOfTheMatch || "";

  populateTeamOptions();

  $("#winning-team").value = fixture?.winningTeam || "";
  $("#innings1-team").value = fixture?.innings1?.team || "";
  $("#innings1-runs").value = fixture?.innings1?.runs ?? "";
  $("#innings1-wickets").value = fixture?.innings1?.wickets ?? "";
  $("#innings1-overs").value = fixture?.innings1?.overs || "";

  $("#innings2-team").value = fixture?.innings2?.team || "";
  $("#innings2-runs").value = fixture?.innings2?.runs ?? "";
  $("#innings2-wickets").value = fixture?.innings2?.wickets ?? "";
  $("#innings2-overs").value = fixture?.innings2?.overs || "";

  $("#fixture-message").textContent = "";
  $("#fixture-form").scrollIntoView({ behavior: "smooth" });
}

$("#add-fixture-button").addEventListener("click", () => showFixtureForm());
$("#match-status").addEventListener("change", toggleMatchResultFields);
$("#cancel-fixture-button").addEventListener("click", () => {
  $("#fixture-form").classList.add("hidden");
});
function toggleMatchResultFields() {
  const status = $("#match-status").value;
  $("#match-result-fields").hidden = status !== "Completed";
}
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
        `${fixture.date || "Date not set"} · ${fixture.status}`;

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
    const team1 = $("#match-team1").value.trim();
    const team2 = $("#match-team2").value.trim();

    if (!team1 || !team2 || team1.toLowerCase() === team2.toLowerCase()) {
      throw new Error("Enter two different teams.");
    }

    const fixture = {
      matchNumber: Number($("#match-number").value),
      team1,
      team2,
      date: $("#match-date").value,
      venue: $("#match-venue").value.trim(),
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
      manOfTheMatch: $("#man-of-match").value.trim()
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

// LOGOUT AND SESSION RESTORE
$("#refresh-players").addEventListener("click", loadPlayers);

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
