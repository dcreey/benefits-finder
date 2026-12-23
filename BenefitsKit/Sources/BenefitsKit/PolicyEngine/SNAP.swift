// Benefits Finder — SNAP (food assistance), monthly.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified to the households the app asks
// about. Source files: variables/gov/usda/snap/ (snap_federal_allotment_before_eligibility.py,
// snap_max_allotment.py, snap_min_allotment.py, snap_expected_contribution.py, income/snap_net_income.py,
// income/snap_income_standard_helpers.py, income/deductions/*.py, income/deductions/shelter/*.py,
// eligibility/is_snap_eligible.py, eligibility/meets_snap_*_test.py) and variables/gov/hhs/tanf/non_cash/
// (broad-based categorical eligibility).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
//
// Not ported (the app doesn't ask, or assumes): immigration and student rules, exemptions from the ABAWD time
// limit other than age, pregnancy, unemployment benefits and work, disability (only age 60+ makes a household
// "elderly or disabled"), medical costs of people with disabilities, child support and homeless deductions,
// limited and individual utility allowances, Alaska's regions, the Maryland, DC and New Jersey minimum benefits,
// SSI and TANF cash assistance (and their categorical eligibility).

import Foundation

struct SNAPResult {
    var eligible: Bool
    var monthly: Double
    var steps: [Step]
    /// Adults left out of the SNAP household by the work rule for adults without young children (ABAWD).
    var workRuleExcluded: [PersonRef]
}

