import { API_BASE_URL } from "./api-config.js";

const $ = selector => document.querySelector(selector);
let moderatorPassword = "";
function setStatus(message, target = "#admin-status") {
  $(target).textContent = message;
}
async function adminApi(path, options = {}) {
  const response = await fetch(API_BASE_URL.replace(/\/+$/, "") + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + moderatorPassword,
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Moderator request failed.");
  return data;
}
function makeReport(report) {
  const card = document.createElement("article");
  card.className = "report-item";
  const meta = document.createElement("div");
  meta.className = "report-meta";
  const reason = document.createElement("span");
  reason.className = "report-reason";
  reason.textContent = report.reason;
  const room = document.createElement("span");
  room.textContent = "ROOM: " + report.room;
  const reported = document.createElement("span");
  reported.textContent = new Date(report.reported_at.replace(" ", "T") + "Z").toLocaleString();
  meta.append(reason, room, reported);
  const author = document.createElement("div");
  author.className = "report-author";
  author.textContent = report.username;
  const text = document.createElement("p");
  text.className = "report-message";
  text.textContent = report.message;
  const actions = document.createElement("div");
  actions.className = "report-actions";
  const hide = document.createElement("button");
  hide.type = "button";
  hide.className = "admin-button danger";
  hide.textContent = "Hide message";
  hide.addEventListener("click", () => runAction(async () => {
    await adminApi("/api/admin/messages/" + report.message_id, { method: "DELETE" });
    await adminApi("/api/admin/reports/" + report.report_id, { method: "DELETE" });
    await loadReports();
  }));
  const ban = document.createElement("button");
  ban.type = "button";
  ban.className = "admin-button quiet";
  ban.textContent = "Block this browser";
  ban.addEventListener("click", () => runAction(async () => {
    await adminApi("/api/admin/ban", { method: "POST", body: JSON.stringify({ sessionId: report.session_id }) });
    await adminApi("/api/admin/messages/" + report.message_id, { method: "DELETE" });
    await adminApi("/api/admin/reports/" + report.report_id, { method: "DELETE" });
    await loadReports();
  }));
  const resolve = document.createElement("button");
  resolve.type = "button";
  resolve.className = "admin-button";
  resolve.textContent = "Mark reviewed";
  resolve.addEventListener("click", () => runAction(async () => {
    await adminApi("/api/admin/reports/" + report.report_id, { method: "DELETE" });
    await loadReports();
  }));
  actions.append(hide, ban, resolve);
  card.append(meta, author, text, actions);
  return card;
}
async function loadReports() {
  setStatus("Loading reports…", "#reports-status");
  const data = await adminApi("/api/admin/reports");
  const list = $("#report-list");
  list.replaceChildren();
  if (!data.reports.length) {
    const empty = document.createElement("div");
    empty.className = "empty-admin";
    empty.textContent = "No open reports. The yard is looking peaceful.";
    list.append(empty);
  } else {
    data.reports.forEach(report => list.append(makeReport(report)));
  }
  setStatus(data.reports.length + " open report(s).", "#reports-status");
}
async function runAction(action) {
  try {
    await action();
  } catch (error) {
    setStatus(error.message, "#reports-status");
  }
}
$("#admin-login").addEventListener("submit", async event => {
  event.preventDefault();
  if (!API_BASE_URL) return setStatus("The free Cloudflare backend has not been connected yet.");
  moderatorPassword = $("#admin-password").value;
  try {
    await loadReports();
    $("#login-card").hidden = true;
    $("#reports-section").hidden = false;
  } catch (error) {
    moderatorPassword = "";
    $("#admin-password").value = "";
    setStatus(error.message);
  }
});
$("#logout").addEventListener("click", () => {
  moderatorPassword = "";
  $("#admin-password").value = "";
  $("#reports-section").hidden = true;
  $("#login-card").hidden = false;
  setStatus("Moderator desk locked.");
});
