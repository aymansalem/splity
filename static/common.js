import { demoApi } from "./demo-api.js";

export function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

export function formatDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function formatDeadline(value) {
  return new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function partRow(part, number) {
  const row = element("div", "", "part");
  const detail = element("div");
  detail.append(
    element("strong", `${part.room_type}, ${part.hotel}`),
    element("p", `${formatDate(part.check_in)} → ${formatDate(part.check_out)} · ${part.nights} nights · USD ${part.price_usd}`, "muted"),
  );
  row.append(element("span", String(number), "dot"), detail);
  return row;
}

export const api = demoApi;
