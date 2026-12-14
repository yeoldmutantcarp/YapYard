import { API_BASE_URL } from "./api-config.js";

const ROOM_META = {
  lobby: { name: "The Lobby", icon: "🌱", topic: "The place to say hello." },
  gaming: { name: "Gaming", icon: "🕹️", topic: "Games, builds, and your latest wins." },
  art: { name: "Art & making", icon: "🎨", topic: "Show what you're making and get inspired." },
  music: { name: "Music", icon: "🎧", topic: "Songs, sounds, and good recommendations." },
  questions: { name: "Questions", icon: "💡", topic: "Curious about something? Ask away." },
  "off-topic": { name: "Off-topic", icon: "🪁", topic: "A little bit of everything else." }
};
const MAX_MESSAGE = 320;
const STORAGE = { name: "yapyard.nickname", session: "yapyard.session", theme: "yapyard.theme" };
const $ = selector => document.querySelector(selector);
const feed = $("#message-feed");
const messageInput = $("#message-input");
const sendButton = $("#send-button");
const toast = $("#toast");

let activeRoom = "lobby";
let nickname = localStorage.getItem(STORAGE.name) || "";
let sessionId = getSessionId();
let socket = null;
let reconnectTimer = null;
let fallbackTimer = null;
let presenceTimer = null;
let toastTimer = null;
let pendingReportId = null;
let loadedMessages = [];
let reconnectDelay = 2000;
let manualRoomChange = false;
const roomCounts = Object.fromEntries(Object.keys(ROOM_META).map(room => [room, 0]));

