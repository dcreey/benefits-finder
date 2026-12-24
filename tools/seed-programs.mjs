#!/usr/bin/env node
// Seeds and refreshes the program dataset in data/programs/<jurisdiction>.json.
//
//   node tools/seed-programs.mjs            adds any record that is missing; never changes a record that exists,
//                                           except its calculator.policyengine block (refreshed from PolicyEngine)
//   node tools/seed-programs.mjs --reset    rewrites every file from the seeds below (loses hand edits!)
//
// Seeds: the federal programs and each state's main benefits, health and marketplace sites written out below (each
// link opened by hand on the date in CHECKED, see SOURCES.md), and every program and state implementation that
// policyengine-us models, from data/policyengine-coverage.json (tools/policyengine-reference/export_programs.py).
// Records from PolicyEngine start as `unconfirmed`: their sources are PolicyEngine's own official references, not
// pages we opened. Raise a record's confidence only after checking it (CONTRIBUTING.md).
//
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0; the data it writes is CC BY 4.0.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data/programs");
const CHECKED = "2026-12-23";
const RESET = process.argv.includes("--reset");

export const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, "BenefitsKit/Sources/BenefitsKit/Resources/policyengine-parameters.json"), "utf8"));
const coverage = JSON.parse(fs.readFileSync(path.join(ROOT, "data/policyengine-coverage.json"), "utf8"));
const snapP = bundle.snapshots[bundle.periods.snap_month].gov.usda.snap;
const taxP = bundle.snapshots[`${bundle.periods.tax_year}-01-01`].gov.irs.credits;

