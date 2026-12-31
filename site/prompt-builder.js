// Builds the structured "Copy for AI" prompt view for a state from data/programs/<st>.json and us.json. AGPL-3.0.
import { IMMIGRATION, noticeDate, noticeText, noticesFor } from "./notices.js";

export const SITE = "https://benefits.usefulailab.org";

export const CATEGORY = {
  food: "Food", health: "Health care", cash: "Cash help", housing: "Housing", energy: "Energy bills",
  "child-care": "Child care", "tax-credit": "Tax credits", disability: "Disability", senior: "Older adults",
  veterans: "Veterans", education: "Education", "phone-internet": "Phone and internet",
  transportation: "Transportation", employment: "Jobs and unemployment",
};

const idSet = (s) => new Set(s.split(" "));
// Federal pages listing each state's office, used as fallback links for unconfirmed state records.
export const FINDERS = idSet("us-tanf us-liheap us-ccdf us-head-start us-snap us-housing-choice-vouchers us-public-housing us-unemployment-insurance us-summer-ebt");
// Federal programs delivered through a state's own version (state record stands in for federal; DECISIONS D37).
export const STATE_RUN_FEDERAL = idSet("us-snap us-medicaid us-chip us-tanf us-ccdf us-liheap us-unemployment-insurance");
// Federal programs state records link to as add-ons/separate programs, never replaced.
export const KEEP_FEDERAL = idSet("us-ssi us-eitc us-ctc us-school-meals us-head-start us-aca-premium-tax-credit");
// State records covering only a subset of a state-run program, so the federal record stays.
export const NOT_THE_STATE_VERSION = idSet("ca-calworks-child-care mi-home-heating-credit");

export const CONFIDENCE_SHORT = { confirmed: "Checked", partial: "Partly checked", unconfirmed: "Unconfirmed" };
export const MEASURE = { "federal-poverty-guideline": "of the poverty line", "state-median-income": "of state median income", "area-median-income": "of area median income" };

export function entryDate(p) {
  if (p.confidence === "confirmed" && p.last_checked) return `Checked ${p.last_checked}`;
  if (p.confidence !== "unconfirmed" && p.apply?.check?.result === "ok" && p.apply.check.date) return `Link checked ${p.apply.check.date}`;
  return "Not checked yet";
}

export function programApplyLink(p, federalById) {
  if (p.apply?.url) return { url: p.apply.url, site: p.apply.site || p.agency?.name || "Official site", kind: "apply" };
  const fed = p.federal_program && FINDERS.has(p.federal_program) && federalById.get(p.federal_program);
  if (fed?.apply?.url) return { url: fed.apply.url, site: fed.apply.site || "Federal state finder", kind: "finder" };
  if (p.agency?.url) return { url: p.agency.url, site: p.agency.name || "Agency", kind: "agency" };
  return { url: `${SITE}/programs/${p.id}/`, site: "Program details", kind: "page" };
}

const replacesFederal = (p) =>
  p.status !== "ended" && !p.locality && STATE_RUN_FEDERAL.has(p.federal_program) && !NOT_THE_STATE_VERSION.has(p.id);

export const replacedFederalIds = (stateDoc) =>
  new Set((stateDoc.programs || []).filter(replacesFederal).map((p) => p.federal_program));

export function selectPrograms(stateDoc, usDoc, { category = "", checkedOnly = false } = {}) {
  const match = (p) =>
    p.status !== "ended" && (!category || (p.categories || []).includes(category)) && (!checkedOnly || p.confidence !== "unconfirmed");
  const coveredFederal = replacedFederalIds(stateDoc);
  const stateMatched = (stateDoc.programs || []).filter(match);
  const statePrograms = stateMatched.filter((p) => !p.locality);
  const localPrograms = stateMatched.filter((p) => !!p.locality);
  const federalPrograms = (usDoc.programs || []).filter((p) => !coveredFederal.has(p.id) && match(p));
  const latestChecked = [...stateMatched, ...federalPrograms].reduce((max, p) => (p.last_checked && p.last_checked > max ? p.last_checked : max), "2000-01-01");
  return { statePrograms, localPrograms, federalPrograms, notOffered: stateDoc.not_offered || [], total: stateMatched.length + federalPrograms.length, latestChecked };
}

export const limitVaries = (p, federal) =>
  !p.eligibility?.income_limit && replacesFederal(p) && !!federal?.eligibility?.income_limit;