function getSessionId() {
  let id = localStorage.getItem(STORAGE.session);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(STORAGE.session, id);
  }
  return id;
}
function apiUrl(path) {
  return API_BASE_URL.replace(/\/+$/, "") + path;
}
async function api(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The chat service returned an error.");
  return data;
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function cleanNickname(value) {
  return value.trim().replace(/\s+/g, " ");
}
function validNickname(value) {
  return value.length >= 2 && value.length <= 20 && /^[\p{L}\p{N}_ -]+$/u.test(value);
}
function updateNicknameUI() {
  const label = nickname || "Visitor";
  $("#my-name").textContent = label;
  $("#my-avatar").textContent = label.slice(0, 1).toUpperCase();
  $("#composer-name").textContent = label.toUpperCase();
  $("#composer-avatar").textContent = label.slice(0, 1).toUpperCase();
}
function openNameDialog() {
  $("#nickname-input").value = nickname;
  $("#name-dialog").showModal();
  $("#nickname-input").focus();
}
function setTheme(theme) {
  document.body.classList.toggle("dark", theme === "dark");
  $("#theme-toggle").textContent = theme === "dark" ? "☾" : "☼";
  localStorage.setItem(STORAGE.theme, theme);
}
function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function makeMessageNode(message) {
  const article = document.createElement("article");
  article.className = "message";
  article.dataset.messageId = String(message.id);
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = message.username.slice(0, 1).toUpperCase();
  const main = document.createElement("div");
  main.className = "message-main";
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const name = document.createElement("span");
  name.className = "message-name";
  name.textContent = message.username;
  const time = document.createElement("time");
  time.className = "message-time";
  time.dateTime = message.created_at;
  time.textContent = formatTime(message.created_at);
  meta.append(name, time);
  const body = document.createElement("div");
  body.className = "message-text";
  body.textContent = message.message;
  main.append(meta, body);
  const actions = document.createElement("div");
  actions.className = "message-actions";
  const report = document.createElement("button");
  report.className = "report-message";
  report.type = "button";
  report.title = "Report this message";
  report.setAttribute("aria-label", "Report this message");
  report.textContent = "⚑";
  report.addEventListener("click", () => {
    pendingReportId = message.id;
    $("#report-dialog").showModal();
  });
  actions.append(report);
  article.append(avatar, main, actions);
  return article;
}
function renderMessages() {
  const query = $("#message-search").value.trim().toLowerCase();
  const shown = query ? loadedMessages.filter(message => (message.username + " " + message.message).toLowerCase().includes(query)) : loadedMessages;
  feed.replaceChildren();
  if (!shown.length) {
    const box = document.createElement("div");
    box.className = "empty-state";
    const illustration = document.createElement("div");
    illustration.className = "empty-illustration";
    illustration.textContent = query ? "⌕" : "🌼";
    const heading = document.createElement("h3");
    heading.textContent = query ? "No matches just yet." : "It's a fresh patch of grass.";
    const description = document.createElement("p");
    description.textContent = query ? "Try another word or clear your search." : "Be the first to say hello in this room. Your message could start a lovely conversation.";
    box.append(illustration, heading, description);
    feed.append(box);
  } else {
    const fragment = document.createDocumentFragment();
    shown.forEach(message => fragment.append(makeMessageNode(message)));
    feed.append(fragment);
  }
  $("#message-total").textContent = loadedMessages.length ? loadedMessages.length + " recent messages" : "Be the first to say hello";
  feed.scrollTop = feed.scrollHeight;
}
function addMessage(message) {
  if (!message || loadedMessages.some(item => String(item.id) === String(message.id))) return;
  loadedMessages.push(message);
  loadedMessages.sort((a, b) => Number(a.id) - Number(b.id));
  if (loadedMessages.length > 60) loadedMessages = loadedMessages.slice(-60);
  renderMessages();
}
function removeMessage(id) {
  loadedMessages = loadedMessages.filter(message => String(message.id) !== String(id));
  renderMessages();
}
function showBackendMessage(title, detail) {
  const box = document.createElement("div");
  box.className = "empty-state";
  const icon = document.createElement("div");
  icon.className = "empty-illustration";
  icon.textContent = "🌿";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const text = document.createElement("p");
  text.textContent = detail;
  box.append(icon, heading, text);
  feed.replaceChildren(box);
}
function setRoomUI(room) {
  const meta = ROOM_META[room];
  $("#active-room-icon").textContent = meta.icon;
  $("#active-room-name").textContent = meta.name;
  $("#room-topic").textContent = meta.topic;
  $("#breadcrumb-room").textContent = meta.name.toUpperCase();
  document.querySelectorAll("[data-room]").forEach(button => button.classList.toggle("active", button.dataset.room === room));
  document.title = meta.name + " — YapYard";
}
function renderCounts() {
  const total = Object.values(roomCounts).reduce((sum, count) => sum + count, 0);
  $("#online-total").textContent = String(total);
  for (const [room, count] of Object.entries(roomCounts)) {
    const element = $("#count-" + room);
    if (element) element.textContent = String(count);
  }
}
async function refreshPresence() {
  if (!API_BASE_URL) return;
  try {
    const data = await api("/api/presence");
    Object.assign(roomCounts, data.counts || {});
    renderCounts();
  } catch (_) {
    // Presence is a convenience; a temporary count failure must not interrupt chat.
  }
}
async function loadMessages() {
  const data = await api("/api/messages?room=" + encodeURIComponent(activeRoom));
  const combined = new Map(loadedMessages.map(message => [String(message.id), message]));
  for (const message of data.messages || []) combined.set(String(message.id), message);
  loadedMessages = Array.from(combined.values()).sort((a, b) => Number(a.id) - Number(b.id)).slice(-60);
  renderMessages();
}
function closeRoomConnections() {
  clearTimeout(reconnectTimer);
  clearInterval(fallbackTimer);
  if (socket) {
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
    socket = null;
  }
}
function connectRoomSocket(room) {
  if (!API_BASE_URL) return;
  const socketUrl = API_BASE_URL.replace(/^https:/, "wss:").replace(/^http:/, "ws:").replace(/\/+$/, "") + "/api/ws?room=" + encodeURIComponent(room);
  try {
    socket = new WebSocket(socketUrl);
  } catch (_) {
    scheduleReconnect(room);
    return;
  }
  socket.addEventListener("open", () => {
    reconnectDelay = 2000;
    $("#message-total").textContent = loadedMessages.length + " recent messages · live";
    clearInterval(fallbackTimer);
  });
  socket.addEventListener("message", event => {
    let data;
    try { data = JSON.parse(event.data); } catch (_) { return; }
    if (data.type === "message" && data.message) addMessage(data.message);
    if (data.type === "remove") removeMessage(data.id);
    if (data.type === "presence") {
      roomCounts[room] = Number(data.count) || 0;
      renderCounts();
    }
  });
  socket.addEventListener("close", () => scheduleReconnect(room));
  socket.addEventListener("error", () => {
    try { socket.close(); } catch (_) {}
  });
}
function scheduleReconnect(room) {
  if (manualRoomChange || room !== activeRoom || reconnectTimer) return;
  $("#message-total").textContent = "Reconnecting to live chat…";
  fallbackTimer = setInterval(() => {
    if (room === activeRoom) loadMessages().catch(() => {});
  }, 20000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (room === activeRoom) connectRoomSocket(room);
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 30000);
}
async function joinRoom(room) {
  if (!ROOM_META[room]) return;
  manualRoomChange = true;
  closeRoomConnections();
  activeRoom = room;
  loadedMessages = [];
  renderMessages();
  setRoomUI(room);
  manualRoomChange = false;

  if (!API_BASE_URL) {
    showBackendMessage("The chat garden is ready for its backend.", "The free Cloudflare chat service still needs to be connected. The existing site and room layout are in place.");
    return;
  }

  try {
    connectRoomSocket(room);
    await loadMessages();
    refreshPresence();
  } catch (error) {
    showBackendMessage("Couldn't load this room.", "The chat service couldn't be reached. Please check your connection and reload the page.");
    showToast(error.message);
  }
}
function hasPrivateContact(value) {
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const link = /\b(?:https?:\/\/|www\.)\S+/i;
  const phone = /(?:\+?\d[\d\s().-]{7,}\d)/;
  return email.test(value) || link.test(value) || phone.test(value);
}
async function sendMessage(event) {
  event.preventDefault();
  if (!API_BASE_URL) return showToast("The free chat backend is not connected yet.");
  if (!nickname) return openNameDialog();
  const value = messageInput.value.trim();
  if (!value) return;
  if (value.length > MAX_MESSAGE) return showToast("That message is a bit too long.");
  if (hasPrivateContact(value)) return showToast("For everyone's privacy, don't post links or contact details.");
  sendButton.disabled = true;
  try {
    const data = await api("/api/messages", {
      method: "POST",
      body: JSON.stringify({ room: activeRoom, username: nickname, message: value, sessionId })
    });
    addMessage(data.message);
    messageInput.value = "";
    updateCounter();
  } catch (error) {
    showToast(error.message || "Your message couldn't be sent. Please try again.");
  } finally {
    sendButton.disabled = false;
    messageInput.focus();
  }
}
async function submitReport(event) {
  event.preventDefault();
  if (!API_BASE_URL || !pendingReportId) {
    $("#report-dialog").close();
    return showToast("Reports will work once the free backend is connected.");
  }
  try {
    await api("/api/reports", {
      method: "POST",
      body: JSON.stringify({ messageId: pendingReportId, reason: $("#report-reason").value, sessionId })
    });
    $("#report-dialog").close();
    showToast("Thanks. Your report has been sent to the site owner.");
  } catch (error) {
    showToast(error.message || "Couldn't send that report. Please try again.");
  } finally {
    pendingReportId = null;
  }
}
function updateCounter() {
  $("#char-counter").textContent = messageInput.value.length + " / " + MAX_MESSAGE;
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 100) + "px";
}
function initialize() {
  setTheme(localStorage.getItem(STORAGE.theme) || "light");
  updateNicknameUI();
  document.querySelectorAll(".room-link, #mobile-room-shortcuts [data-room]").forEach(button => button.addEventListener("click", () => {
    joinRoom(button.dataset.room);
    $("#sidebar").classList.remove("open");
  }));
  $("#edit-name").addEventListener("click", openNameDialog);
  $("#composer-edit").addEventListener("click", openNameDialog);
  $("#name-form").addEventListener("submit", event => {
    event.preventDefault();
    const nextName = cleanNickname($("#nickname-input").value);
    if (!validNickname(nextName)) return showToast("Use 2–20 letters, numbers, spaces or underscores.");
    nickname = nextName;
    localStorage.setItem(STORAGE.name, nickname);
    updateNicknameUI();
    $("#name-dialog").close();
    showToast("Nickname saved. Welcome to the yard!");
  });
  $("#message-form").addEventListener("submit", sendMessage);
  messageInput.addEventListener("input", updateCounter);
  messageInput.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("#message-form").requestSubmit();
    }
  });
  $("#message-search").addEventListener("input", renderMessages);
  $("#report-form").addEventListener("submit", submitReport);
  $("#theme-toggle").addEventListener("click", () => setTheme(document.body.classList.contains("dark") ? "light" : "dark"));
  $("#menu-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#about-button").addEventListener("click", () => $("#about-dialog").showModal());
  $("#close-about").addEventListener("click", () => $("#about-dialog").close());
  $("#close-about-bottom").addEventListener("click", () => $("#about-dialog").close());
  if (!nickname) openNameDialog();
  joinRoom(activeRoom);
  presenceTimer = setInterval(refreshPresence, 45000);
  window.addEventListener("beforeunload", closeRoomConnections);
}
initialize();