enum SNAPRules {
    static func compute(_ h: Household, month p: ParameterSnapshot, fpgDate pF: ParameterSnapshot,
                        januaryGuidelines pJ: ParameterSnapshot, month monthNumber: Int) throws -> SNAPResult {
        let state = h.state.rawValue
        let group = Rules.stateGroup(state)
        let region = group == "CONTIGUOUS_US" ? "CONTIGUOUS_US" : group  // Alaska's rural regions not modeled
        // The time limit for able-bodied adults without dependents (7 U.S.C. 2015(o), as amended by P.L. 119-21):
        // an adult it applies to who works under 80 hours a month is left out of the SNAP household, and only a
        // share of their income and of the household's expenses counts (7 CFR 273.11(c)(2); is_snap_prorated_income_member.py,
        // snap_income_counted_share.py, snap_expense_counted_share.py). Policyengine-us treats the limit as already used up.
        let excluded = try workRuleExcluded(h, p)
        let n = h.size - excluded.count
        var steps: [Step] = []
        for ref in excluded { steps.append(Step("snap.step.workRule", .none, person: ref)) }
        steps.append(Step("snap.step.size", .count(n)))
        if n == 0 {
            steps.append(Step("snap.step.result", .yes(false)))
            return SNAPResult(eligible: false, monthly: 0, steps: steps, workRuleExcluded: excluded)
        }

        // Income (annual inputs spread evenly over the year), with left-out members' income prorated.
        let fraction = Double(n) / Double(h.size)
        func share(_ ref: PersonRef) -> Double { excluded.contains(ref) ? fraction : 1 }
        let earned = h.adults.enumerated().reduce(0) { $0 + $1.element.annualEarnings * share(.adult($1.offset)) } / 12
        let unearned = h.annualUnemployment * share(.adult(0)) / 12
        let expenseShare = max(1 - Double(excluded.count) * (1 - fraction) / Double(h.size), 0)
        let gross = earned + unearned
        steps.append(Step("snap.step.grossIncome", .money(gross)))

        let elderlyAge = try p.number("gov.usda.elderly_age_threshold")
        let elderlyOrDisabled = h.adults.enumerated().contains { !excluded.contains(.adult($0.offset)) && Double($0.element.age) >= elderlyAge }

        // Deductions (7 U.S.C. 2014(e)).
        let d = "gov.usda.snap.income.deductions"
        let standard = try p.number("\(d).standard.\(group).\(min(max(n, 1), 6))")
        let earnedDeduction = earned * (try p.number("\(d).earned_income"))
        let careDeduction = h.monthlyChildCare * expenseShare
        // Excess medical expense deduction for elderly members (snap_excess_medical_expense_deduction.py): costs
        // above the disregard, or the state's standard amount if higher and there are any.
        var medicalDeduction = 0.0
        if elderlyOrDisabled && h.monthlyMedicalCostsOlder > 0 {
            let m = "\(d).excess_medical_expense"
            let excess = max(h.monthlyMedicalCostsOlder - (try p.number("\(m).disregard")), 0)
            let standardMedical = excess > 0 ? ((try? p.number("\(m).standard.\(state)")) ?? 0) : 0
            medicalDeduction = max(excess, standardMedical)
        }
        let preShelter = max(gross - standard - earnedDeduction - careDeduction - medicalDeduction, 0)

        // Standard utility allowance: for heating or cooling costs, or deemed in "heat and eat" states.
        let alwaysStandard = (try? p.bool("\(d).utility.always_standard.\(state)")) ?? false
        let heatAndEatNeedsElderly = try p.bool("\(d).utility.heat_and_eat_requires_elderly_disabled")
        let deemed = alwaysStandard && (!heatAndEatNeedsElderly || elderlyOrDisabled)
        var utility = 0.0
        if h.paysHeatingOrCooling || deemed {
            let sizeStates = try p.strings("\(d).utility.standard.by_household_size.states")
            if sizeStates.contains(state) {
                utility = try p.number("\(d).utility.standard.by_household_size.amount.\(state).\(max(1, min(10, n)))")
            } else {
                utility = try p.number("\(d).utility.standard.main.\(utilityRegion(h))")
            }
        }
        let s = "\(d).excess_shelter_expense"
        let housing = h.monthlyRent * expenseShare + utility
        let uncappedShelter = max(housing - (try p.number("\(s).income_share_disregard")) * preShelter, 0)
        let shelterCap = try p.number("\(s).cap.\(region)")
        let shelter = elderlyOrDisabled ? uncappedShelter : min(uncappedShelter, shelterCap)

        steps.append(Step("snap.step.standardDeduction", .money(standard)))
        if earnedDeduction > 0 { steps.append(Step("snap.step.earnedDeduction", .money(earnedDeduction))) }
        if careDeduction > 0 { steps.append(Step("snap.step.childCareDeduction", .money(careDeduction))) }
        if medicalDeduction > 0 { steps.append(Step("snap.step.medicalDeduction", .money(medicalDeduction))) }
        if utility > 0 { steps.append(Step("snap.step.utilityAllowance", .money(utility))) }
        if shelter > 0 { steps.append(Step("snap.step.shelterDeduction", .money(shelter))) }

        let net = Rules.roundHalfUp(max(0, gross - (standard + earnedDeduction + careDeduction + medicalDeduction + shelter)))
        steps.append(Step("snap.step.netIncome", .money(net)))

        // Income standards (7 CFR 273.9(a)(3)): rate x monthly guideline, rounded up, with a separately rounded
        // increment above the threshold size.
        let l = "gov.usda.snap.income.limit"
        let first = try pF.number("gov.hhs.fpg.first_person.\(group)") / 12
        let increment = try pF.number("gov.hhs.fpg.additional_person.\(group)") / 12
        let threshold = Int(try p.number("\(l).increment_household_size_threshold"))
        func standardFor(rate: Double) -> Double {
            let extra = max(n - threshold, 0)
            let thresholdSizeFPG = first + increment * Double(n - 1) - Double(extra) * increment
            return Rules.ceilCents(rate * thresholdSizeFPG) + Double(extra) * Rules.ceilCents(rate * increment)
        }
        let grossLimit = standardFor(rate: try p.number("\(l).gross"))
        let netLimit = standardFor(rate: try p.number("\(l).net"))
        let meetsGross = elderlyOrDisabled || gross <= grossLimit
        let meetsNet = net <= netLimit
        let assetLimit = try p.number("gov.usda.snap.asset_test.limit.\(elderlyOrDisabled ? "elderly_disabled" : "standard")")
        let meetsAssets = h.savings <= assetLimit

        // Broad-based categorical eligibility (the "TANF non-cash" route most states use).
        let t = "gov.hhs.tanf.non_cash"
        // The guideline vintage each state's standard is based on: the current year's guidelines once the month
        // reaches the state's re-basing month (October in most states). The app's SNAP month is December, which is
        // past every state's re-basing month, so only the current year's January guidelines are needed.
        let startMonth = try p.number("\(t).income_limit.fpg_year_start_month.\(state)")
        guard Double(monthNumber) >= startMonth else { throw ParameterError.missing("previous-year guidelines for \(state)") }
        let pV = pJ
        let tanfFPG = (try pV.number("gov.hhs.fpg.first_person.\(group)")
                       + (try pV.number("gov.hhs.fpg.additional_person.\(group)")) * Double(n - 1)) / 12
        var bbceRate = try p.number("\(t).income_limit.\(elderlyOrDisabled ? "gross_hheod" : "gross").\(state)")
        if state == "NY" {
            if careDeduction > 0 || elderlyOrDisabled {
                bbceRate = try p.number("\(t).income_limit.ny.dependent_care")
            } else if earned > 0 {
                bbceRate = try p.number("\(t).income_limit.ny.earned_income")
            }
        }
        let bbceGrossLimit = bbceRate * tanfFPG
        let netApplies = try p.bool("\(t).income_limit.net_applies.\(elderlyOrDisabled ? "hheod" : "non_hheod").\(state)")
        let bbceAssetLimit = try p.number("\(t).asset_limit.\(state)")
        let bbce = gross <= bbceGrossLimit && (!netApplies || meetsNet) && h.savings <= bbceAssetLimit

        if bbceRate > 0 && bbceRate.isFinite {
            steps.append(Step("snap.step.bbceGrossLimit", .money(bbceGrossLimit)))
        } else if !elderlyOrDisabled {
            steps.append(Step("snap.step.grossLimit", .money(grossLimit)))
        }
        steps.append(Step("snap.step.netLimit", .money(netLimit)))

        // Benefit: maximum allotment minus 30% of net income, at least the minimum for 1-2 people.
        let m = "gov.usda.snap.max_allotment"
        var maxAllotment = try p.number("\(m).main.\(region).\(min(n, 8))") + Double(max(0, n - 8)) * (try p.number("\(m).additional.\(region)"))
        if p.has("\(m).cap.\(region)") { maxAllotment = min(maxAllotment, try p.number("\(m).cap.\(region)")) }
        let expected = Rules.roundCents(net * (try p.number("gov.usda.snap.expected_contribution"))).rounded(.up)
        let mn = "gov.usda.snap.min_allotment"
        var minimum = 0.0
        if n <= Int(try p.number("\(mn).maximum_household_size")) {
            let refSize = Int(try p.number("\(mn).relevant_max_allotment_household_size"))
            minimum = (try p.number("\(mn).rate") * (try p.number("\(m).main.\(region).\(refSize)"))).rounded()
                + (try p.number("\(mn).published_adjustment.\(region)"))
        }
        let allotment = max(minimum, maxAllotment - expected)
        steps.append(Step("snap.step.maxAllotment", .money(maxAllotment)))
        steps.append(Step("snap.step.expectedContribution", .money(expected)))
        if minimum > 0 && allotment == minimum { steps.append(Step("snap.step.minimum", .money(minimum))) }

        let eligible = ((meetsNet && meetsGross && meetsAssets) || bbce) && allotment >= 1
        steps.append(Step("snap.step.result", .yes(eligible)))
        return SNAPResult(eligible: eligible, monthly: eligible ? allotment : 0, steps: steps, workRuleExcluded: excluded)
    }

