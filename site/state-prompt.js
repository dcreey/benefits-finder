// Mounts the Copy for AI / Ask AI prompt box on static state pages (/<st>/).
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
import { SITE, buildPromptView } from "/prompt-builder.js";
import { CHAT_WARNING, localToday } from "/notices.js";

// The page was built on some earlier day: drop the notices, and the sentences in them, that are past now.
const noticeBox = document.getElementById("notices");
if (noticeBox) {
  for (const p of [...noticeBox.querySelectorAll(".dated"), ...noticeBox.querySelectorAll(".soon")]) if (p.dataset.until < localToday()) p.remove();
  noticeBox.hidden = !noticeBox.querySelector(".dated");
}

const mount = document.getElementById("state-ai-prompt");
if (mount && globalThis.LabAiCopy) {
  const st = (mount.dataset.state || "").toUpperCase();
  const lc = st.toLowerCase();
  Promise.all([fetch("/data/programs/us.json"), fetch(`/data/programs/${lc}.json`)])
    .then(async ([usRes, stRes]) => {
      if (!usRes.ok || !stRes.ok) throw new Error("Failed to load program data");
      const [usDoc, stateDoc] = await Promise.all([usRes.json(), stRes.json()]);
      const pageUrl = `${SITE}/${lc}/`;
      const promptView = buildPromptView(stateDoc, usDoc, { pageUrl });
      const text = globalThis.LabAiCopy.build(promptView);
      const box = globalThis.LabAiCopy.box({
        site: "Benefits Finder",
        url: pageUrl,
        question: promptView.question,
        get: () => text,
      });
      const warning = document.createElement("p");
      warning.className = "notice";
      warning.textContent = CHAT_WARNING;
      mount.replaceChildren(warning, box);
    })
    .catch((err) => {
      console.error(err);
    });
}