function compactSummary(p, federalById) {
  const parts = [];
  if (p.name?.plain) parts.push(p.name.plain);
  // Only show the record's own limit; a federal limit on a state record would be wrong when the state sets its own.
  const il = p.eligibility?.income_limit;
  if (il?.percent != null) {
    const bits = [il.note?.replace(/\.$/, ""), il.checked && `checked ${il.checked}`].filter(Boolean);
    const measure = MEASURE[il.measure] || il.measure;
    parts.push(`income up to ${il.percent}%${measure ? ` ${measure}` : ""}${bits.length ? ` (${bits.join("; ")})` : ""}`);
  }
  const amt = p.benefit?.amount;
  if (amt?.max != null && amt.period) parts.push(`up to $${Number(amt.max).toLocaleString("en-US", { maximumFractionDigits: 0 })}/${amt.period}`);
  let text = parts.join("; ");
  const wantsWho = text.length < 48;
  if (limitVaries(p, federalById.get(p.federal_program))) text = [text, "income limit varies, check the official site"].filter(Boolean).join("; ");
  if (wantsWho && p.who && !/^People in .+ who meet the program's rules\.?$/.test(p.who)) {
    const shortWho = p.who.length > 90 ? `${p.who.slice(0, 87).replace(/\s+\S*$/, "")}...` : p.who;
    if (!text.toLowerCase().includes(shortWho.slice(0, 20).toLowerCase())) text = [text, shortWho].filter(Boolean).join(". ");
  }
  return text;
}

function toRow(p, federalById) {
  const link = programApplyLink(p, federalById);
  const aka = p.name.also_known_as?.length ? ` (${p.name.also_known_as.slice(0, 2).join(", ")})` : "";
  return [
    `${p.name.official}${aka}${p.locality ? ` [${p.locality}]` : ""}`,
    CATEGORY[p.categories[0]] || p.categories[0],
    compactSummary(p, federalById),
    link.kind === "finder" ? `${link.url} (state finder)` : link.url,
    p.confidence === "unconfirmed" ? "Unconfirmed. Not checked yet" : entryDate(p),
  ];
}

export function buildPromptView(stateDoc, usDoc, { category = "", checkedOnly = false, pageUrl, today } = {}) {
  const st = stateDoc.jurisdiction;
  const lc = st.toLowerCase();
  const stateName = stateDoc.jurisdiction_name;
  const federalById = new Map((usDoc.programs || []).map((p) => [p.id, p]));
  const selected = selectPrograms(stateDoc, usDoc, { category, checkedOnly });
  const stateRows = [...selected.statePrograms, ...selected.localPrograms];
  const filterBits = [category && `category: ${CATEGORY[category] || category}`, checkedOnly && "checked official records only"].filter(Boolean);
  const filterNote = filterBits.length ? ` (filtered: ${filterBits.join(", ")})` : "";
  const head = ["Program", "Category", "What it is / key rules", "Official link", "Status"];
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
    {
      heading: "If someone in my family isn't a U.S. citizen",
      lines: [
        "Don't ask for anyone's immigration status and don't give immigration advice. If I bring it up, share only these facts and send me to the free legal help listed.",
        ...IMMIGRATION.points.filter((p) => p.prompt).map((p) => `- ${p.text} (${p.source.url})`),
        `(${noticeDate(IMMIGRATION)}. All facts and sources: ${SITE}/${lc}/#immigration)`,
      ],
    },
  ];
  const notices = noticesFor(st, today);
  if (notices.length) blocks.push({ heading: "Dates that matter now", lines: notices.map((n) => `- ${n.title}: ${noticeText(n)} (${noticeDate(n)}: ${n.source.url})`) });
  if (stateRows.length || selected.notOffered.length) {
    blocks.push({
      heading: `${stateName} state and local programs (${stateRows.length})`,
      lines: selected.notOffered.map((n) => `Note: ${n.note} (${n.last_checked ? `Checked ${n.last_checked}` : "Not checked yet"})`),
      table: stateRows.length ? { head, rows: stateRows.map((p) => toRow(p, federalById)), noun: "state programs" } : undefined,
    });
  }
  if (selected.federalPrograms.length) {
    blocks.push({
      heading: `Federal programs available in ${stateName} (${selected.federalPrograms.length})`,
      table: { head, rows: selected.federalPrograms.map((p) => toRow(p, federalById)), noun: "federal programs" },
    });
  }
  return {
    intro: `Public benefit programs and tax credits for ${stateName}${filterNote} from Benefits Finder (Useful AI Lab): ${stateRows.length} state/local programs and ${selected.federalPrograms.length} additional federal programs.`,
    url: pageUrl || `${SITE}/${lc}/`,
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
      "Each row has its own date. Confirm current income limits and rules on the official sites.",
    ],
    question: `Help me sort through these ${stateName} and federal benefit programs. Ask me a few simple questions about my household first, then tell me which programs to apply for or check first, why, and where to apply.`,
    closing: "Work from the programs and official links listed here. Never invent URLs or promise eligibility. If a rule or income limit isn't in this list, say so and point to the official link.",
  };
}
