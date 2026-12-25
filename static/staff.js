import { api, element, formatDeadline, partRow } from "./common.js";

const list = document.getElementById("requests");
const emails = document.getElementById("emails");
const message = document.getElementById("message");

async function decide(reference, decision) {
  message.textContent = "";
  try {
    await api(`/requests/${reference}/decision`, { decision });
  } catch (error) {
    message.textContent = error.message;
  }
  await refresh();
}

function requestCard(request) {
  const card = element("article", "", "card");
  card.append(
    element("span", request.status.toUpperCase(), "tag"),
    element("h2", `${request.reference} · ${request.guest_name}`),
    element("p", `${request.guest_email} · ${request.guest_phone} · ${request.guests} guest(s) · answer by ${formatDeadline(request.reply_by)} Zanzibar time`, "muted"),
    ...request.option.parts.map((part, index) => partRow(part, index + 1)),
    element("strong", `Total USD ${request.option.total_usd}`),
  );
  if (request.note) card.append(element("p", request.note, request.status === "attention" ? "error" : "muted"));
  if (request.status === "pending") {
    const actions = element("div", "", "actions");
    for (const [label, decision, style] of [["Accept", "accept", ""], ["Decline", "decline", "secondary"]]) {
      const button = element("button", label, style);
      button.addEventListener("click", () => decide(request.reference, decision));
      actions.append(button);
    }
    card.append(actions);
  }
  return card;
}

function emailCard(mail) {
  const card = element("details", "", "card");
  card.append(element("summary", `To ${mail.to}: ${mail.subject}`), element("pre", mail.body));
  card.querySelector("pre").style.whiteSpace = "pre-wrap";
  return card;
}

async function refresh() {
  const [requests, sent] = await Promise.all([api("/requests"), api("/emails")]);
  list.replaceChildren(...(requests.length ? requests.map(requestCard) : [element("p", "No requests yet.", "muted")]));
  emails.replaceChildren(...(sent.length ? sent.map(emailCard) : [element("p", "No emails yet.", "muted")]));
}

document.getElementById("reset").addEventListener("click", async () => {
  await api("/reset", {});
  await refresh();
});

await refresh();
setInterval(refresh, 5000);
