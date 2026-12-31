// Dated notices and immigration note (shared by browser pages, build, and tests). AGPL-3.0.

export const CHAT_WARNING =
  "What you type into an AI chat goes to the company that runs it. Leave out names, Social Security numbers, account numbers and your address. Your state, ages and rough income are enough.";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return "";
  const [y, mo, d] = m.slice(1).map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? `${MONTHS[mo - 1]} ${d}, ${y}` : "";
}

export const localToday = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

const READ = { checked: "2026-12-30", by: "an AI model" };
const HEALTHCARE = { title: "HealthCare.gov", url: "https://www.healthcare.gov/quick-guide/dates-and-deadlines/" };
const LATER =
  "After the last day you can sign up only after certain life changes, such as losing other coverage. Medicaid and CHIP take applications all year.";
const enroll = (until, text, title, url) => ({ until, text: `${text} ${LATER}`, source: { title, url }, ...READ });
const jan15 = (title, url) => enroll("2027-01-15", "Sign-up for 2027 health plans ends January 15, 2027.", title, url);
const HEALTHCARE_STATES = new Set("AK AL AR AZ DE FL HI IA IN KS LA MI MO MS MT NC ND NE NH OH OK SC SD TN TX UT WI WV WY".split(" "));
const FEB = "Sign up by January 15, 2027 for coverage that starts February 1.";
// State pages give a date for February coverage without confirming a final cutoff, so don't call it the last day.
const startsFeb = (text, title, url) => ({
  until: "2027-01-31",
  text: `${text} We don't know if you can still sign up after that, so check the official site. Medicaid and CHIP take applications all year.`,
  source: { title, url },
  ...READ,
});
const OWN = {
  CO: jan15("Connect for Health Colorado", "https://connectforhealthco.com/"),
  CT: jan15("Access Health CT", "https://www.accesshealthct.com/"),
  GA: jan15("Georgia Access", "https://georgiaaccess.gov/"),
  IL: jan15("Get Covered Illinois", "https://getcovered.illinois.gov/"),
  ME: startsFeb(FEB, "CoverME.gov", "https://www.coverme.gov/"),
  MN: startsFeb(FEB, "MNsure", "https://www.mnsure.org/"),
  NY: startsFeb(FEB, "NY State of Health", "https://nystateofhealth.ny.gov/"),
  WA: startsFeb(FEB, "Washington Healthplanfinder", "https://www.wahealthplanfinder.org/"),
  NJ: startsFeb("Sign up by January 31, 2027 for coverage that starts February 1.", "Get Covered New Jersey", "https://nj.gov/getcoverednj/"),
  NV: enroll("2027-01-31", "Sign-up for 2027 health plans was extended to January 31, 2027.", "Nevada Health Link", "https://nevadahealthlink.com/"),
  VA: enroll("2027-01-29", "Sign-up for 2027 health plans ends January 29, 2027.", "Virginia's Insurance Marketplace", "https://www.marketplace.virginia.gov/"),
  ID: enroll("2027-01-31", "Idaho's sign-up for 2027 health plans ended December 18, 2026.", "Your Health Idaho", "https://yourhealthidaho.org/"),
};
// Own-Marketplace states whose final cutoff isn't confirmed: say unknown, never guess (rule 37).
const UNKNOWN = {
  CA: ["Covered California", "https://www.coveredca.com/"],
  DC: ["DC Health Link", "https://www.dchealthlink.com/"],
  KY: ["kynect", "https://kynect.ky.gov/healthcoverage"],
  MA: ["Massachusetts Health Connector", "https://www.mahealthconnector.org/"],
  MD: ["Maryland Health Connection", "https://www.marylandhealthconnection.gov/"],
  NM: ["BeWell New Mexico", "https://bewellnm.com/open-enrollment/", "Its page gives both January 15 and January 31."],
  OR: ["Oregon Health Insurance Marketplace", "https://healthcare.oregon.gov/marketplace/Pages/index.aspx"],
  PA: ["Pennie", "https://pennie.com/"],
  RI: ["HealthSource RI", "https://healthsourceri.com/"],
  VT: ["Vermont Health Connect", "https://info.healthconnect.vermont.gov/"],
};

