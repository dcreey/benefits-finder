// Mounts Copy for AI box on static state pages and prunes expired built-in notices. AGPL-3.0.
import { SITE, buildPromptView } from "/prompt-builder.js";
import { CHAT_WARNING, localToday } from "/notices.js";

const noticeBox = document.getElementById("notices");
if (noticeBox) {
  const today = localToday();
  for (const p of [...noticeBox.querySelectorAll(".dated"), ...noticeBox.querySelectorAll(".soon")]) {
    if (p.dataset.until && p.dataset.until < today) p.remove();
  }
  noticeBox.hidden = !noticeBox.querySelector(".dated");
}

const mount = document.getElementById("state-ai-prompt");
const lc = (mount?.dataset.state || "").toLowerCase();
if (mount && globalThis.LabAiCopy && lc) {
  Promise.all([fetch("/data/programs/us.json"), fetch(`/data/programs/${lc}.json`)])
    .then(async ([usRes, stRes]) => {
      if (!usRes.ok || !stRes.ok) throw new Error("Failed to load program data");
      const [usDoc, stateDoc] = await Promise.all([usRes.json(), stRes.json()]);
      const pageUrl = `${SITE}/${lc}/`;
      const promptView = buildPromptView(stateDoc, usDoc, { pageUrl });
      const text = globalThis.LabAiCopy.build(promptView);
      const box = globalThis.LabAiCopy.box({ site: "Benefits Finder", url: pageUrl, question: promptView.question, get: () => text });
      mount.replaceChildren(Object.assign(document.createElement("p"), { className: "notice", textContent: CHAT_WARNING }), box);
    })
    .catch((err) => console.error(err));
}
