// Builds the structured "Copy for AI" prompt for a chosen state (or DC) from data/programs/<st>.json and us.json.
// Pure ES module (no DOM), shared by the browser pages and unit tests.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

import { IMMIGRATION, noticeDate, noticeText, noticesFor } from "./notices.js";

export const SITE = "https://benefits.usefulailab.org";

export const CATEGORY = {
  food: "Food",
  health: "Health care",
  cash: "Cash help",
  housing: "Housing",
  energy: "Energy bills",
  "child-care": "Child care",
  "tax-credit": "Tax credits",
  disability: "Disability",
  senior: "Older adults",
  veterans: "Veterans",
  education: "Education",
  "phone-internet": "Phone and internet",
  transportation: "Transportation",
  employment: "Jobs and unemployment",
};

// Only federal pages that list each state's office or program qualify as fallback links for unconfirmed state records.
export const FINDERS = new Set([
  "us-tanf",
  "us-liheap",
  "us-ccdf",
  "us-head-start",
  "us-snap",
  "us-housing-choice-vouchers",
  "us-public-housing",
  "us-unemployment-insurance",
  "us-summer-ebt",
]);

// Federal programs that people get through their state's own version, so the state's record can stand in for the
// federal one. Every other federal program stays listed next to any state record that links to it (DECISIONS D37).
export const STATE_RUN_FEDERAL = new Set([
  "us-snap",
  "us-medicaid",
  "us-chip",
  "us-tanf",
  "us-ccdf",
  "us-liheap",
  "us-unemployment-insurance",
]);

// Federal programs that state records link to but never replace: the state's is an add-on or a separate program.
export const KEEP_FEDERAL = new Set([
  "us-ssi", // state supplements are paid on top of SSI
  "us-eitc", // state EITCs are separate credits
  "us-ctc", // state child credits are separate credits
  "us-school-meals", // state money widens the federal program
  "us-head-start", // Washington's ECEAP is a separate preschool program
  "us-aca-premium-tax-credit", // Marketplace records say where to buy; the credit and its income rule are federal
]);

// State records linked to a state-run program that are only a part of it, so the federal record stays.
export const NOT_THE_STATE_VERSION = new Set([
  "ca-calworks-child-care", // only for current and former CalWORKs families
  "mi-home-heating-credit", // a tax credit partly paid by LIHEAP
]);

export const CONFIDENCE_SHORT = {
  confirmed: "Checked",
  partial: "Partly checked",
  unconfirmed: "Unconfirmed",
};

/**
 * The one date every list row, prompt and download shows for a program (lab rule 38).
 * "Checked": its facts were read on the official page. "Link checked": only that the official link opened.
 */
export function entryDate(p) {
  if (p.confidence === "confirmed" && p.last_checked) return `Checked ${p.last_checked}`;
  if (p.confidence !== "unconfirmed" && p.apply?.check?.result === "ok" && p.apply.check.date) return `Link checked ${p.apply.check.date}`;
  return "Not checked yet";
}

/** Income measures in plain words, after "N%". */
export const MEASURE = {
  "federal-poverty-guideline": "of the poverty line",
  "state-median-income": "of state median income",
  "area-median-income": "of area median income",
};

/** Official link for a program: its own apply URL, else a federal state-office finder, else its agency or page URL. */
export function programApplyLink(p, federalById) {
  if (p.apply?.url) return { url: p.apply.url, site: p.apply.site || p.agency?.name || "Official site", kind: "apply" };
  const fed = p.federal_program && FINDERS.has(p.federal_program) && federalById.get(p.federal_program);
  if (fed?.apply?.url) return { url: fed.apply.url, site: fed.apply.site || "Federal state finder", kind: "finder" };
  if (p.agency?.url) return { url: p.agency.url, site: p.agency.name || "Agency", kind: "agency" };
  return { url: `${SITE}/programs/${p.id}/`, site: "Program details", kind: "page" };
}

const replacesFederal = (p) =>
  p.status !== "ended" && !p.locality && STATE_RUN_FEDERAL.has(p.federal_program) && !NOT_THE_STATE_VERSION.has(p.id);

/** Ids of the federal programs whose state-run version is in this state's records. */
export function replacedFederalIds(stateDoc) {
  return new Set((stateDoc.programs || []).filter(replacesFederal).map((p) => p.federal_program));
}