    /// Ported from variables/gov/usda/snap/eligibility/work_requirements/ (is_subject_to_snap_abawd.py,
    /// is_snap_abawd_exempt.py, has_snap_abawd_household_child.py, meets_snap_abawd_work_requirements.py,
    /// is_in_snap_abawd_waived_area.py). Exemptions for disability, veterans, homelessness, former foster youth,
    /// tribal members and the state's discretionary exemptions are not asked about.
    static func workRuleExcluded(_ h: Household, _ p: ParameterSnapshot) throws -> [PersonRef] {
        let a = "gov.usda.snap.work_requirements.abawd"
        guard try p.bool("\(a).in_effect") else { return [] }
        let state = h.state.rawValue
        let waivedStates = try p.strings("\(a).waived_states")
        let countyKey = "\(a).waived_counties.\(state.lowercased())"
        let waivedCounties = p.has(countyKey) ? try p.strings(countyKey) : []
        if waivedStates.contains(state) || (h.county.map { waivedCounties.contains($0) } ?? false) { return [] }
        let childAge = try p.number("\(a).age_threshold.dependent")
        let ages = h.adults.map(\.age) + h.children.map(\.age)
        if ages.contains(where: { Double($0) < childAge }) { return [] }
        let exemptAge = try p.scale("\(a).age_threshold.exempted")
        let monthlyHours = try p.number("\(a).monthly_hours_threshold")
        // Exempt from work registration (is_snap_work_registration_exempt_non_age.py): getting unemployment
        // benefits, or working 30 hours a week or earning at least 30 times the federal minimum wage a week.
        let g = "gov.usda.snap.work_requirements.general"
        let weeklyHoursThreshold = try p.number("\(g).weekly_hours_threshold")
        let weeklyEarningsThreshold = (try p.number("gov.dol.minimum_wage")) * weeklyHoursThreshold
        var out: [PersonRef] = []
        for (i, adult) in h.adults.enumerated() {
            let receivesUI = i == 0 && h.annualUnemployment > 0  // the questionnaire's unemployment belongs to adult 1
            let employedExempt = adult.weeklyHours >= weeklyHoursThreshold || adult.annualEarnings / 52 >= weeklyEarningsThreshold
            let exempt = exemptAge.amount(at: Double(adult.age)) != 0 || adult.isPregnant || receivesUI || employedExempt
            let working = adult.weeklyHours * 52 / 12 >= monthlyHours
            if !exempt && !working { out.append(.adult(i)) }
        }
        // Children aged 18 count as adults for this rule (they have no earnings or hours in this app).
        for (i, child) in h.children.enumerated() where exemptAge.amount(at: Double(child.age)) == 0 {
            out.append(.child(i))
        }
        return out
    }

