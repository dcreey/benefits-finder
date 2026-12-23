// Benefits Finder — the Marketplace premium tax credit (ACA PTC).
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/aca/ptc/aca_ptc_before_filing_gate.py, aca_required_contribution_percentage.py,
// variables/gov/aca/eligibility/aca_magi_fraction.py, aca_ptc_income_eligible.py, aca_fpg.py,
// variables/gov/aca/slspc/slcsp_age_0.py, slcsp_age_curve_multiplier.py, aca_ptc_slcsp.py, and the county
// benchmark data in parameters/gov/hhs/medicaid/geography/*.csv.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
//
// Not ported: Vermont's family tiers (New York's are ported), Los Angeles County's ZIP-based rating areas, the
// below-poverty exception for some immigrants, job-based coverage offered to only some family members,
// the cost of the plan actually chosen (the estimate assumes the benchmark silver plan).

import Foundation

struct ACAGeography: Decodable, Sendable {
    struct County: Decodable, Sendable, Hashable, Identifiable {
        let id: String
        let ratingArea: Int
        let age40Cents: Int?
    }
    let sourceYear: Int
    let counties: [String: [County]]

    static func bundled() throws -> ACAGeography {
        guard let url = Bundle.module.url(forResource: "aca-geography", withExtension: "json") else {
            throw ParameterError.missing("aca-geography.json")
        }
        return try JSONDecoder().decode(ACAGeography.self, from: Data(contentsOf: url))
    }

    func county(_ id: String?, state: String) -> County? {
        guard let id else { return nil }
        return counties[state]?.first { $0.id == id }
    }
}

struct ACAResult {
    enum Status { case eligible, incomeTooLow, incomeTooHigh, noEnrollees, jobInsurance, notModeled }
    var status: Status
    var annualCredit: Double
    var enrollees: [PersonRef]
    var steps: [Step]
}

enum ACARules {
    static func ageFactor(state: String, age: Int, _ p: ParameterSnapshot) throws -> Double {
        let curves = ["AL", "DC", "MA", "MN", "MS", "NY", "OR", "UT", "VT"]
        let key = curves.contains(state) ? state.lowercased() : "default"
        return try p.scale("gov.aca.age_curves.\(key)").amount(at: Double(age))
    }

