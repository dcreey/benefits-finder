// Benefits Finder — Medicaid and CHIP eligibility (the income-based "MAGI" groups).
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/hhs/medicaid/eligibility/categories/ (infant, young_child, older_child, young_adult, adult,
// parent, pregnant: the *_fc.py income tests and *_nfc.py non-financial tests), medicaid_category.py,
// variables/gov/hhs/medicaid/income/medicaid_income_level.py (medicaid_income_eligible, including the
// round-up of the monthly standard), medicaid_household_size.py, medicaid_household_pregnancies.py,
// variables/gov/hhs/chip/is_chip_eligible_child.py, chip_household_size.py.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
//
// Not ported: immigration rules, SSI recipients, seniors and people with disabilities (non-MAGI groups),
// medically needy, the work requirements that start in 2027, state-specific schedules that override the
// percentage limits (Florida's dollar tables, Texas's parent limits and others), Oregon's and other states'
// special child groups, children with other coverage, CHIP for pregnant people where a state uses it.

import Foundation

struct HealthCoverageResult {
    enum Category: String { case infant, youngChild, olderChild, pregnant, parent, youngAdult, adult }
    struct Person {
        var ref: PersonRef
        var age: Int
        var medicaid: Category?
        var chip: Bool
        var incomeRatio: Double
        var limit: Double?
        var householdSize: Int
        /// Left out of the adult group by the Medicaid work requirement (from 2027).
        var workRule: Bool = false
        /// Eligible for the state's Basic Health Program (New York's Essential Plan) instead.
        var basicHealthProgram: Bool = false
    }
    var people: [Person]
    var magi: Double
}

extension PersonRef {
    var adultIndex: Int? { if case .adult(let i) = self { return i } else { return nil } }
}

enum MedicaidRules {
    /// - Parameter snapPassThrough: adults exempt from the Medicaid work requirement because they get SNAP and are
    ///   subject to its work rules.
    static func compute(_ h: Household, year p: ParameterSnapshot, snapPassThrough: Set<PersonRef> = []) throws -> HealthCoverageResult {
        let state = h.state.rawValue
        let c = "gov.hhs.medicaid.eligibility.categories"
        // MAGI: for these households, adjusted gross income (wages plus unemployment benefits). Children have no income.
        let magi = h.annualEarnings + h.annualUnemployment
        let taxUnitSize = h.size
        let pregnancies = h.adults.filter(\.isPregnant).count
        let otherCap = min(1, try p.number("gov.hhs.medicaid.household.pregnant_member_expected_children_cap.\(state)"))
        let chipCap = min(1, try p.number("gov.hhs.chip.household.pregnant_member_expected_children_cap.\(state)"))

        let dependentChildAge = try p.number("\(c).parent.dependent_child.age_limit.\(state)")
        let hasDependentChild = h.children.contains { Double($0.age) < dependentChildAge }

        // The household's income test: income at or below the monthly standard, which is rounded up to a dollar.
        func eligible(limit: Double, size: Int) throws -> Bool {
            guard limit.isFinite else { return limit > 0 }
            let fpg = try Rules.fpg(size: size, state: state, p)
            let monthly = Rules.ceilCents(fpg * limit / 12)
            return magi <= monthly * 12
        }

        var people: [HealthCoverageResult.Person] = []
        var members: [(PersonRef, Int, Bool)] = h.adults.enumerated().map { (.adult($0.offset), $0.element.age, $0.element.isPregnant) }
        members += h.children.enumerated().map { (.child($0.offset), $0.element.age, false) }

        for (ref, age, pregnant) in members {
            let ownExpected = pregnant ? 1 : 0
            let fromOthers = Int(otherCap) * (pregnancies - ownExpected)  // each pregnancy here expects one child
            let size = taxUnitSize + ownExpected + fromOthers
            let chipSize = taxUnitSize + ownExpected + Int(chipCap) * (pregnancies - ownExpected)
            let fpg = try Rules.fpg(size: size, state: state, p)
            var category: HealthCoverageResult.Category?
            var usedLimit: Double?
            let a = Double(age)

            func test(_ cat: HealthCoverageResult.Category, _ limitPath: String) throws {
                guard category == nil else { return }
                let limit = try p.number(limitPath)
                if try eligible(limit: limit, size: size) { category = cat; usedLimit = limit } else if usedLimit == nil { usedLimit = limit }
            }

            // The order of medicaid_category's select().
            let infantAge = try p.number("\(c).infant.age_range.\(state == "CA" ? "in_ca" : "other")")
            if a < infantAge { try test(.infant, "\(c).infant.income_limit.\(state)") }
            if try p.scale("\(c).young_child.age_range").amount(at: a) != 0 { try test(.youngChild, "\(c).young_child.income_limit.\(state)") }
            if try p.scale("\(c).older_child.age_range").amount(at: a) != 0 { try test(.olderChild, "\(c).older_child.income_limit.\(state)") }
            if pregnant { try test(.pregnant, "\(c).pregnant.income_limit.\(state)") }
            if case .adult = ref, hasDependentChild { try test(.parent, "\(c).parent.income_limit.\(state)") }
            if try p.scale("\(c).young_adult.age_range").amount(at: a) != 0 { try test(.youngAdult, "\(c).young_adult.income_limit.\(state)") }
            // The adult (expansion) group: 19 to 64 and not on Medicare. Parents' children are assumed covered.
            if try p.scale("\(c).adult.age_range").amount(at: a) != 0 { try test(.adult, "\(c).adult.income_limit.\(state)") }

            // The community engagement (work) requirement for the adult group, from 2027 (P.L. 119-21; ported from
            // medicaid_work_requirement_eligible.py): 80 hours a month of work, or income of at least 80 hours at
            // the federal minimum wage, unless exempt. Only the exemptions the app asks about are applied
            // (pregnancy, a child at home at or under the age limit); students, disability, medical frailty and
            // the pass-through for people meeting SNAP's or TANF's work rules are not asked.
            var workRule = false
            let w = "gov.hhs.medicaid.eligibility.work_requirements"
            if category == .adult, p.has("\(w).applies"), try p.bool("\(w).applies"),
               try p.scale("\(w).age_range").amount(at: a) != 0, !pregnant {
                let dependentAge = try p.number("\(w).dependent_age_limit")
                let hasChild = h.children.contains { Double($0.age) <= dependentAge }
                let threshold = try p.number("\(w).monthly_hours_threshold")
                let hours = h.adults.indices.contains(ref.adultIndex ?? -1) ? h.adults[ref.adultIndex!].weeklyHours * 52 / 12 : 0
                let incomeOK = magi >= (try p.number("gov.dol.minimum_wage")) * threshold * 12
                if !(hasChild || hours >= threshold || incomeOK || snapPassThrough.contains(ref)) { category = nil; workRule = true }
            }

            // CHIP for children not eligible for Medicaid.
            var chip = false
            if category == nil, a < (try p.number("gov.hhs.chip.child.max_age")) {
                let limit = try p.number("gov.hhs.chip.child.income_limit.\(state)")
                if limit > 0, try eligible(limit: limit, size: chipSize) { chip = true; usedLimit = limit }
            }
            // Basic Health Program (is_basic_health_program_eligible.py): adults in the income band above Medicaid,
            // in the states that run one.
            var bhp = false
            let b = "gov.hhs.basic_health_program.eligibility"
            if category == nil, !chip, p.has(b), try p.strings("\(b).active_states").contains(state), !h.offeredAffordableJobInsurance,
               a >= (try p.number("\(b).min_age")), a < (try p.number("\(b).max_age")) {
                let expanded = try p.strings("\(b).expanded_income_limit_states").contains(state)
                let limit = try p.number("\(b).\(expanded ? "expanded_income_limit" : "income_limit")")
                let level = magi / fpg
                if level >= (try p.number("\(b).income_floor")) && level <= limit { bhp = true; usedLimit = limit }
            }
            people.append(.init(ref: ref, age: age, medicaid: category, chip: chip, incomeRatio: magi / fpg,
                                limit: usedLimit, householdSize: size, workRule: workRule, basicHealthProgram: bhp))
        }
        return HealthCoverageResult(people: people, magi: magi)
    }
}
