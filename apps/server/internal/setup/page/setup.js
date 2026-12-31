const POLL_MS = 3000;

const byId = (id) => document.getElementById(id);

function show(id) {
  for (const section of document.querySelectorAll("section")) section.hidden = section.id !== id;
}

async function update() {
  let status;
  try {
    status = await (await fetch("api/setup")).json();
  } catch {
    show("stopped");
    return;
  }
  document.title = status.serverName;
  byId("server").textContent = status.serverName;
  byId("computer").textContent = ` on ${status.computerName}`;
  for (const link of document.querySelectorAll(".web-app, .web-app-button"))
    link.href = status.webOrigin;
  for (const link of document.querySelectorAll(".web-app"))
    link.textContent = new URL(status.webOrigin).host;
  byId("offline").hidden = status.connected;
  byId("code").textContent = status.code ?? "";
  byId("move-code").textContent = status.moveCode ?? "";
  byId("security-code").textContent = status.securityCode;
  if (status.paired) show("paired");
  else if (status.moveCode) show("approve-move");
  else if (status.movingIn) show("moving-in");
  else show(status.code ? "unpaired" : "connecting");
}

for (;;) {
  await update();
  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
}
