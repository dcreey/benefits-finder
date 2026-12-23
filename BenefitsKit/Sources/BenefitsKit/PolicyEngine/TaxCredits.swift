// Benefits Finder — federal Earned Income Tax Credit and Child Tax Credit.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2), simplified. Source files:
// variables/gov/irs/credits/earned_income/ (eitc.py, eitc_phased_in.py, eitc_reduction.py, eitc_maximum.py,
// eitc_phase_out_start.py, eligibility/eitc_childless_age_eligible.py), variables/gov/irs/credits/ctc/
// (ctc.py, ctc_value.py, maximum/individual/*.py, phase_out/*.py, refundable/refundable_ctc.py,
// refundable/ctc_phase_in.py, refundable/ctc_refundable_maximum.py, refundable/ctc_limiting_tax_liability.py),
// and the regular income tax (variables/gov/irs/tax/, standard and senior deductions).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).
//
// Not ported: investment income, self-employment, students aged 19-23 as qualifying children, the
// identification (SSN) rules (everyone is assumed to have a valid SSN), other credits that come before the CTC,
// the deductions for tips, overtime and car-loan interest, itemized deductions, state credits.

import Foundation

struct TaxCreditResult {
    var filingStatus: String
    var agi: Double
    var taxableIncome: Double
    var incomeTaxBeforeCredits: Double
    var eitc: Double
    var eitcSteps: [Step]
    var ctcValue: Double
    var refundableCTC: Double
    var ctcSteps: [Step]
    var cdcc: Double
    var cdccSteps: [Step]
}