    /// - Parameters:
    ///   - p: parameters for the coverage year; `pPrior`: the year before (the guidelines the credit uses).
    ///   - coverage: Medicaid/CHIP results for the coverage year (people eligible for them can't get the credit).
    static func compute(_ h: Household, year p: ParameterSnapshot, priorYear pPrior: ParameterSnapshot,
                        coverage: HealthCoverageResult, geography: ACAGeography) throws -> ACAResult {
        let state = h.state.rawValue
        var steps: [Step] = []
        let familyTier = try p.bool("gov.aca.family_tier_states.\(state)")
        if familyTier && state != "NY" {
            return ACAResult(status: .notModeled, annualCredit: 0, enrollees: [], steps: [Step("aca.step.familyTierState")])
        }
        if h.offeredAffordableJobInsurance {
            return ACAResult(status: .jobInsurance, annualCredit: 0, enrollees: [], steps: [Step("aca.step.jobInsurance")])
        }
        let magi = h.annualEarnings + h.annualUnemployment
        let fpg = try Rules.fpg(size: h.size, state: state, pPrior)
        let fraction = (100 * max(0, magi) / fpg).rounded(.down) / 100
        steps.append(Step("aca.step.income", .money(magi)))
        steps.append(Step("aca.step.povertyShare", .percent(fraction)))

        let eligibility = try p.scale("gov.aca.ptc_income_eligibility")
        let atWhole = max(0, magi) / fpg <= fraction
        let incomeEligible = eligibility.amount(at: fraction) != 0 || (atWhole && eligibility.amount(at: fraction, rightClosed: true) != 0)
        let r = "gov.aca.required_contribution_percentage"
        let thresholds = try p.numbers("\(r).threshold")
        if !incomeEligible {
            let tooLow = fraction < 1
            steps.append(Step(tooLow ? "aca.step.belowPoverty" : "aca.step.abovePoverty", .percent(tooLow ? 1 : thresholds.last ?? 4)))
            return ACAResult(status: tooLow ? .incomeTooLow : .incomeTooHigh, annualCredit: 0, enrollees: [], steps: steps)
        }

        // Applicable percentage: linear within each bracket, rounded to a hundredth of a percent.
        let initial = try p.numbers("\(r).initial")
        let final = try p.numbers("\(r).final")
        var index = 0
        for (i, t) in thresholds.enumerated() where fraction >= t { index = i }
        index = min(max(index, 0), initial.count - 1)
        let start = thresholds[index]
        let end = index < thresholds.count - 1 ? thresholds[index + 1] : start + 1
        let position = min(max(end > start ? (fraction - start) / (end - start) : 0, 0), 1)
        let interpolated = initial[index] + position * (final[index] - initial[index])
        let applicable = (interpolated * 10_000 + 0.5 + 1e-4).rounded(.down) / 10_000
        steps.append(Step("aca.step.applicablePercentage", .percent(applicable)))
        let expectedContribution = magi * applicable
        steps.append(Step("aca.step.expectedContribution", .money(expectedContribution)))

        // Who would buy a Marketplace plan: everyone not eligible for Medicaid or CHIP.
        // People 65 and older are on Medicare instead (is_medicare_eligible).
        let enrollees = coverage.people.filter { $0.medicaid == nil && !$0.chip && !$0.basicHealthProgram && $0.age < 65 }
        if enrollees.isEmpty {
            return ACAResult(status: .noEnrollees, annualCredit: 0, enrollees: [], steps: steps + [Step("aca.step.allCovered")])
        }

        // Benchmark (second-lowest-cost silver) premium: the county's age-40 premium where PolicyEngine has it,
        // otherwise its rating-area estimate, priced by age; only the three oldest children are charged.
        let county = geography.county(h.county, state: state)
        let area = county?.ratingArea ?? 1
        var base: Double
        if let cents = county?.age40Cents, geography.sourceYear <= (Int(p.date.prefix(4)) ?? geography.sourceYear) {
            base = Double(cents) / 100 / (try ageFactor(state: state, age: 40, p))
            let year = Int(p.date.prefix(4)) ?? geography.sourceYear
            if year > geography.sourceYear { steps.append(Step("aca.step.premiumUprated")) }
        } else {
            base = try p.number("gov.aca.state_rating_area_cost.\(state).\(area)")
            steps.append(Step("aca.step.premiumEstimated"))
        }
        var monthly = 0.0
        if familyTier {
            // New York prices by family tier, not by age (slcsp_family_tier_category.py, slcsp_family_tier_multiplier.py).
            // Anyone 20 or under counts as a child for the tier, even a head of household or spouse
            // (family_tier_child_condition in is_aca_family_tier_dependent_child.py); with no older enrollee
            // to anchor the policy, it is priced child-only.
            let childAge = try p.number("gov.aca.slcsp.max_child_age")
            let adults = enrollees.filter { Double($0.age) > childAge }.count
            let kids = enrollees.count - adults
            let tier: String
            switch (adults, kids) {
            case (0, _): tier = "CHILD_ONLY"
            case (1, 0): tier = "ONE_ADULT"
            case (_, 0): tier = "TWO_ADULTS"
            case (1, _): tier = "ONE_ADULT_AND_ONE_OR_MORE_CHILDREN"
            default: tier = "TWO_ADULTS_AND_ONE_OR_MORE_CHILDREN"
            }
            monthly = base * (try p.number("gov.aca.family_tier_ratings.ny.\(tier)"))
            steps.append(Step("aca.step.familyTier"))
        } else {
            let maxChildAge = try p.number("gov.aca.slcsp.max_child_age")
            let maxChildren = Int(try p.number("gov.aca.max_child_count"))
            let kids = enrollees.filter { Double($0.age) <= maxChildAge }.sorted { $0.age > $1.age }
            let charged = enrollees.filter { Double($0.age) > maxChildAge } + kids.prefix(maxChildren)
            for person in charged { monthly += base * (try ageFactor(state: state, age: person.age, p)) }
        }
        let annualBenchmark = monthly * 12
        steps.append(Step("aca.step.benchmark", .money(annualBenchmark)))
        let credit = max(0, annualBenchmark - expectedContribution)
        steps.append(Step("aca.step.result", .money(credit)))
        return ACAResult(status: credit > 0 ? .eligible : .incomeTooHigh, annualCredit: credit,
                         enrollees: enrollees.map(\.ref), steps: steps)
    }
}
