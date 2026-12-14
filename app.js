import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase-config.js";

const ROOM_META = {
  lobby: { name: "The Lobby", icon: "🌱", topic: "The place to say hello.", description: "The place to say hello." },
  gaming: { name: "Gaming", icon: "🕹️", topic: "Games, builds, and your latest wins.", description: "Talk games, share ideas and celebrate your latest wins." },
  art: { name: "Art & making", icon: "🎨", topic: "Show what you're making and get inspired.", description: "Show what you're making and get inspired." },
  music: { name: "Music", icon: "🎧", topic: "Songs, sounds, and good recommendations.", description: "Songs, sounds, and good recommendations." },
  questions: { name: "Questions", icon: "💡", topic: "Curious about something? Ask away.", description: "Curious about something? Ask away." },
  "off-topic": { name: "Off-topic", icon: "🪁", topic: "A little bit of everything else.", description: "A little bit of everything else." }
};
const MAX_MESSAGE = 320;
const STORAGE = { name: "yapyard.nickname", session: "yapyard.session", theme: "yapyard.theme" };
const $ = (selector) => document.querySelector(selector);
const feed = $("#message-feed");
const messageInput = $("#message-input");
const sendButton = $("#send-button");
const toast = $("#toast");

let supabase = null;
let activeRoom = "lobby";
let activeChannel = null;
let presenceChannel = null;
let sessionId = getSessionId();
let nickname = localStorage.getItem(STORAGE.name) || "";
let pendingReportId = null;
let loadedMessages = [];
let toastTimer = null;
let subscribed = false;
const presenceByRoom = Object.fromEntries(Object.keys(ROOM_META).map((room) => [room, 0]));