enum TaxCreditRules {
    static func compute(_ h: Household, year p: ParameterSnapshot) throws -> TaxCreditResult {
        let qualifyingChildAge = 19.0  // under 19 at the end of the year (students to 24 not asked)
        let eitcChildren = h.children.filter { Double($0.age) < qualifyingChildAge }.count
        let filingStatus = h.isMarriedCouple ? "JOINT" : (eitcChildren > 0 ? "HEAD_OF_HOUSEHOLD" : "SINGLE")
        let earned = h.annualEarnings
        let agi = earned + h.annualUnemployment

        // Regular income tax before credits (needed because most of the CTC only reduces tax owed).
        let sd = "gov.irs.deductions.standard"
        var deduction = try p.number("\(sd).amount.\(filingStatus)")
        let agedThreshold = try p.number("\(sd).aged_or_blind.age_threshold")
        let aged = h.adults.filter { Double($0.age) >= agedThreshold }.count
        deduction += Double(aged) * (try p.number("\(sd).aged_or_blind.amount.\(filingStatus)"))
        // The 2025-2028 deduction for people 65 and older, phased out above an income threshold.
        if aged > 0, p.has("gov.irs.deductions.senior_deduction.amount") {
            let s = "gov.irs.deductions.senior_deduction"
            let phaseOut = try p.scale("\(s).phase_out_rate.\(h.isMarriedCouple ? "joint" : "other")").marginal(agi)
            deduction += max(0, Double(aged) * (try p.number("\(s).amount")) - phaseOut)
        }
        let taxable = max(0, agi - deduction)
        var tax = 0.0
        var lower = 0.0
        for i in 1...7 {
            let rate = try p.number("gov.irs.income.bracket.rates.\(i)")
            let upper = try p.number("gov.irs.income.bracket.thresholds.\(i).\(filingStatus)")
            if taxable > lower { tax += (min(taxable, upper) - lower) * rate }
            lower = upper
        }

        // Child and Dependent Care Credit (variables/gov/irs/credits/cdcc/): a share of care costs for children under
        // 13, capped per child and by the lower earner's earnings, and limited to the tax owed.
        let cd = "gov.irs.credits.cdcc"
        let careKids = h.children.filter { Double($0.age) < (try? p.number("\(cd).eligibility.child_age")) ?? 13 }.count
        let cappedKids = min(Double(careKids), try p.number("\(cd).eligibility.max"))
        let careExpenses = h.monthlyChildCare * 12
        var cdcc = 0.0
        var cdccSteps: [Step] = []
        if careKids > 0 && careExpenses > 0 {
            let limit = (try p.number("\(cd).max")) * cappedKids
            // (Deemed earnings for a spouse who is a student or disabled are not asked about.)
            let earningsLimit = h.isMarriedCouple ? min(h.adults[0].annualEarnings, h.adults[1].annualEarnings) : earned
            let relevant = min(min(careExpenses, limit), earningsLimit)
            let po = "\(cd).phase_out"
            let increments = (max(0, agi - (try p.number("\(po).start"))) / (try p.number("\(po).increment"))).rounded(.up)
            let firstRate = max(try p.number("\(po).min"), (try p.number("\(po).max")) - increments * (try p.number("\(po).rate")))
            var rate: Double
            if try p.bool("\(po).amended_structure.applies") {
                let a = "\(po).amended_structure"
                let second = (max(0, agi - (try p.number("\(a).second_start.\(filingStatus)"))) / (try p.number("\(a).second_increment.\(filingStatus)"))).rounded(.up)
                rate = max(try p.number("\(a).second_min"), firstRate - second * (try p.number("\(po).rate")))
            } else {
                let second = (max(0, agi - (try p.number("\(po).second_start"))) / (try p.number("\(po).increment"))).rounded(.up)
                rate = max(0, firstRate - second * (try p.number("\(po).rate")))
            }
            let potential = relevant * rate
            cdcc = min(potential, max(0, tax))
            cdccSteps = [Step("cdcc.step.expenses", .money(careExpenses)), Step("cdcc.step.counted", .money(relevant)),
                         Step("cdcc.step.rate", .percent(rate)), Step("cdcc.step.potential", .money(potential)),
                         Step("cdcc.step.taxLimit", .money(max(0, tax))), Step("cdcc.step.result", .money(cdcc))]
        }

        // EITC.
        let e = "gov.irs.credits.eitc"
        var eitcSteps: [Step] = [Step("eitc.step.children", .count(eitcChildren)), Step("eitc.step.earnings", .money(earned))]
        let minAge = try p.number("\(e).eligibility.age.min")
        let maxAge = try p.number("\(e).eligibility.age.max")
        let childlessAgeOK = h.adults.contains { Double($0.age) >= minAge && Double($0.age) <= maxAge }
        var eitc = 0.0
        if eitcChildren > 0 || childlessAgeOK {
            let count = Double(min(eitcChildren, 3))
            let maximum = try p.scale("\(e).max").amount(at: count)
            let phasedIn = min(maximum, earned * (try p.scale("\(e).phase_in_rate").amount(at: count)))
            let start = try p.scale("\(e).phase_out.start").amount(at: count)
                + (h.isMarriedCouple ? try p.scale("\(e).phase_out.joint_bonus").amount(at: count) : 0)
            let reduction = (try p.scale("\(e).phase_out.rate").amount(at: count)) * max(0, max(earned, agi) - start)
            eitc = max(0, min(phasedIn, max(0, maximum - reduction)))
            eitcSteps += [Step("eitc.step.maximum", .money(maximum)), Step("eitc.step.phasedIn", .money(phasedIn)),
                          Step("eitc.step.phaseOutStart", .money(start)), Step("eitc.step.reduction", .money(reduction))]
        } else {
            eitcSteps.append(Step("eitc.step.ageRule"))
        }
        eitcSteps.append(Step("eitc.step.result", .money(eitc)))

        // CTC: up to the base amount per child under 17; $500 for other dependents (children 17 and 18 here).
        let c = "gov.irs.credits.ctc"
        let base = try p.scale("\(c).amount.base")
        var childAmounts: [Double] = []
        var otherDependents = 0.0
        for child in h.children where Double(child.age) < qualifyingChildAge {
            let amount = base.amount(at: Double(child.age))
            if amount > 0 { childAmounts.append(amount) } else { otherDependents += try p.number("\(c).amount.adult_dependent") }
        }
        let maximum = childAmounts.reduce(0, +) + otherDependents
        let threshold = try p.number("\(c).phase_out.threshold.\(filingStatus)")
        let increments = (max(0, agi - threshold) / (try p.number("\(c).phase_out.increment"))).rounded(.up)
        let ctc = max(0, maximum - increments * (try p.number("\(c).phase_out.amount")))
        let individualMax = try p.number("\(c).refundable.individual_max")
        let refundableMax = childAmounts.reduce(0) { $0 + min($1, individualMax) }
        var phaseIn = try p.number("\(c).refundable.phase_in.rate") * max(0, earned - (try p.number("\(c).refundable.phase_in.threshold")))
        if Double(childAmounts.count) >= (try p.number("\(c).refundable.phase_in.min_children_for_ss_taxes_minus_eitc")) {
            let payrollRate = try p.number("gov.irs.payroll.social_security.rate.employee") + (try p.number("gov.irs.payroll.medicare.rate.employee"))
            phaseIn = max(phaseIn, max(0, earned * payrollRate - eitc))
        }
        let limitingTax = max(0, tax - cdcc)  // the CDCC comes before the CTC
        let refundable = min(min(refundableMax, ctc), min(ctc, limitingTax + phaseIn) - min(ctc, limitingTax))
        let ctcValue = min(ctc, limitingTax + refundable)
        let ctcSteps: [Step] = [
            Step("ctc.step.children", .count(childAmounts.count)),
            Step("ctc.step.maximum", .money(maximum)),
            Step("ctc.step.taxBeforeCredits", .money(tax)),
            Step("ctc.step.refundable", .money(refundable)),
            Step("ctc.step.result", .money(ctcValue)),
        ]
        return TaxCreditResult(filingStatus: filingStatus, agi: agi, taxableIncome: taxable, incomeTaxBeforeCredits: tax,
                               eitc: eitc, eitcSteps: eitcSteps, ctcValue: ctcValue, refundableCTC: refundable, ctcSteps: ctcSteps,
                               cdcc: cdcc, cdccSteps: cdccSteps)
    }
}