/** Selects active state/local programs and non-duplicate federal programs for a state, applying optional filters. */
export function selectPrograms(stateDoc, usDoc, { category = "", checkedOnly = false } = {}) {
  const match = (p) =>
    p.status !== "ended" &&
    (!category || (p.categories || []).includes(category)) &&
    (!checkedOnly || p.confidence !== "unconfirmed");

  const allActiveState = (stateDoc.programs || []).filter((p) => p.status !== "ended");
  const coveredFederal = replacedFederalIds(stateDoc);
  const stateMatched = allActiveState.filter(match);
  const statePrograms = stateMatched.filter((p) => !p.locality);
  const localPrograms = stateMatched.filter((p) => !!p.locality);
  const federalPrograms = (usDoc.programs || []).filter((p) => !coveredFederal.has(p.id) && match(p));
  const notOffered = stateDoc.not_offered || [];
  const latestChecked = [...stateMatched, ...federalPrograms].reduce(
    (max, p) => (p.last_checked && p.last_checked > max ? p.last_checked : max),
    "2000-01-01"
  );

  return {
    statePrograms,
    localPrograms,
    federalPrograms,
    notOffered,
    total: statePrograms.length + localPrograms.length + federalPrograms.length,
    latestChecked,
  };
}

/** True when a state's version of a federal program has no limit of its own on record, though the federal one has a limit. */
export function limitVaries(p, federal) {
  return !p.eligibility?.income_limit && replacesFederal(p) && !!federal?.eligibility?.income_limit;
}

