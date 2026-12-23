// Benefits Finder — the on-device rules engine: PolicyEngine US's rules, ported to Swift.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2).
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).

import Foundation

/// Works everything out on the phone. Nothing is sent anywhere.
public struct OnDeviceEngine: BenefitsEngine {
    public let parameters: ParameterBundle
    let geography: ACAGeography

    public init() throws {
        parameters = try ParameterBundle.bundled()
        geography = try ACAGeography.bundled()
    }

    public init(parameters: ParameterBundle) throws {
        self.parameters = parameters
        geography = try ACAGeography.bundled()
    }

    public var info: EngineInfo {
        EngineInfo(id: "on-device", nameKey: "engine.onDevice.name", sendsDataOffDevice: false,
                   rulesVersion: "policyengine-us \(parameters.meta.version) (\(parameters.meta.commit.prefix(7)))")
    }

    /// Counties PolicyEngine knows for a state, for the questionnaire's county picker.
    public static func counties(in state: SupportedState) -> [String] {
        ((try? ACAGeography.bundled())?.counties[state.rawValue] ?? []).map(\.id)
    }

    public func estimate(_ household: Household) async throws -> BenefitsReport {
        try estimateSync(household)
    }

    public func estimateSync(_ h: Household) throws -> BenefitsReport {
        let periods = parameters.periods
        var results: [BenefitResult] = []

        // SNAP (monthly).
        let month = Int(periods.snapMonth.split(separator: "-")[1]) ?? 1
        let snapYear = String(periods.snapMonth.prefix(4))
        let snap = try SNAPRules.compute(h, month: try parameters.on(periods.snapMonth),
                                         fpgDate: try parameters.on(periods.snapFpgDate),
                                         januaryGuidelines: try parameters.on("\(snapYear)-01-01"), month: month)
        results.append(BenefitResult(program: .snap, eligibility: snap.eligible ? .likely : .unlikely,
                                     annualValue: snap.monthly * 12, showMonthly: true, steps: snap.steps,
                                     notes: (snap.workRuleExcluded.isEmpty ? [] : ["note.snap.workRule"]) + ["note.snap.assumptions"]))

        // Medicaid and CHIP (this year).
        let health = try MedicaidRules.compute(h, year: try parameters.on("\(periods.medicaidYear)-01-01"))
        var medicaidSteps: [Step] = [Step("health.step.income", .money(health.magi))]
        var chipSteps: [Step] = medicaidSteps
        for person in health.people {
            medicaidSteps.append(Step("health.step.incomeShare", .percent(person.incomeRatio), person: person.ref))
            if let cat = person.medicaid {
                medicaidSteps.append(Step("medicaid.category.\(cat.rawValue)", .percent(person.limit ?? 0), person: person.ref))
            } else {
                medicaidSteps.append(Step("medicaid.step.notEligible", person.limit.map { .percent($0) } ?? .none, person: person.ref))
                // Senior and disability Medicaid (non-MAGI) isn't ported: say so rather than "probably not".
                if person.age >= 65 { medicaidSteps.append(Step("medicaid.step.seniorNotEstimated", .none, person: person.ref)) }
            }
            if person.chip { chipSteps.append(Step("chip.step.eligible", .percent(person.limit ?? 0), person: person.ref)) }
        }
        let medicaidPeople = health.people.filter { $0.medicaid != nil }.map(\.ref)
        let chipPeople = health.people.filter(\.chip).map(\.ref)
        let seniorNotEstimated = health.people.contains { $0.medicaid == nil && $0.age >= 65 }
        results.append(BenefitResult(program: .medicaid,
                                     eligibility: !medicaidPeople.isEmpty ? .likely : (seniorNotEstimated ? .notEstimated : .unlikely),
                                     people: medicaidPeople, steps: medicaidSteps, notes: ["note.medicaid.assumptions"]))
        if !h.children.isEmpty {
            results.append(BenefitResult(program: .chip, eligibility: chipPeople.isEmpty ? .unlikely : .likely,
                                         people: chipPeople, steps: chipSteps, notes: ["note.chip.assumptions"]))
        }

        let bhpPeople = health.people.filter(\.basicHealthProgram).map(\.ref)
        let bhpStates = (try? parameters.on("\(periods.medicaidYear)-01-01").strings("gov.hhs.basic_health_program.eligibility.active_states")) ?? []
        if bhpStates.contains(h.state.rawValue) {
            let steps = [Step("health.step.income", .money(health.magi))] + health.people.filter(\.basicHealthProgram).map {
                Step("bhp.step.eligible", .percent($0.limit ?? 0), person: $0.ref)
            }
            results.append(BenefitResult(program: .basicHealthProgram, eligibility: bhpPeople.isEmpty ? .unlikely : .likely,
                                         people: bhpPeople, steps: steps, notes: ["note.bhp.assumptions"]))
        }
        // Marketplace premium tax credit (coverage year; Medicaid/CHIP judged for that year).
        let acaP = try parameters.on("\(periods.acaYear)-01-01")
        let passThrough = snap.monthly > 0 ? try SNAPRules.subjectToWorkRules(h, try parameters.on(periods.snapMonth)) : []
        let acaHealth = try MedicaidRules.compute(h, year: acaP, snapPassThrough: passThrough)
        // Warn about the Medicaid work requirement that starts in the coverage year.
        let losesNextYear = acaHealth.people.filter { $0.workRule && medicaidPeople.contains($0.ref) }
        if !losesNextYear.isEmpty, let i = results.firstIndex(where: { $0.program == .medicaid }) {
            for person in losesNextYear { results[i].steps.append(Step("medicaid.step.workRuleNextYear", .none, person: person.ref)) }
            results[i].notes.insert("note.medicaid.workRule", at: 0)
        }
        let aca = try ACARules.compute(h, year: acaP, priorYear: try parameters.on("\(periods.acaYear - 1)-01-01"),
                                       coverage: acaHealth, geography: geography)
        let acaEligibility: Eligibility = aca.status == .notModeled ? .notEstimated : (aca.annualCredit > 0 ? .likely : .unlikely)
        results.append(BenefitResult(program: .acaPTC, eligibility: acaEligibility, annualValue: aca.annualCredit,
                                     people: aca.enrollees, steps: aca.steps, notes: ["note.aca.assumptions"]))

        // Tax credits (tax year).
        let tax = try TaxCreditRules.compute(h, year: try parameters.on("\(periods.taxYear)-01-01"))
        results.append(BenefitResult(program: .eitc, eligibility: tax.eitc > 0 ? .likely : .unlikely,
                                     annualValue: tax.eitc, steps: tax.eitcSteps, notes: ["note.tax.assumptions"]))
        if !h.children.isEmpty {
            results.append(BenefitResult(program: .ctc, eligibility: tax.ctcValue > 0 ? .likely : .unlikely,
                                         annualValue: tax.ctcValue, steps: tax.ctcSteps, notes: ["note.tax.assumptions"]))
        }
        if h.monthlyChildCare > 0 && !h.children.isEmpty {
            results.append(BenefitResult(program: .cdcc, eligibility: tax.cdcc > 0 ? .likely : .unlikely,
                                         annualValue: tax.cdcc, steps: tax.cdccSteps, notes: ["note.tax.assumptions"]))
        }
        return BenefitsReport(engine: info, periods: periods, results: results)
    }
}