function getSessionId() {
  let id = localStorage.getItem(STORAGE.session);
  if (!id) {
    id = globalThis.crypto?.randomUUID?.() || "yyyyxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
    localStorage.setItem(STORAGE.session, id);
  }
  return id;
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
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
function escapeText(value) {
  return String(value ?? "");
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
  avatar.textContent = escapeText(message.username).slice(0, 1).toUpperCase();
  const main = document.createElement("div");
  main.className = "message-main";
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const name = document.createElement("span");
  name.className = "message-name";
  name.textContent = escapeText(message.username);
  const time = document.createElement("time");
  time.className = "message-time";
  time.dateTime = message.created_at;
  time.textContent = formatTime(message.created_at);
  meta.append(name, time);
  const body = document.createElement("div");
  body.className = "message-text";
  body.textContent = escapeText(message.message);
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
function renderMessages(messages) {
  const query = $("#message-search").value.trim().toLowerCase();
  const shown = query ? messages.filter(m => (m.username + " " + m.message).toLowerCase().includes(query)) : messages;
  feed.replaceChildren();
  if (!shown.length) {
    const box = document.createElement("div");
    box.className = "empty-state";
    const illustration = document.createElement("div");
    illustration.className = "empty-illustration";
    illustration.textContent = query ? "⌕" : "🌼";
    const title = document.createElement("h3");
    title.textContent = query ? "No matches just yet." : "It's a fresh patch of grass.";
    const description = document.createElement("p");
    description.textContent = query ? "Try another word or clear your search." : "Be the first to say hello in this room. Your message could start a lovely conversation.";
    box.append(illustration, title, description);
    feed.append(box);
  } else {
    const fragment = document.createDocumentFragment();
    shown.forEach(message => fragment.append(makeMessageNode(message)));
    feed.append(fragment);
  }
  $("#message-total").textContent = messages.length ? `${messages.length} recent messages` : "Be the first to say hello";
  feed.scrollTop = feed.scrollHeight;
}
function addMessage(message) {
  if (!message || loadedMessages.some(item => String(item.id) === String(message.id))) return;
  loadedMessages.push(message);
  loadedMessages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (loadedMessages.length > 100) loadedMessages = loadedMessages.slice(-100);
  renderMessages(loadedMessages);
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
  document.title = `${meta.name} — YapYard`;
}
function renderCounts() {
  const total = Object.values(presenceByRoom).reduce((sum, count) => sum + count, 0);
  $("#online-total").textContent = String(total);
  for (const [room, count] of Object.entries(presenceByRoom)) {
    const element = $(`#count-${room}`);
    if (element) element.textContent = String(count);
  }
}
function disconnectRoom() {
  if (activeChannel) supabase?.removeChannel(activeChannel);
  if (presenceChannel) supabase?.removeChannel(presenceChannel);
  activeChannel = null;
  presenceChannel = null;
}
async function joinRoom(room) {
  if (!ROOM_META[room] || room === activeRoom && subscribed) return;
  activeRoom = room;
  setRoomUI(room);
  loadedMessages = [];
  renderMessages([]);
  if (!supabase) {
    showBackendMessage("The chat garden is being planted.", "The live chat database is still being connected. The rooms and interface are ready.");
    return;
  }
  disconnectRoom();
  subscribed = false;
  $("#message-total").textContent = "Connecting to room…";
  try {
    const { data, error } = await supabase.from("yapyard_messages").select("id,room,username,message,created_at").eq("room", room).order("created_at", { ascending: true }).limit(80);
    if (error) throw error;
    loadedMessages = data || [];
    renderMessages(loadedMessages);
    activeChannel = supabase.channel("yapyard-live-" + room)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "yapyard_messages", filter: "room=eq." + room }, payload => addMessage(payload.new))
      .subscribe(status => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          $("#message-total").textContent = loadedMessages.length + " recent messages · live";
        }
      });
    presenceChannel = supabase.channel("yapyard-presence-" + room, { config: { presence: { key: sessionId } } })
      .on("presence", { event: "sync" }, () => {
        const state = presenceChannel.presenceState();
        presenceByRoom[room] = Object.keys(state).length;
        renderCounts();
      })
      .subscribe(async status => {
        if (status === "SUBSCRIBED") {
          await presenceChannel.track({ nickname, joined_at: new Date().toISOString() });
        }
      });
  } catch (error) {
    console.error("YapYard room error:", error);
    showBackendMessage("Couldn't load this room.", "The chat service had a problem. Check your connection and reload the page.");
    showToast("Couldn't connect to the chat room.");
  }
}
function containsContactDetails(value) {
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const url = /\b(?:https?:\/\/|www\.)\S+/i;
  const phone = /(?:\+?\d[\d\s().-]{7,}\d)/;
  return email.test(value) || url.test(value) || phone.test(value);
}
async function sendMessage(event) {
  event.preventDefault();
  if (!supabase) return showToast("The chat backend is still being set up.");
  if (!nickname) return openNameDialog();
  const value = messageInput.value.trim();
  if (!value) return;
  if (value.length > MAX_MESSAGE) return showToast("That message is a bit too long.");
  if (containsContactDetails(value)) return showToast("For everyone's privacy, don't post links or contact details.");
  sendButton.disabled = true;
  try {
    const { error } = await supabase.from("yapyard_messages").insert({
      room: activeRoom, username: nickname, session_id: sessionId, message: value
    });
    if (error) throw error;
    messageInput.value = "";
    updateCounter();
  } catch (error) {
    console.error("YapYard send error:", error);
    showToast(error.message?.includes("rate") ? "Slow down a little before sending again." : "Your message couldn't be sent. Please try again.");
  } finally {
    sendButton.disabled = false;
    messageInput.focus();
  }
}
async function submitReport(event) {
  event.preventDefault();
  if (!supabase || !pendingReportId) {
    $("#report-dialog").close();
    return showToast("Reports will be available when the chat backend is connected.");
  }
  const reason = $("#report-reason").value;
  try {
    const { error } = await supabase.from("yapyard_reports").insert({
      message_id: pendingReportId, reason, reporter_session: sessionId
    });
    if (error) throw error;
    $("#report-dialog").close();
    showToast("Thanks. Your report has been sent to the moderators.");
  } catch (error) {
    console.error("YapYard report error:", error);
    showToast("Couldn't send that report. Please try again.");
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
    if (presenceChannel) presenceChannel.track({ nickname, joined_at: new Date().toISOString() });
    showToast("Nickname saved. Welcome to the yard!");
    if (!supabase) showToast("Nickname saved. The chat backend is being connected.");
  });
  $("#message-form").addEventListener("submit", sendMessage);
  messageInput.addEventListener("input", updateCounter);
  messageInput.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("#message-form").requestSubmit();
    }
  });
  $("#message-search").addEventListener("input", () => renderMessages(loadedMessages));
  $("#report-form").addEventListener("submit", submitReport);
  $("#theme-toggle").addEventListener("click", () => setTheme(document.body.classList.contains("dark") ? "light" : "dark"));
  $("#menu-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#about-button").addEventListener("click", () => $("#about-dialog").showModal());
  $("#close-about").addEventListener("click", () => $("#about-dialog").close());
  $("#close-about-bottom").addEventListener("click", () => $("#about-dialog").close());
  if (!nickname) openNameDialog();
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    showBackendMessage("The chat garden is being planted.", "The public rooms are ready. The separate free live-chat backend still needs to be connected.");
  } else {
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    joinRoom(activeRoom);
  }
}
initialize();