    /// Adults subject to SNAP's general work rules or the ABAWD time limit. A SNAP household member subject to
    /// either is exempt from Medicaid's work requirement (medicaid_community_engagement_pass_through_eligible.py).
    static func subjectToWorkRules(_ h: Household, _ p: ParameterSnapshot) throws -> Set<PersonRef> {
        let g = "gov.usda.snap.work_requirements.general"
        let a = "gov.usda.snap.work_requirements.abawd"
        let generalAge = try p.scale("\(g).age_threshold.exempted")
        let youngChild = try p.number("\(g).age_threshold.caring_dependent_child")
        let hasYoungChild = h.children.contains { Double($0.age) < youngChild }
        let weeklyHoursThreshold = try p.number("\(g).weekly_hours_threshold")
        let weeklyEarningsThreshold = (try p.number("gov.dol.minimum_wage")) * weeklyHoursThreshold
        let abawdChild = try p.number("\(a).age_threshold.dependent")
        let hasABAWDChild = (h.adults.map(\.age) + h.children.map(\.age)).contains { Double($0) < abawdChild }
        let abawdAge = try p.scale("\(a).age_threshold.exempted")
        var out = Set<PersonRef>()
        for (i, adult) in h.adults.enumerated() {
            let receivesUI = i == 0 && h.annualUnemployment > 0
            let employed = adult.weeklyHours >= weeklyHoursThreshold || adult.annualEarnings / 52 >= weeklyEarningsThreshold
            let nonAgeExempt = hasYoungChild || receivesUI || employed
            let subjectGeneral = generalAge.amount(at: Double(adult.age)) == 0 && !nonAgeExempt
            let abawdExempt = abawdAge.amount(at: Double(adult.age)) != 0 || adult.isPregnant || nonAgeExempt
            let subjectABAWD = !hasABAWDChild && !abawdExempt
            if subjectGeneral || subjectABAWD { out.insert(.adult(i)) }
        }
        return out
    }

    /// SNAP utility region: the state, except New York (New York City, Nassau/Suffolk, rest of state).
    static func utilityRegion(_ h: Household) -> String {
        guard h.state == .NY else { return h.state.rawValue }
        let nyc = ["NEW_YORK_COUNTY_NY", "KINGS_COUNTY_NY", "QUEENS_COUNTY_NY", "BRONX_COUNTY_NY", "RICHMOND_COUNTY_NY"]
        let nas = ["NASSAU_COUNTY_NY", "SUFFOLK_COUNTY_NY"]
        if let c = h.county, nyc.contains(c) { return "NY_NYC" }
        if let c = h.county, nas.contains(c) { return "NY_NAS" }
        return "NY_ONY"
    }
}
