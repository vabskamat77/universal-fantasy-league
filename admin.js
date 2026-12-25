import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

// Keep this config identical to app.js and replace it with your NEW UFL Firebase web config.
const firebaseConfig = {
  apiKey: "AIzaSyAVngcjvvwPFSC9WCRY-zsblTbcK3KMZEs",
  authDomain: "universal-fantasy-league.firebaseapp.com",
  projectId: "universal-fantasy-league",
  appId: "1:1021263052599:web:21e30c2fba943c4ff8a4b2"
};
const API_BASE = "https://universal-fantasy-league.vercel.app";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const loginPanel = document.querySelector("#admin-login");
const adminPanel = document.querySelector("#admin-panel");
const loginMessage = document.querySelector("#admin-login-message");
const addMessage = document.querySelector("#add-player-message");

async function api(path, options = {}) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function showAdmin(yes) {
  loginPanel.classList.toggle("hidden", yes);
  adminPanel.classList.toggle("hidden", !yes);
}
async function loadPlayers() {
  const list = document.querySelector("#player-list");
  list.innerHTML = "<p class='muted'>Loading players…</p>";
  try {
    const { players } = await api("/api/admin/players");
    if (!players.length) { list.innerHTML = "<p class='muted'>No players have been added yet.</p>"; return; }
    list.innerHTML = "";
    for (const player of players) {
      const row = document.createElement("div");
      row.className = "player-row";
      const name = document.createElement("strong"); name.textContent = player.name;
      const status = document.createElement("span"); status.className = player.active ? "status-active" : "status-inactive"; status.textContent = player.active ? "Active" : "Inactive";
      row.append(name, status); list.append(row);
    }
  } catch (error) { list.textContent = error.message; }
}
document.querySelector("#admin-login-form").addEventListener("submit", async e => {
  e.preventDefault(); loginMessage.textContent = ""; 
  const button = document.querySelector("#admin-login-button"); button.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, document.querySelector("#admin-email").value.trim(), document.querySelector("#admin-password").value);
    const token = await auth.currentUser.getIdTokenResult(true);
    if (token.claims.admin !== true && token.claims.role !== "admin") throw new Error("This account is not authorized as a UFL administrator.");
    showAdmin(true); await loadPlayers();
  } catch (error) { await signOut(auth); loginMessage.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector("#add-player-form").addEventListener("submit", async e => {
  e.preventDefault(); addMessage.textContent = ""; addMessage.className = "message";
  const button = document.querySelector("#add-player-button"); button.disabled = true;
  try {
    const name = document.querySelector("#new-player-name").value.trim();
    const code = document.querySelector("#new-player-code").value.trim();
    await api("/api/admin/players", { method: "POST", body: JSON.stringify({ name, code }) });
    e.target.reset(); addMessage.textContent = `${name} was added successfully.`; addMessage.classList.add("success");
    await loadPlayers();
  } catch (error) { addMessage.textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector("#refresh-players").addEventListener("click", loadPlayers);
document.querySelector("#admin-logout").addEventListener("click", async () => { await signOut(auth); showAdmin(false); });
onAuthStateChanged(auth, async user => {
  if (!user) { showAdmin(false); return; }
  try {
    const token = await user.getIdTokenResult(true);
    if (token.claims.admin === true || token.claims.role === "admin") { showAdmin(true); await loadPlayers(); }
    else { await signOut(auth); showAdmin(false); }
  } catch { await signOut(auth); showAdmin(false); }
});
