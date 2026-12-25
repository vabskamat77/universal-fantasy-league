import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, signInWithCustomToken, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

// Replace these values with the web app configuration from the NEW UFL Firebase project.
const firebaseConfig = {
  apiKey: "AIzaSyAVngcjvvwPFSC9WCRY-zsblTbcK3KMZEs",
  authDomain: "universal-fantasy-league.firebaseapp.com",
  projectId: "universal-fantasy-league",
  appId: "1:1021263052599:web:21e30c2fba943c4ff8a4b2"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const loginForm = document.querySelector("#login-form");
const loginButton = document.querySelector("#login-button");
const loginMessage = document.querySelector("#login-message");

function showDashboard(name) {
  loginView.classList.add("hidden");
  dashboardView.classList.remove("hidden");
  document.querySelector("#welcome-name").textContent = name || "Player";
}
function showLogin() {
  dashboardView.classList.add("hidden");
  loginView.classList.remove("hidden");
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#player-name").value.trim();
  const code = document.querySelector("#player-code").value.trim();
  loginMessage.textContent = "";
  loginMessage.className = "message";
  if (!/^\d{4}$/.test(code)) {
    loginMessage.textContent = "Enter your 4-digit access code.";
    return;
  }
  loginButton.disabled = true;
  loginButton.textContent = "Signing in…";
  try {
   const response = await fetch("https://universal-fantasy-league-roan.vercel.app/api/player-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, code })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to sign in.");
    await signInWithCustomToken(auth, result.customToken);
    sessionStorage.setItem("uflPlayerName", result.playerName);
    showDashboard(result.playerName);
  } catch (error) {
    loginMessage.textContent = error.message || "Login failed. Please try again.";
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Login to UFL";
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  await signOut(auth);
  sessionStorage.removeItem("uflPlayerName");
  showLogin();
});

onAuthStateChanged(auth, (user) => {
  if (user) showDashboard(sessionStorage.getItem("uflPlayerName") || "Player");
  else showLogin();
});