const src = (title, url, type = "agency") => ({ title, url, type });
const fromPE = (refs) => (refs || []).map((r) => ({ title: r.title, url: r.url, type: sourceType(r.url), via: "policyengine" }));
function sourceType(url) {
  if (/ecfr\.gov|federalregister\.gov|cfr|admin-code|regulations|\/rules?\//i.test(url)) return "regulation";
  if (/uscode|govinfo\.gov\/content\/pkg\/PLAW|legislature|legis|statute|\/laws?\/|leg\./i.test(url)) return "statute";
  if (/state[-_ ]?plan/i.test(url)) return "state-plan";
  if (/\.pdf/i.test(url) && /form|instructions|booklet/i.test(url)) return "form";
  return "agency";
}

// ---------------------------------------------------------------------------------------------------------------
// Federal programs. Plain-language text is ours; numbers are read from the exported PolicyEngine parameters.
// ---------------------------------------------------------------------------------------------------------------
const pe = (id) => coverage.programs.find((p) => p.policyengine_id === id);
function federal(r) {
  const p = r.pe ? pe(r.pe) : null;
  return {
    id: r.id, jurisdiction: "US", ...(r.status ? { status: r.status } : {}),
    name: r.name, agency: r.agency, categories: r.categories, who: r.who,
    ...(r.eligibility ? { eligibility: r.eligibility } : {}), ...(r.benefit ? { benefit: r.benefit } : {}),
    ...(r.apply ? { apply: r.apply } : {}),
    calculator: { estimates: !!r.result, ...(r.result ? { result: r.result } : {}),
      ...(p ? { policyengine: { id: p.policyengine_id, ...(p.variable ? { variable: p.variable } : {}), status: p.status } } : {}) },
    sources: [...r.sources, ...fromPE(p?.sources).filter((s) => !r.sources.some((x) => x.url === s.url)).slice(0, 4)],
    last_checked: CHECKED, confidence: r.confidence || "partial",
    notes: r.notes || "The program and its official pages were checked; the plain-language summary is ours, and numbers come from PolicyEngine's parameters for the period shown.",
  };
}
const USDA = { name: "U.S. Department of Agriculture, Food and Nutrition Administration", url: "https://www.fna.usda.gov/" };
const ACF = { name: "U.S. Department of Health and Human Services, Administration for Children and Families", url: "https://acf.gov/" };
const CMS = { name: "Centers for Medicare & Medicaid Services", url: "https://www.medicare.gov/" };
const SSA = { name: "Social Security Administration", url: "https://www.ssa.gov/" };
const IRS = { name: "Internal Revenue Service", url: "https://www.irs.gov/" };
const HUD = { name: "U.S. Department of Housing and Urban Development", url: "https://www.hud.gov/" };
const VA = { name: "U.S. Department of Veterans Affairs", url: "https://www.va.gov/" };
const eitcMax = taxP.eitc.max.amounts;
const FEDERAL = [
  { id: "us-snap", pe: "snap", result: "snap", agency: USDA, categories: ["food"],
    name: { official: "Supplemental Nutrition Assistance Program (SNAP)", plain: "Money for groceries each month", also_known_as: ["food stamps", "EBT"], es: "Dinero para comprar comida cada mes (SNAP)" },
    who: "People and families with low incomes. States run it and some give it their own name.",
    eligibility: { summary: "Gross income at or under 130% of the federal poverty guideline and net income at or under 100% for most households; most states use higher gross limits through broad-based categorical eligibility. Households with someone 60 or older or disabled have different rules. Adults 18 to 64 without children may face a time limit unless they work 80 hours a month.",
      income_limit: { measure: "federal-poverty-guideline", percent: snapP.income.limit.gross * 100, basis: "gross", note: "Federal limit; most states set a higher limit." } },
    benefit: { summary: "Loaded monthly on an EBT card. The maximum depends on household size; a household gets the maximum minus 30% of its net income.",
      amount: { min: 0, max: snapP.max_allotment.main.CONTIGUOUS_US["1"], period: "month", as_of: bundle.periods.snap_month, note: "Maximum for one person in the 48 states and DC; more for larger households, Alaska and Hawaii." } },
    apply: { url: "https://www.fna.usda.gov/snap/state-directory", site: "SNAP State Directory", notes: "Apply with your state; the directory lists each state's site." },
    sources: [src("Supplemental Nutrition Assistance Program (SNAP)", "https://www.fna.usda.gov/snap/supplemental-nutrition-assistance-program")] },
  { id: "us-wic", pe: "wic", agency: USDA, categories: ["food", "health"],
    name: { official: "Special Supplemental Nutrition Program for Women, Infants, and Children (WIC)", plain: "Healthy food and nutrition help for pregnant people, new parents, babies and young children", es: "Alimentos saludables para embarazadas, bebés y niños pequeños (WIC)" },
    who: "Pregnant and postpartum people, infants, and children under 5 with low incomes who are at nutritional risk.",
    eligibility: { summary: "Household income at or under 185% of the federal poverty guideline, or getting SNAP, Medicaid or TANF.", income_limit: { measure: "federal-poverty-guideline", percent: 185, basis: "gross" }, age: { max: 4, note: "Children until their 5th birthday." } },
    benefit: { summary: "Monthly food benefits for specific healthy foods, nutrition counseling, breastfeeding support and referrals." },
    apply: { url: "https://www.fna.usda.gov/wic/eligibility", site: "USDA WIC", notes: "Apply through your state or local WIC agency." },
    sources: [src("WIC", "https://www.fna.usda.gov/wic"), src("WIC Eligibility", "https://www.fna.usda.gov/wic/eligibility")] },
  { id: "us-school-meals", pe: "school_meals", agency: USDA, categories: ["food", "education"],
    name: { official: "National School Lunch Program and School Breakfast Program", plain: "Free or low-cost school meals", es: "Comidas escolares gratis o a bajo costo" },
    who: "Children in schools that take part, with low family incomes or getting SNAP, TANF or FDPIR. Some states and schools serve free meals to every student.",
    eligibility: { summary: "Free meals at or under 130% of the federal poverty guideline, reduced-price meals at or under 185%; children in SNAP, TANF or FDPIR households qualify automatically.", income_limit: { measure: "federal-poverty-guideline", percent: 185, basis: "gross", note: "Reduced price; free meals at 130%." } },
    benefit: { summary: "Free or reduced-price breakfast and lunch at school." },
    apply: { notes: "Apply through your child's school or school district." },
    sources: [src("National School Lunch Program", "https://www.fna.usda.gov/nslp"), src("School Breakfast Program", "https://www.fna.usda.gov/sbp/school-breakfast-program")] },
  { id: "us-summer-ebt", pe: "summer_ebt", agency: USDA, categories: ["food"],
    name: { official: "Summer Electronic Benefit Transfer for Children (Summer EBT)", plain: "Grocery money for school-age children in the summer", also_known_as: ["SUN Bucks"], es: "Dinero para comida en el verano para niños en edad escolar" },
    who: "School-age children from families with low incomes, in the states and tribes that take part.",
    benefit: { summary: "A grocery benefit per child for the summer months, on an EBT card." },
    apply: { notes: "Many children get it automatically; check with your state." },
    sources: [src("Summer EBT", "https://www.fna.usda.gov/sebt")] },
  { id: "us-csfp", pe: "csfp", agency: USDA, categories: ["food", "senior"],
    name: { official: "Commodity Supplemental Food Program (CSFP)", plain: "Monthly food boxes for older adults", es: "Cajas de comida mensuales para personas mayores" },
    who: "People 60 or older with low incomes.",
    benefit: { summary: "A monthly package of food from USDA." },
    sources: [src("Commodity Supplemental Food Program", "https://www.fna.usda.gov/csfp/commodity-supplemental-food-program")] },
  { id: "us-fdpir", pe: "fdpir", agency: USDA, categories: ["food"],
    name: { official: "Food Distribution Program on Indian Reservations (FDPIR)", plain: "Monthly food for households on or near Indian reservations", es: "Comida mensual para hogares en o cerca de reservas indígenas" },
    who: "Households with low incomes living on Indian reservations, and some nearby, including American Indian households in approved areas. It is an alternative to SNAP.",
    benefit: { summary: "A monthly package of USDA foods." },
    sources: [src("Food Distribution Program on Indian Reservations", "https://www.fna.usda.gov/fdpir/food-distribution-program-indian-reservations")] },
  { id: "us-tefap", agency: USDA, categories: ["food"],
    name: { official: "The Emergency Food Assistance Program (TEFAP)", plain: "Free food through food banks and pantries", es: "Comida gratis en bancos de alimentos" },
    who: "People with low incomes; states set the rules. Food is given out through food banks, pantries and soup kitchens.",
    benefit: { summary: "USDA food given out by local food banks and pantries." },
    sources: [src("The Emergency Food Assistance Program", "https://www.fna.usda.gov/tefap/emergency-food-assistance-program")] },
  { id: "us-medicaid", pe: "medicaid", result: "medicaid", agency: { name: "Centers for Medicare & Medicaid Services", url: "https://www.medicaid.gov/" }, categories: ["health"],
    name: { official: "Medicaid", plain: "Free or low-cost health coverage", es: "Seguro médico gratis o de bajo costo (Medicaid)" },
    who: "People with low incomes, including children, pregnant people, parents, older adults and people with disabilities. Many states also cover other adults with low incomes. States run it, many under their own name.",
    eligibility: { summary: "Income limits depend on the state and the group. In states that expanded Medicaid, adults 19 to 64 qualify with income up to 138% of the federal poverty guideline. Seniors and people with disabilities have other routes with asset tests." },
    benefit: { summary: "Health coverage: doctor visits, hospital care, prescriptions and more, at little or no cost." },
    apply: { url: "https://www.healthcare.gov/medicaid-chip/getting-medicaid-chip/", site: "HealthCare.gov", notes: "Apply with your state's Medicaid agency or through the Marketplace." },
    sources: [src("Medicaid & CHIP coverage (HealthCare.gov)", "https://www.healthcare.gov/medicaid-chip/getting-medicaid-chip/"), src("Medicaid.gov", "https://www.medicaid.gov/")] },
  { id: "us-chip", pe: "chip", result: "chip", agency: { name: "Centers for Medicare & Medicaid Services", url: "https://www.insurekidsnow.gov/" }, categories: ["health"],
    name: { official: "Children's Health Insurance Program (CHIP)", plain: "Low-cost health coverage for children", es: "Seguro médico de bajo costo para niños (CHIP)" },
    who: "Children (and in some states pregnant people) in families that earn too much for Medicaid but can't afford private coverage.",
    benefit: { summary: "Health coverage for children, free or with low premiums and copays." },
    apply: { url: "https://www.healthcare.gov/medicaid-chip/getting-medicaid-chip/", site: "HealthCare.gov" },
    sources: [src("Insure Kids Now", "https://www.insurekidsnow.gov/"), src("Medicaid & CHIP coverage (HealthCare.gov)", "https://www.healthcare.gov/medicaid-chip/getting-medicaid-chip/")] },
  { id: "us-aca-premium-tax-credit", pe: "aca_subsidies", result: "acaPTC", agency: CMS, categories: ["health", "tax-credit"],
    name: { official: "Premium Tax Credit", plain: "Help paying for health insurance from the Marketplace", es: "Crédito tributario para pagar el seguro médico del Mercado" },
    who: "People who buy health insurance on HealthCare.gov or their state's Marketplace, with household income from 100% to 400% of the federal poverty guideline, who can't get affordable coverage through a job, Medicaid or CHIP.",
    eligibility: { summary: "For 2026 and later coverage, household income between 100% and 400% of the federal poverty guideline (the larger credits of 2021-2025 ended).", income_limit: { measure: "federal-poverty-guideline", percent: 400, basis: "magi" } },
    benefit: { summary: "Lowers the monthly premium, paid in advance to the insurer or claimed on the tax return." },
    apply: { url: "https://www.healthcare.gov/", site: "HealthCare.gov", notes: "Some states run their own Marketplace." },
    sources: [src("Lower costs (HealthCare.gov)", "https://www.healthcare.gov/lower-costs/"), src("The premium tax credit – the basics (IRS)", "https://www.irs.gov/affordable-care-act/individuals-and-families/the-premium-tax-credit-the-basics")] },
  { id: "us-medicare", pe: "medicare", agency: CMS, categories: ["health", "senior", "disability"],
    name: { official: "Medicare", plain: "Health insurance for people 65 and older and some people with disabilities", es: "Seguro médico para personas de 65 años o más (Medicare)" },
    who: "People 65 or older, people under 65 who have received disability benefits for 24 months, and people with end-stage kidney disease or ALS.",
    benefit: { summary: "Hospital (Part A), medical (Part B) and drug (Part D) coverage." },
    apply: { url: "https://www.medicare.gov/", site: "Medicare.gov", notes: "Most people sign up through Social Security." },
    sources: [src("Medicare.gov", "https://www.medicare.gov/")] },
  { id: "us-medicare-savings-programs", agency: CMS, categories: ["health", "senior", "disability"],
    name: { official: "Medicare Savings Programs", plain: "Help paying Medicare premiums and costs", es: "Ayuda para pagar las primas y costos de Medicare" },
    who: "People with Medicare who have limited income and savings. States run them through Medicaid.",
    benefit: { summary: "Pays the Part B premium and, depending on the program, Part A premiums, deductibles, coinsurance and copays." },
    apply: { notes: "Apply with your state's Medicaid agency." },
    sources: [src("Medicare Savings Programs", "https://www.medicare.gov/basics/costs/help/medicare-savings-programs")] },
  { id: "us-extra-help", pe: "medicare_part_d_lis", agency: SSA, categories: ["health", "senior", "disability"],
    name: { official: "Extra Help with Medicare Prescription Drug Costs (Part D Low-Income Subsidy)", plain: "Help paying for Medicare prescription drugs", es: "Ayuda adicional para pagar medicamentos de Medicare" },
    who: "People with Medicare who have limited income and resources.",
    benefit: { summary: "Lowers Part D premiums, deductibles and copays." },
    apply: { url: "https://www.ssa.gov/medicare/part-d-extra-help", site: "Social Security" },
    sources: [src("Extra Help with Medicare prescription drug plan costs", "https://www.ssa.gov/medicare/part-d-extra-help")] },
  { id: "us-ssi", pe: "ssi", agency: SSA, categories: ["cash", "disability", "senior"],
    name: { official: "Supplemental Security Income (SSI)", plain: "Monthly payments for people with disabilities or 65 and older with little income", es: "Pagos mensuales para personas con discapacidad o mayores de 65 años con pocos ingresos (SSI)" },
    who: "People who are 65 or older, blind, or disabled (including children), with limited income and resources.",
    benefit: { summary: "A monthly payment; many states add a supplement." },
    apply: { url: "https://www.ssa.gov/ssi", site: "Social Security" },
    sources: [src("Supplemental Security Income (SSI)", "https://www.ssa.gov/ssi")] },
  { id: "us-ssdi", agency: SSA, categories: ["cash", "disability"],
    name: { official: "Social Security Disability Insurance (SSDI)", plain: "Monthly payments for people who can't work because of a disability", es: "Pagos mensuales por discapacidad del Seguro Social" },
    who: "People who worked long enough in jobs covered by Social Security and have a disability expected to last at least a year or to result in death, and some of their family members.",
    benefit: { summary: "A monthly payment based on past earnings." },
    apply: { url: "https://www.ssa.gov/disability", site: "Social Security" },
    sources: [src("Disability benefits", "https://www.ssa.gov/disability")] },
  { id: "us-social-security-retirement", pe: "social_security", agency: SSA, categories: ["cash", "senior"],
    name: { official: "Social Security retirement and survivors benefits", plain: "Monthly retirement payments based on work history", es: "Beneficios de jubilación del Seguro Social" },
    who: "People who worked and paid Social Security taxes, from age 62, and their spouses, children and survivors.",
    benefit: { summary: "A monthly payment based on lifetime earnings and the age you start." },
    apply: { url: "https://www.ssa.gov/retirement", site: "Social Security" },
    sources: [src("Retirement benefits", "https://www.ssa.gov/retirement")] },
  { id: "us-tanf", pe: "tanf", agency: ACF, categories: ["cash"],
    name: { official: "Temporary Assistance for Needy Families (TANF)", plain: "Cash help for families with children", es: "Ayuda en efectivo para familias con niños (TANF)" },
    who: "Families with children and very low incomes, and pregnant people in some states. Each state runs its own program, with its own name, limits and work rules.",
    benefit: { summary: "Monthly cash and services such as job training. Amounts are set by each state." },
    apply: { notes: "Apply with your state's human services agency." },
    sources: [src("State TANF programs", "https://acf.gov/ofa/programs-services/TANF/state")] },
  { id: "us-liheap", pe: "liheap", agency: ACF, categories: ["energy"],
    name: { official: "Low Income Home Energy Assistance Program (LIHEAP)", plain: "Help paying heating and cooling bills", es: "Ayuda para pagar las facturas de calefacción y aire acondicionado" },
    who: "Households with low incomes that pay for home energy. States, territories and tribes run it.",
    eligibility: { summary: "Federal rules allow income up to 150% of the federal poverty guideline or 60% of the state median income, whichever is higher; states may set lower limits. Households getting SNAP, SSI or TANF can qualify automatically.", income_limit: { measure: "federal-poverty-guideline", percent: 150, basis: "gross", note: "Or 60% of state median income, if higher. States may set lower limits." } },
    benefit: { summary: "Usually a payment to the utility; also crisis help and, in some states, cooling and repairs." },
    apply: { notes: "Apply with your state or local LIHEAP office." },
    sources: [src("Low Income Home Energy Assistance Program (LIHEAP)", "https://acf.gov/ocs/programs/liheap")] },
  { id: "us-weatherization", agency: { name: "U.S. Department of Energy", url: "https://www.energy.gov/" }, categories: ["energy", "housing"],
    name: { official: "Weatherization Assistance Program (WAP)", plain: "Free home repairs that save energy", es: "Reparaciones gratis en el hogar para ahorrar energía" },
    who: "Households with low incomes, with priority for older adults, people with disabilities and families with children. Local agencies do the work.",
    benefit: { summary: "Insulation, sealing, heating and cooling repairs and other energy-saving work, at no cost." },
    sources: [src("Weatherization Assistance Program", "https://www.energy.gov/cmei/scep/wap/weatherization-assistance-program")] },
  { id: "us-lifeline", pe: "lifeline", agency: { name: "Federal Communications Commission", url: "https://www.fcc.gov/" }, categories: ["phone-internet"],
    name: { official: "Lifeline", plain: "A discount on phone or internet service", es: "Descuento en el servicio de teléfono o internet (Lifeline)" },
    who: "Households with income at or under 135% of the federal poverty guideline, or getting SNAP, Medicaid, SSI, federal housing aid, the Veterans Pension or certain tribal programs.",
    eligibility: { income_limit: { measure: "federal-poverty-guideline", percent: 135, basis: "gross" } },
    benefit: { summary: "A monthly discount on one phone or internet plan per household; more on tribal lands." },
    apply: { url: "https://www.usac.org/lifeline/", site: "USAC Lifeline", notes: "Apply through the National Verifier run by USAC for the FCC, or through a phone company." },
    sources: [src("Lifeline (FCC)", "https://www.fcc.gov/lifeline-consumers"), src("Lifeline (USAC)", "https://www.usac.org/lifeline/")] },
  { id: "us-acp", pe: "acp", status: "ended", agency: { name: "Federal Communications Commission", url: "https://www.fcc.gov/" }, categories: ["phone-internet"],
    name: { official: "Affordable Connectivity Program (ACP)", plain: "Internet discount (ended in 2024)", es: "Descuento de internet (terminó en 2024)" },
    who: "The program stopped taking applications and ended in June 2024 when its funding ran out. Lifeline still offers a phone or internet discount.",
    sources: [src("Affordable Connectivity Program", "https://www.fcc.gov/acp")] },
  { id: "us-head-start", pe: "head_start", agency: ACF, categories: ["child-care", "education"],
    name: { official: "Head Start and Early Head Start", plain: "Free preschool and early childhood programs", es: "Preescolar gratis y programas para niños pequeños" },
    who: "Children from birth to 5 in families with low incomes, children in foster care, children who are homeless, and families getting TANF or SSI; pregnant people in Early Head Start.",
    benefit: { summary: "Free early learning, health, nutrition and family services." },
    apply: { url: "https://headstart.gov/center-locator", site: "Head Start Center Locator" },
    sources: [src("Office of Head Start", "https://acf.gov/ohs"), src("Head Start Center Locator", "https://headstart.gov/center-locator")] },
  { id: "us-ccdf", pe: "ccdf", agency: ACF, categories: ["child-care"],
    name: { official: "Child Care and Development Fund (CCDF)", plain: "Help paying for child care", es: "Ayuda para pagar el cuidado de niños" },
    who: "Working families, or families in school or training, with low incomes and children under 13. States run the programs under their own names and limits.",
    eligibility: { summary: "Federal law allows family income up to 85% of the state median income; states usually set lower limits." , income_limit: { measure: "state-median-income", percent: 85, note: "Federal maximum; states usually set lower limits." } },
    benefit: { summary: "A subsidy paid to the child care provider; families may pay a copayment." },
    apply: { url: "https://childcare.gov/", site: "Childcare.gov" },
    sources: [src("Office of Child Care", "https://acf.gov/occ"), src("Childcare.gov", "https://childcare.gov/")] },
  { id: "us-housing-choice-vouchers", pe: "section_8", agency: HUD, categories: ["housing"],
    name: { official: "Housing Choice Voucher Program (Section 8)", plain: "Help paying rent in a private home or apartment", es: "Ayuda para pagar el alquiler (Sección 8)" },
    who: "Families with very low incomes, older adults and people with disabilities. Local public housing agencies run it, and most have waiting lists.",
    eligibility: { summary: "Generally income at or under 50% of the area median income; most vouchers go to families under 30%.", income_limit: { measure: "area-median-income", percent: 50, note: "Most vouchers go to families under 30%." } },
    benefit: { summary: "The voucher pays part of the rent; the family usually pays about 30% of its income." },
    apply: { notes: "Apply with your local public housing agency." },
    sources: [src("Housing Choice Voucher Program", "https://www.hud.gov/helping-americans/housing-choice-vouchers")] },
  { id: "us-public-housing", agency: HUD, categories: ["housing"],
    name: { official: "Public Housing", plain: "Rental housing owned by local housing agencies", es: "Vivienda pública" },
    who: "Families with low incomes, older adults and people with disabilities.",
    benefit: { summary: "Rent is usually about 30% of income." },
    apply: { notes: "Apply with your local public housing agency." },
    sources: [src("Public Housing Program", "https://www.hud.gov/helping-americans/public-housing")] },
  { id: "us-pell-grant", pe: "pell_grant", agency: { name: "U.S. Department of Education, Federal Student Aid", url: "https://studentaid.gov/" }, categories: ["education"],
    name: { official: "Federal Pell Grant", plain: "College grants that don't have to be paid back", es: "Becas para la universidad que no se devuelven (Pell)" },
    who: "Undergraduate students with financial need (and some in teacher certification programs).",
    benefit: { summary: "A grant toward tuition and costs, based on need, cost of attendance and enrollment." },
    apply: { url: "https://studentaid.gov/h/apply-for-aid/fafsa", site: "FAFSA" },
    sources: [src("Federal Pell Grants", "https://studentaid.gov/understand-aid/types/grants/pell")] },
  { id: "us-eitc", pe: "federal_income_tax", result: "eitc", agency: IRS, categories: ["tax-credit", "cash"],
    name: { official: "Earned Income Tax Credit (EITC)", plain: "Money back at tax time for people who work", es: "Crédito Tributario por Ingreso del Trabajo (EITC)" },
    who: "People who work and earn low to moderate incomes, especially families with children. Workers without children qualify from age 25 to 64.",
    benefit: { summary: "A refundable credit: you get it even if you owe no tax.", amount: { min: 0, max: eitcMax[3], period: "year", as_of: `${bundle.periods.tax_year}-01-01`, note: `Tax year ${bundle.periods.tax_year}, three or more children; $${eitcMax[0]} with no children.` } },
    apply: { url: "https://www.irs.gov/e-file-do-your-taxes-for-free", site: "IRS Free File", notes: "Claim it on your federal tax return. Free help: IRS Free File and VITA." },
    sources: [src("Earned Income Tax Credit (EITC)", "https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit-eitc")] },
  { id: "us-ctc", pe: "federal_income_tax", result: "ctc", agency: IRS, categories: ["tax-credit", "cash"],
    name: { official: "Child Tax Credit", plain: "A tax credit for each child under 17", es: "Crédito Tributario por Hijos" },
    who: "Families with children under 17 who have Social Security numbers; a smaller credit for other dependents.",
    benefit: { summary: "Lowers the tax you owe; part of it is refundable if you have earnings.", amount: { max: taxP.ctc.amount.base.amounts[0], period: "year", as_of: `${bundle.periods.tax_year}-01-01`, note: `Per child, tax year ${bundle.periods.tax_year}.` } },
    apply: { url: "https://www.irs.gov/e-file-do-your-taxes-for-free", site: "IRS Free File", notes: "Claim it on your federal tax return." },
    sources: [src("Child Tax Credit and Credit for Other Dependents", "https://www.irs.gov/credits-deductions/individuals/child-tax-credit-and-credit-for-other-dependents")] },
  { id: "us-cdcc", pe: "federal_income_tax", result: "cdcc", agency: IRS, categories: ["tax-credit", "child-care"],
    name: { official: "Child and Dependent Care Credit", plain: "A tax credit for child care costs", es: "Crédito por Cuidado de Hijos y Dependientes" },
    who: "People who pay for care of a child under 13 (or a dependent who can't care for themselves) so they can work or look for work.",
    benefit: { summary: "A share of care costs, up to a limit per child, that lowers the tax you owe. It isn't refundable." },
    apply: { url: "https://www.irs.gov/e-file-do-your-taxes-for-free", site: "IRS Free File", notes: "Claim it on your federal tax return." },
    sources: [src("Child and Dependent Care Credit", "https://www.irs.gov/credits-deductions/individuals/child-and-dependent-care-credit-information")] },
  { id: "us-savers-credit", agency: IRS, categories: ["tax-credit"],
    name: { official: "Retirement Savings Contributions Credit (Saver's Credit)", plain: "A tax credit for saving for retirement", es: "Crédito por aportes a ahorros para la jubilación" },
    who: "People 18 or older with low to moderate incomes who put money in a retirement account, who aren't full-time students or claimed as a dependent.",
    benefit: { summary: "A share of retirement contributions that lowers the tax you owe." },
    apply: { notes: "Claim it on your federal tax return." },
    sources: [src("Retirement Savings Contributions Credit (Saver's Credit)", "https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-savings-contributions-savers-credit")] },
  { id: "us-education-credits", pe: "education_tax_credits", agency: IRS, categories: ["tax-credit", "education"],
    name: { official: "American Opportunity Tax Credit and Lifetime Learning Credit", plain: "Tax credits for college costs", es: "Créditos tributarios por gastos de educación universitaria" },
    who: "Students, or people paying for a student, with qualified college or training costs.",
    benefit: { summary: "Lowers the tax you owe for tuition and related costs; part of the American Opportunity credit is refundable." },
    apply: { notes: "Claim it on your federal tax return." },
    sources: [src("Education credits – AOTC and LLC", "https://www.irs.gov/credits-deductions/individuals/education-credits-aotc-and-llc")] },
  { id: "us-va-pension", agency: VA, categories: ["veterans", "cash", "senior", "disability"],
    name: { official: "Veterans Pension", plain: "Monthly payments for wartime veterans with limited income", es: "Pensión para veteranos" },
    who: "Wartime veterans with limited income and net worth who are 65 or older or have a disability, and their survivors (Survivors Pension).",
    benefit: { summary: "A monthly payment that brings income up to a set level." },
    apply: { url: "https://www.va.gov/pension/", site: "VA.gov" },
    sources: [src("VA Pension Benefits", "https://www.va.gov/pension/")] },
  { id: "us-va-disability-compensation", agency: VA, categories: ["veterans", "cash", "disability"],
    name: { official: "VA Disability Compensation", plain: "Monthly payments for veterans with service-connected conditions", es: "Compensación por discapacidad de VA" },
    who: "Veterans with an illness or injury caused or made worse by military service.",
    benefit: { summary: "A tax-free monthly payment based on the disability rating." },
    apply: { url: "https://www.va.gov/disability/", site: "VA.gov" },
    sources: [src("VA Disability Compensation", "https://www.va.gov/disability/")] },
  { id: "us-va-health-care", agency: VA, categories: ["veterans", "health"],
    name: { official: "VA Health Care", plain: "Health care for veterans", es: "Atención médica para veteranos" },
    who: "Veterans who served in the active military and meet service requirements; costs depend on income and disability.",
    benefit: { summary: "Health care through VA facilities and community providers." },
    apply: { url: "https://www.va.gov/health-care/", site: "VA.gov" },
    sources: [src("VA Health Care", "https://www.va.gov/health-care/")] },
  { id: "us-unemployment-insurance", agency: { name: "U.S. Department of Labor", url: "https://www.dol.gov/" }, categories: ["employment", "cash"],
    name: { official: "Unemployment Insurance", plain: "Weekly payments after losing a job", es: "Seguro de desempleo" },
    who: "Workers who lost their job through no fault of their own and meet their state's work and earnings rules. Each state runs its own program.",
    benefit: { summary: "Weekly payments for a limited time, based on past earnings." },
    apply: { notes: "Apply with your state's unemployment agency." },
    sources: [src("Unemployment insurance (U.S. Department of Labor)", "https://www.dol.gov/general/topic/unemployment-insurance")] },
].map(federal);

// ---------------------------------------------------------------------------------------------------------------
// Each state's own sites: the benefits portal (SNAP and usually Medicaid), where to apply for Medicaid if different,
// and the health insurance Marketplace. Names in also_known_as only where we are sure of them.
// ---------------------------------------------------------------------------------------------------------------
const HC = { site: "HealthCare.gov", url: "https://www.healthcare.gov/" };
const P = (site, url) => ({ site, url });
export const STATE_SITES = {
  AL: { portal: P("MyDHR", "https://mydhr.alabama.gov/"), medicaid: HC, chipName: "ALL Kids" },
  AK: { portal: P("Alaska Division of Public Assistance", "https://health.alaska.gov/en/services/division-of-public-assistance-dpa-services/snap-nutrition-assistance/") },
  AZ: { portal: P("Health-e-Arizona Plus", "https://www.healthearizonaplus.gov/"), medicaidName: "AHCCCS", snapName: "Nutrition Assistance" },
  AR: { portal: P("Arkansas Department of Human Services", "https://humanservices.arkansas.gov/") },
  CA: { portal: P("BenefitsCal", "https://benefitscal.com/"), marketplace: P("Covered California", "https://www.coveredca.com/"), medicaidName: "Medi-Cal", snapName: "CalFresh" },
  CO: { portal: P("Colorado PEAK", "https://peak.my.site.com/peak/s/"), marketplace: P("Connect for Health Colorado", "https://connectforhealthco.com/"), medicaidName: "Health First Colorado", chipName: "Child Health Plan Plus (CHP+)" },
  CT: { portal: P("ConneCT", "https://www.connect.ct.gov/"), medicaid: P("Access Health CT", "https://www.accesshealthct.com/"), marketplace: P("Access Health CT", "https://www.accesshealthct.com/"), medicaidName: "HUSKY Health" },
  DE: { portal: P("Delaware ASSIST", "https://assist.dhss.delaware.gov/") },
  DC: { portal: P("District Direct", "https://districtdirect.dc.gov/"), marketplace: P("DC Health Link", "https://www.dchealthlink.com/") },
  FL: { portal: P("MyACCESS Florida", "https://myaccess.myflfamilies.com/"), chip: P("Florida KidCare", "https://www.floridakidcare.org/"), chipName: "Florida KidCare" },
  GA: { portal: P("Georgia Gateway", "https://gateway.ga.gov/"), marketplace: P("Georgia Access", "https://georgiaaccess.gov/"), chipName: "PeachCare for Kids" },
  HI: { portal: P("Hawaii PAIS Benefits Portal", "https://pais-benefits.dhs.hawaii.gov/"), medicaidName: "Med-QUEST" },
  ID: { portal: P("idalink", "https://idalink.idaho.gov/"), marketplace: P("Your Health Idaho", "https://yourhealthidaho.org/") },
  IL: { portal: P("ABE Illinois", "https://abe.illinois.gov/"), marketplace: P("Get Covered Illinois", "https://getcovered.illinois.gov/"), chipName: "All Kids" },
  IN: { portal: P("FSSA Benefits Portal", "https://fssabenefits.in.gov/") },
  IA: { portal: P("Iowa HHS Self Service Portal", "https://hhsservices.iowa.gov/") },
  KS: { portal: P("Kansas DCF Food Assistance", "https://www.dcf.ks.gov/services/ees/Pages/Food/FoodAssistance.aspx"), medicaidName: "KanCare" },
  KY: { portal: P("kynect benefits", "https://kynect.ky.gov/benefits"), marketplace: P("kynect", "https://kynect.ky.gov/healthcoverage") },
  LA: { portal: P("LA CAFE", "https://cafe-cp.dcfs.la.gov/"), medicaid: P("Louisiana Medicaid", "https://www.ldh.la.gov/medicaid") },
  ME: { portal: P("My Maine Connection", "https://www.mymaineconnection.gov/"), marketplace: P("CoverME.gov", "https://www.coverme.gov/"), medicaidName: "MaineCare" },
  MD: { portal: P("Maryland Benefits", "https://benefits.maryland.gov/home/"), medicaid: P("Maryland Health Connection", "https://www.marylandhealthconnection.gov/"), marketplace: P("Maryland Health Connection", "https://www.marylandhealthconnection.gov/"), snapName: "Food Supplement Program" },
  MA: { portal: P("DTA Connect", "https://dtaconnect.eohhs.mass.gov/"), medicaid: P("Massachusetts Health Connector", "https://www.mahealthconnector.org/"), marketplace: P("Massachusetts Health Connector", "https://www.mahealthconnector.org/"), medicaidName: "MassHealth" },
  MI: { portal: P("MI Bridges", "https://newmibridges.michigan.gov/"), snapName: "Food Assistance Program" },
  MN: { portal: P("MNbenefits", "https://mnbenefits.mn.gov/"), medicaid: P("MNsure", "https://www.mnsure.org/"), marketplace: P("MNsure", "https://www.mnsure.org/"), medicaidName: "Medical Assistance", bhpName: "MinnesotaCare" },
  MS: { portal: P("Mississippi Common Web Portal", "https://www.access.ms.gov/") },
  MO: { portal: P("Missouri Department of Social Services", "https://dss.mo.gov/"), medicaidName: "MO HealthNet" },
  MT: { portal: P("Montana DPHHS Apply", "https://apply.mt.gov/") },
  NE: { portal: P("iServe Nebraska", "https://iserve.nebraska.gov/") },
  NV: { portal: P("Access Nevada", "https://accessnevada.nv.gov/"), marketplace: P("Nevada Health Link", "https://nevadahealthlink.com/") },
  NH: { portal: P("NH EASY", "https://nheasy.nh.gov/") },
  NJ: { portal: P("NJHelps", "https://www.njhelps.gov/"), medicaid: P("NJ FamilyCare", "https://njfamilycare.dhs.state.nj.us/"), marketplace: P("Get Covered New Jersey", "https://nj.gov/getcoverednj/"), medicaidName: "NJ FamilyCare" },
  NM: { portal: P("YES New Mexico", "https://yes.nm.gov/"), marketplace: P("beWellnm", "https://bewellnm.com/") },
  NY: { portal: P("myBenefits NY", "https://mybenefits.ny.gov/"), medicaid: P("NY State of Health", "https://nystateofhealth.ny.gov/"), marketplace: P("NY State of Health", "https://nystateofhealth.ny.gov/"), chipName: "Child Health Plus", bhpName: "Essential Plan" },
  NC: { portal: P("ePASS", "https://epass.nc.gov/"), snapName: "Food and Nutrition Services" },
  ND: { portal: P("North Dakota Apply for Help", "https://www.hhs.nd.gov/applyforhelp") },
  OH: { portal: P("Ohio Benefits", "https://benefits.ohio.gov/") },
  OK: { portal: P("OKDHSLive", "https://www.okdhslive.org/"), medicaidName: "SoonerCare" },
  OR: { portal: P("ONE Oregon", "https://one.oregon.gov/"), medicaidName: "Oregon Health Plan", bhpName: "OHP Bridge" },
  PA: { portal: P("COMPASS", "https://www.compass.dhs.pa.gov/"), marketplace: P("Pennie", "https://pennie.com/"), medicaidName: "Medical Assistance" },
  RI: { portal: P("HealthyRhode", "https://healthyrhode.ri.gov/"), marketplace: P("HealthSource RI", "https://healthsourceri.com/") },
  SC: { portal: P("SC DSS Benefits Portal", "https://benefitsportal.dss.sc.gov/") },
  SD: { portal: P("South Dakota Economic Assistance", "https://dss.sd.gov/economicassistance/") },
  TN: { portal: P("One DHS", "https://onedhs.tn.gov/"), medicaidName: "TennCare" },
  TX: { portal: P("Your Texas Benefits", "https://www.yourtexasbenefits.com/") },
  UT: { portal: P("Utah Department of Workforce Services", "https://jobs.utah.gov/") },
  VT: { portal: P("Vermont DCF Benefits", "https://dcf.vermont.gov/benefits"), medicaid: P("Vermont Health Connect", "https://info.healthconnect.vermont.gov/"), marketplace: P("Vermont Health Connect", "https://info.healthconnect.vermont.gov/"), medicaidName: "Green Mountain Care" },
  VA: { portal: P("CommonHelp", "https://commonhelp.virginia.gov/"), marketplace: P("Virginia's Insurance Marketplace", "https://www.marketplace.virginia.gov/"), chipName: "FAMIS" },
  WA: { portal: P("Washington Connection", "https://www.washingtonconnection.org/"), medicaid: P("Washington Healthplanfinder", "https://www.wahealthplanfinder.org/"), marketplace: P("Washington Healthplanfinder", "https://www.wahealthplanfinder.org/"), medicaidName: "Washington Apple Health", snapName: "Basic Food" },
  WV: { portal: P("WV PATH", "https://www.wvpath.wv.gov/") },
  WI: { portal: P("ACCESS Wisconsin", "https://access.wi.gov/"), medicaidName: "BadgerCare Plus", snapName: "FoodShare" },
  WY: { portal: P("Wyoming DFS Food Assistance", "https://dfs.wyo.gov/assistance-programs/food-assistance/") },
};

function stateCore(st) {
  const s = STATE_SITES[st];
  const name = STATE_NAMES[st];
  const lc = st.toLowerCase();
  const applyFrom = (x) => ({ url: x.url, site: x.site });
  const out = [];
  out.push({
    id: `${lc}-snap`, jurisdiction: st, federal_program: "us-snap",
    name: { official: `Supplemental Nutrition Assistance Program (SNAP) in ${name}`, plain: "Money for groceries each month", ...(s.snapName ? { also_known_as: [s.snapName] } : {}), es: "Dinero para comprar comida cada mes (SNAP)" },
    categories: ["food"], who: `People and families in ${name} with low incomes. Federal rules, with ${name}'s own choices on income limits and deductions.`,
    apply: applyFrom(s.portal), calculator: { estimates: true, result: "snap", policyengine: { id: "snap", variable: "snap", status: "complete" } },
    sources: [src(s.portal.site, s.portal.url, "application"), src("SNAP State Directory of Resources", "https://www.fna.usda.gov/snap/state-directory")],
    last_checked: CHECKED, confidence: "partial",
    notes: "The program and the application site are confirmed; eligibility details come from federal rules and PolicyEngine's model of this state's options.",
  });
  const med = s.medicaid || s.portal;
  out.push({
    id: `${lc}-medicaid`, jurisdiction: st, federal_program: "us-medicaid",
    name: { official: `Medicaid in ${name}`, plain: "Free or low-cost health coverage", ...(s.medicaidName ? { also_known_as: [s.medicaidName] } : {}), es: "Seguro médico gratis o de bajo costo (Medicaid)" },
    categories: ["health"], who: `People in ${name} with low incomes: children, pregnant people, parents and, depending on the state, other adults; and older adults and people with disabilities through other routes.`,
    apply: applyFrom(med), calculator: { estimates: true, result: "medicaid", policyengine: { id: "medicaid", variable: "medicaid", status: "complete" } },
    sources: [src(med.site, med.url, "application"), src("Medicaid & CHIP coverage (HealthCare.gov)", "https://www.healthcare.gov/medicaid-chip/getting-medicaid-chip/")],
    last_checked: CHECKED, confidence: "partial",
    notes: "The application site is confirmed; income limits come from PolicyEngine's parameters for this state.",
  });
  const chip = s.chip || med;
  out.push({
    id: `${lc}-chip`, jurisdiction: st, federal_program: "us-chip",
    name: { official: `Children's Health Insurance Program (CHIP) in ${name}`, plain: "Low-cost health coverage for children", ...(s.chipName ? { also_known_as: [s.chipName] } : {}), es: "Seguro médico de bajo costo para niños (CHIP)" },
    categories: ["health"], who: `Children in ${name} in families that earn too much for Medicaid.`,
    apply: applyFrom(chip), calculator: { estimates: true, result: "chip", policyengine: { id: "chip", variable: "chip", status: "complete" } },
    sources: [src(chip.site, chip.url, "application")],
    last_checked: CHECKED, confidence: "partial",
  });
  const mk = s.marketplace || HC;
  out.push({
    id: `${lc}-marketplace`, jurisdiction: st, federal_program: "us-aca-premium-tax-credit",
    name: { official: mk === HC ? `Health Insurance Marketplace for ${name} (HealthCare.gov)` : mk.site, plain: "Where to buy health insurance and get the premium tax credit", es: "Donde comprar seguro médico con el crédito tributario" },
    categories: ["health", "tax-credit"], who: `People in ${name} who buy their own health insurance. ${mk === HC ? `${name} uses HealthCare.gov.` : `${name} runs its own Marketplace.`}`,
    apply: applyFrom(mk), calculator: { estimates: true, result: "acaPTC", policyengine: { id: "aca_subsidies", variable: "aca_ptc", status: "complete" } },
    sources: [src(mk.site, mk.url, "application")], last_checked: CHECKED, confidence: "confirmed",
  });
  if (s.bhpName || st === "DC") {
    out.push({
      id: `${lc}-basic-health-program`, jurisdiction: st,
      name: { official: s.bhpName || "Basic Health Program", plain: "Low-cost health coverage for adults who earn a little too much for Medicaid", es: "Seguro médico de bajo costo para adultos que ganan un poco más del límite de Medicaid" },
      categories: ["health"], who: `Adults in ${name} with incomes just above the Medicaid limit who don't have affordable coverage from a job.`,
      apply: applyFrom(s.medicaid || mk), calculator: { estimates: true, result: "basicHealthProgram", policyengine: { id: "medicaid", variable: "is_basic_health_program_eligible", status: "complete" } },
      sources: [src((s.medicaid || mk).site, (s.medicaid || mk).url, "application")], last_checked: CHECKED,
      confidence: "partial",
      notes: s.bhpName ? "Income band from PolicyEngine's parameters." : "PolicyEngine lists DC among the Basic Health Program states (gov.hhs.basic_health_program.eligibility.active_states). DC's adult Medicaid limit is above the program's income band, so the calculator normally shows Medicaid instead. DC's own name and page for the program weren't confirmed.",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Programs PolicyEngine models in each state (unconfirmed until checked).
// ---------------------------------------------------------------------------------------------------------------
const PARENT = {
  tanf: { federal: "us-tanf", categories: ["cash"], plain: "Cash help for families with children", es: "Ayuda en efectivo para familias con niños", who: (n) => `Families with children and very low incomes in ${n}. ${n} sets the income limits, amounts and work rules.` },
  ccdf: { federal: "us-ccdf", categories: ["child-care"], plain: "Help paying for child care", es: "Ayuda para pagar el cuidado de niños", who: (n) => `Working families with low incomes in ${n}, and families in school or training, with children under 13.` },
  liheap: { federal: "us-liheap", categories: ["energy"], plain: "Help paying heating and cooling bills", es: "Ayuda para pagar las facturas de energía", who: (n) => `Households with low incomes in ${n} that pay for home energy.` },
  ssi_state_supplement: { federal: "us-ssi", categories: ["cash", "disability", "senior"], plain: "Extra monthly payment added to SSI", es: "Pago mensual adicional al SSI", who: (n) => `People in ${n} who get SSI (65 or older, blind or disabled), and in some cases people with slightly more income.` },
  school_meals: { federal: "us-school-meals", categories: ["food", "education"], plain: "Free or lower-cost school meals paid by the state", es: "Comidas escolares gratis o más baratas pagadas por el estado", who: (n) => `Students in ${n}'s public schools.` },
  head_start: { federal: "us-head-start", categories: ["child-care", "education"], plain: "State preschool and early learning", es: "Preescolar del estado", who: (n) => `Young children in ${n} from families with low incomes.` },
  state_income_tax: { federal: null, categories: ["tax-credit"], plain: null, es: null, who: null },
};
const CATEGORY_BY_ID = [
  [/_ui$/, ["employment", "cash"], "Weekly payments after losing a job", "Pagos semanales después de perder el trabajo", (n) => `Workers in ${n} who lost their job through no fault of their own and meet the state's earnings rules.`],
  [/premium|covered_connecticut|connector_care|njhps|rimap|cascade|chp$|omnisalud/, ["health"], "Help paying for health coverage", "Ayuda para pagar el seguro médico", (n) => `People in ${n} who buy coverage through the state's Marketplace or meet the program's own rules.`],
  [/general_relief|general_assistance|caap|gac|power|eaedc|oap|capi|aabd/, ["cash"], "Cash assistance", "Ayuda en efectivo", (n) => `People with very low incomes in ${n} who meet the program's rules (often adults without children, or older or disabled people).`],
  [/care$|fera|liheap|share|iqd|ihwap|ez_save/, ["energy"], "Help with energy bills", "Ayuda con las facturas de energía", (n) => `Households with low incomes in ${n}.`],
  [/cvrp|drive_clean|clean|rebate/, ["energy", "transportation"], "Rebate for clean vehicles or home energy", "Reembolso para vehículos o energía limpia", (n) => `People in ${n} who meet the program's rules.`],
  [/fpp|ibccp|hbwd|ms_wd/, ["health"], "Health coverage program", "Programa de cobertura médica", (n) => `People in ${n} who meet the program's rules.`],
  [/mbta|cta|bap|dart|rides|transit|fare/, ["transportation"], "Reduced transit fares", "Tarifas reducidas de transporte público", (n) => `Riders in ${n} with low incomes, older adults or people with disabilities, depending on the program.`],
  [/infant|expectant/, ["cash"], "Payments for new and expecting parents", "Pagos para padres nuevos y futuros", (n) => `Parents in ${n} who meet the program's rules.`],
  [/wftc|eitc/, ["tax-credit", "cash"], "Local tax credit for people who work", "Crédito tributario local para personas que trabajan", (n) => `Working people with low to moderate incomes in ${n}.`],
  [/ipass|scretd|veterans_property|blind_worker/, ["tax-credit"], "Tax or fee relief", "Alivio de impuestos o cuotas", (n) => `People in ${n} who meet the program's rules.`],
];
const SKIP = /income_tax$|payroll_taxes|wage_tax|earnings_tax|occupational|occupational_privilege|county_income_tax|local_income_tax|multnomah_pfa|hi_tdi|chapter_7|ltss|repayment|save_plan|pay_as_you_earn|tiered_standard|income_contingent|income_based_repayment|clean_vehicle_credits|residential_clean_energy|ira_tax_credits|doe_/;

function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60); }

function peRecords() {
  const out = [];
  for (const e of coverage.programs) {
    if (e.jurisdiction === "US") continue;
    const st = e.jurisdiction;
    const name = STATE_NAMES[st];
    if (!name) continue;
    const parentKey = e.parent || null;
    const idPart = parentKey ? (e.variable || e.name) : e.policyengine_id;
    if (SKIP.test(e.policyengine_id) || (parentKey && SKIP.test(parentKey) && parentKey !== "state_income_tax")) continue;
    let categories, plain, es, who, federalProgram = null;
    if (parentKey === "state_income_tax") {
      categories = ["tax-credit", "cash"];
      plain = e.credit === "eitc" ? "State tax credit for people who work" : "State tax credit for families with children";
      es = e.credit === "eitc" ? "Crédito tributario estatal para personas que trabajan" : "Crédito tributario estatal para familias con hijos";
      who = e.credit === "eitc" ? `People in ${name} who work and earn low to moderate incomes; usually tied to the federal EITC.` : `Families in ${name} with children who meet the credit's age and income rules.`;
      federalProgram = e.credit === "eitc" ? "us-eitc" : "us-ctc";
    } else if (parentKey && PARENT[parentKey]) {
      const t = PARENT[parentKey];
      ({ categories, plain, es } = t);
      who = t.who(name);
      federalProgram = t.federal;
    } else {
      const m = CATEGORY_BY_ID.find(([re]) => re.test(e.policyengine_id) || re.test(e.variable || ""));
      if (!m) { console.warn(`no category for ${e.policyengine_id}; skipped`); continue; }
      [, categories, plain, es] = m;
      who = m[4](e.locality ? `${e.locality}, ${name}` : name);
      if (/_ui$/.test(e.policyengine_id) && !e.locality) federalProgram = "us-unemployment-insurance";
    }
    const id = `${st.toLowerCase()}-${slug(String(idPart).replace(new RegExp(`^${st.toLowerCase()}_`), ""))}`;
    out.push({
      id, jurisdiction: st, ...(e.locality ? { locality: e.locality } : {}),
      name: { official: e.full_name || e.name, plain, es }, ...(federalProgram ? { federal_program: federalProgram } : {}),
      ...(e.agency && e.agency !== "State" && e.agency !== "Local" ? { agency: { name: e.agency } } : {}),
      categories, who,
      calculator: { estimates: false, policyengine: { id: e.policyengine_id, ...(e.variable ? { variable: e.variable } : {}), ...(e.status ? { status: e.status } : {}) } },
      sources: fromPE(e.sources), last_checked: CHECKED, confidence: "unconfirmed",
      notes: "Listed because PolicyEngine models it. Not yet checked on the agency's own page: confirm before relying on it.",
    });
  }
  return out;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const files = { US: FEDERAL };
  for (const st of Object.keys(STATE_NAMES)) files[st] = stateCore(st);
  for (const r of peRecords()) {
    const list = files[r.jurisdiction];
    let id = r.id; let n = 2;
    while (list.some((x) => x.id === id)) id = `${r.id}-${n++}`;
    list.push({ ...r, id });
  }
  let added = 0;
  for (const [j, seeds] of Object.entries(files)) {
    const file = path.join(OUT, `${j.toLowerCase()}.json`);
    const existing = !RESET && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    const programs = existing ? existing.programs : [];
    for (const s of seeds) {
      const old = programs.find((p) => p.id === s.id || (s.calculator.policyengine && p.calculator?.policyengine?.id === s.calculator.policyengine.id && p.jurisdiction === s.jurisdiction && !s.calculator.estimates));
      if (!old) { programs.push(s); added++; } else if (s.calculator.policyengine) old.calculator.policyengine = s.calculator.policyengine;
    }
    const doc = { schema_version: 1, jurisdiction: j, jurisdiction_name: j === "US" ? "United States (federal)" : STATE_NAMES[j], programs };
    fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
  }
  console.log(`${added} records added in ${Object.keys(files).length} files`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