const DEC_31_STATES = { IL: "Illinois", NV: "Nevada", NJ: "New Jersey", VA: "Virginia", WA: "Washington" };
const DEC_31 = "Sign up by December 31, 2026 for coverage that starts January 1, 2027.";
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);
function soonFor(st) {
  if (DEC_31_STATES[st]) return [{ until: "2026-12-31", text: DEC_31 }];
  if (st === "CA") return [{ until: "2026-12-31", text: "Covered California's home page says to apply by December 31." }];
  const feb = { until: "2027-01-15", text: st ? FEB : `On HealthCare.gov, ${lowerFirst(FEB)}` };
  if (!st) {
    const names = Object.values(DEC_31_STATES);
    return [{ until: "2026-12-31", text: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}: ${lowerFirst(DEC_31)}` }, feb];
  }
  return HEALTHCARE_STATES.has(st) ? [feb] : [];
}

function enrollmentNotice(st) {
  const base = { id: "enrollment", title: "Health plan sign-up" };
  if (HEALTHCARE_STATES.has(st)) return { ...base, ...enroll("2027-01-31", "HealthCare.gov sign-up for 2027 health plans ends January 31, 2027.", HEALTHCARE.title, HEALTHCARE.url) };
  if (OWN[st]) return { ...base, ...OWN[st] };
  if (UNKNOWN[st]) {
    const [title, url, extra] = UNKNOWN[st];
    return {
      ...base, until: "2027-01-31",
      text: `We don't know the last day to sign up for a 2027 plan here.${extra ? ` ${extra}` : ""} Some states stop on January 15, so check the official site now. Medicaid and CHIP take applications all year.`,
      source: { title, url }, ...(extra || soonFor(st).length ? READ : { checked: null }),
    };
  }
  return { ...base, ...enroll("2027-01-31", "HealthCare.gov sign-up for 2027 health plans ends January 31, 2027. States with their own Marketplace can stop earlier, several on January 15: pick your state to see.", HEALTHCARE.title, HEALTHCARE.url) };
}

const LAW = { title: "Public Law 119-21, section 71119", url: "https://www.govinfo.gov/content/pkg/PLAW-119publ21/html/PLAW-119publ21.htm" };
const WORK_RULES =
  "It covers adults 19 to 64 who get Medicaid through their state's expansion or a similar program. If your state has neither, the rule doesn't apply there. They must show 80 hours a month of work, volunteering or a work program, or school at least half-time, or enough income. " +
  "Main exemptions: people who are pregnant or recently gave birth, on Medicare, caring for a child 13 or younger or a disabled person, disabled or with serious health needs, in drug or alcohol treatment, Native American, or a veteran rated totally disabled, and people already meeting SNAP or TANF work rules. " +
  "You can still apply. Open every letter from your Medicaid office: you get 30 days to answer before coverage stops.";
function medicaidNotice(st) {
  const base = { id: "medicaid-work", title: "New Medicaid work rules", until: "2027-06-30", ...READ };
  if (st === "AK") return { ...base, text: "Alaska has federal approval to delay the new Medicaid work rules through June 30, 2027. Some adults will still have to renew every six months, starting January 1, 2027. You can still apply.", source: { title: "Alaska Department of Health", url: "https://health.alaska.gov/en/education/stay-covered-by-medicaid/" } };
  return { ...base, text: `A new work rule for some adults on Medicaid starts by January 1, 2027. States can start earlier, or get federal approval to start later, so ask your state's Medicaid office. ${WORK_RULES}`, source: LAW };
}

export function noticesFor(st, today = localToday()) {
  const code = (st || "").toUpperCase();
  return [{ ...enrollmentNotice(code), soon: soonFor(code) }, { ...medicaidNotice(code), soon: [] }]
    .filter((n) => today <= n.until)
    .map((n) => ({ ...n, soon: n.soon.filter((s) => today <= s.until) }));
}

export const noticeText = (n) => [...n.soon.map((s) => s.text), n.text].join(" ");

export const IMMIGRATION = {
  title: "If someone in your family isn't a U.S. citizen",
  points: [
    {
      text: "Families with different immigration statuses can apply for just the members who qualify. For Medicaid, CHIP and Marketplace plans, agencies can't require the status of family members who aren't applying.",
      source: { title: "HealthCare.gov: immigrant families", url: "https://www.healthcare.gov/immigrants/immigrant-families/" },
    },
    {
      text: "From January 1, 2027, only green card holders, Cuban or Haitian entrants, and Compact of Free Association (COFA) migrants can get help paying for a Marketplace plan. People with some other statuses can still buy one.",
      source: { title: "HealthCare.gov: immigration status", url: "https://www.healthcare.gov/immigrants/immigration-status/" },
    },
    {
      text: "The \"public charge\" rule changed on September 18, 2026. It can affect people applying for a green card or to enter the U.S. HealthCare.gov says the government may now count Medicaid, CHIP or Marketplace savings that you or anyone in your household applies for or gets.",
      source: { title: "HealthCare.gov: lawfully present immigrants", url: "https://www.healthcare.gov/immigrants/lawfully-present-immigrants/" },
      prompt: true,
      also: { title: "the rule in the Federal Register", url: "https://www.federalregister.gov/documents/2026/07/20/2026-14539/public-charge-ground-of-inadmissibility" },
    },
    {
      text: "How this affects you depends on your case. Before you apply for or stop a benefit because of immigration, ask a qualified immigration lawyer or accredited representative. The Justice Department lists free ones by state.",
      source: { title: "List of free legal service providers", url: "https://www.justice.gov/eoir/list-pro-bono-legal-service-providers" },
      prompt: true,
      also: { title: "USCIS: how to find legal help", url: "https://www.uscis.gov/scams-fraud-and-misconduct/avoid-scams/legal-services" },
    },
  ],
  ...READ,
};

export function noticeDate(n) {
  const date = longDate(n?.checked);
  return date ? `Checked ${date}${n.by ? ` by ${n.by}` : ""}` : "Not checked yet";
}