function compactSummary(p, federalById) {
  const parts = [];
  if (p.name?.plain) parts.push(p.name.plain);
  // Only the record's own limit. A federal limit on a state's record would be wrong wherever the state sets its own.
  const il = p.eligibility?.income_limit;
  if (il?.percent != null) {
    const bits = [il.note?.replace(/\.$/, ""), il.checked && `checked ${il.checked}`].filter(Boolean);
    const note = bits.length ? ` (${bits.join("; ")})` : "";
    parts.push(`income up to ${il.percent}% ${MEASURE[il.measure]}${note}`);
  }
  const amt = p.benefit?.amount;
  if (amt?.max != null && amt.period) {
    const max = `$${Number(amt.max).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
    parts.push(`up to ${max}/${amt.period}`);
  }
  let text = parts.join("; ");
  const wantsWho = text.length < 48;
  if (limitVaries(p, federalById.get(p.federal_program))) {
    text = `${text}; income limit varies, check the official site`;
  }
  if (wantsWho && p.who && !/^People in .+ who meet the program's rules\.?$/.test(p.who)) {
    const shortWho = p.who.length > 90 ? `${p.who.slice(0, 87).replace(/\s+\S*$/, "")}...` : p.who;
    if (!text.toLowerCase().includes(shortWho.slice(0, 20).toLowerCase())) text = `${text}. ${shortWho}`;
  }
  return text;
}

function displayName(p) {
  let name = p.name.official;
  if (p.name.also_known_as?.length) name += ` (${p.name.also_known_as.slice(0, 2).join(", ")})`;
  if (p.locality) name += ` [${p.locality}]`;
  return name;
}

function toRow(p, federalById) {
  const link = programApplyLink(p, federalById);
  const linkText = link.kind === "finder" ? `${link.url} (state finder)` : link.url;
  return [
    displayName(p),
    CATEGORY[p.categories[0]] || p.categories[0],
    compactSummary(p, federalById),
    linkText,
    p.confidence === "unconfirmed" ? "Unconfirmed. Not checked yet" : entryDate(p),
  ];
}

/** Builds a view object compatible with LabAiCopy.build(view). */
export function buildPromptView(stateDoc, usDoc, opts = {}) {
  const { category = "", checkedOnly = false, pageUrl, today } = opts;
  const st = stateDoc.jurisdiction;
  const lc = st.toLowerCase();
  const stateName = stateDoc.jurisdiction_name;
  const federalById = new Map((usDoc.programs || []).map((p) => [p.id, p]));
  const selected = selectPrograms(stateDoc, usDoc, { category, checkedOnly });
  const stateRows = [...selected.statePrograms, ...selected.localPrograms];
  const filterBits = [];
  if (category) filterBits.push(`category: ${CATEGORY[category] || category}`);
  if (checkedOnly) filterBits.push("checked official records only");
  const filterNote = filterBits.length ? ` (filtered: ${filterBits.join(", ")})` : "";

  const url = pageUrl || `${SITE}/${lc}/`;
  const blocks = [
    {
      heading: "How to help me sort through these",
      lines: [
        "1. Ask me a few simple questions about my household first (in plain language, a small group at a time): ages of adults and children, whether anyone is pregnant, 65+, disabled, a veteran, or a student, rough monthly or yearly household income, rent/utility/child care costs, and whether we have health coverage.",
        "2. Using my answers and the programs below, group them into: (a) Best bets to apply for first, (b) Worth checking, and (c) Probably doesn't apply — with a short plain-language reason for each.",
        "3. Include the exact official link from the table for each program (never invent a URL), list common documents to gather, and remind me that applying is free and only the agency can decide.",
        "4. Mark any program listed as Unconfirmed as a lead to verify on the agency's site first.",
        "5. Never rule me out because of an income limit that isn't listed here, or that you remember from elsewhere. When a program lists no limit or says it varies, keep it as worth checking and point me to its official link. Listed SNAP limits may not apply if someone is 60 or older or disabled: keep SNAP as worth checking.",
        "6. Don't ask for my name, Social Security number, account numbers or address, and tell me to leave them out if I offer them.",
      ],
    },
  ];
  blocks.push({
    heading: "If someone in my family isn't a U.S. citizen",
    lines: [
      "Don't ask for anyone's immigration status and don't give immigration advice. If I bring it up, share only these facts and send me to the free legal help listed.",
      ...IMMIGRATION.points.filter((p) => p.prompt).map((p) => `- ${p.text} (${p.source.url})`),
      `(${noticeDate(IMMIGRATION)}. All facts and sources: ${SITE}/${lc}/#immigration)`,
    ],
  });
  const notices = noticesFor(st, today);
  if (notices.length) {
    blocks.push({
      heading: "Dates that matter now",
      lines: notices.map((n) => `- ${n.title}: ${noticeText(n)} (${noticeDate(n)}: ${n.source.url})`),
    });
  }

  if (stateRows.length || selected.notOffered.length) {
    blocks.push({
      heading: `${stateName} state and local programs (${stateRows.length})`,
      lines: selected.notOffered.map((n) => `Note: ${n.note} (${n.last_checked ? `Checked ${n.last_checked}` : "Not checked yet"})`),
      table: stateRows.length
        ? {
            head: ["Program", "Category", "What it is / key rules", "Official link", "Status"],
            rows: stateRows.map((p) => toRow(p, federalById)),
            noun: "state programs",
          }
        : undefined,
    });
  }

  if (selected.federalPrograms.length) {
    blocks.push({
      heading: `Federal programs available in ${stateName} (${selected.federalPrograms.length})`,
      table: {
        head: ["Program", "Category", "What it is / key rules", "Official link", "Status"],
        rows: selected.federalPrograms.map((p) => toRow(p, federalById)),
        noun: "federal programs",
      },
    });
  }

  return {
    intro: `Public benefit programs and tax credits for ${stateName}${filterNote} from Benefits Finder (Useful AI Lab): ${stateRows.length} state/local programs and ${selected.federalPrograms.length} additional federal programs.`,
    url,
    blocks,
    sources: [
      `Benefits Finder open database (CC BY 4.0): ${SITE}/data/`,
      `${stateName} page: ${SITE}/${lc}/`,
      `${stateName} JSON: ${SITE}/data/programs/${lc}.json`,
      `Federal JSON: ${SITE}/data/programs/us.json`,
      `All programs directory: ${SITE}/programs/`,
    ],
    caveats: [
      "Only the agency that runs a program can decide whether a household qualifies. Applying for public benefits is always free.",
      "Status meanings: Checked = read on the official site that day; Link checked = the official link opened that day, but some details come from federal rules or PolicyEngine; Not checked yet = nobody has opened the official page or it refuses automated checks; Unconfirmed = lead from PolicyEngine (a free, open-source computer model of benefit rules) not yet verified on the agency's site.",
      `Each row has its own date. Confirm current income limits and rules on the official sites.`,
    ],
    question: `Help me sort through these ${stateName} and federal benefit programs. Ask me a few simple questions about my household first, then tell me which programs to apply for or check first, why, and where to apply.`,
    closing:
      "Work from the programs and official links listed here. Never invent URLs or promise eligibility. If a rule or income limit isn't in this list, say so and point to the official link.",
  };
}
