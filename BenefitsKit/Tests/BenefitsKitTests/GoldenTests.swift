// Benefits Finder — checks the on-device port against PolicyEngine's own results.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
//
// Fixtures/golden.json is written by tools/policyengine-reference/make_golden.py, which runs the pinned
// policyengine-us on made-up households.

import XCTest
@testable import BenefitsKit

struct GoldenFile: Decodable {
    struct Expected: Decodable {
        let snapMonthly: Double
        let medicaid: [Bool]
        let chip: [Bool]
        let medicaidCategory: [String]
        let acaMedicaid: [Bool]
        let acaPTC: Double
        let eitc: Double
        let ctcValue: Double
        let refundableCTC: Double
        let incomeTaxBeforeCredits: Double
        let cdcc: Double
    }
    struct Case: Decodable {
        let name: String
        let household: Household
        let expected: Expected
    }
    let cases: [Case]

    static func load(_ name: String) throws -> GoldenFile {
        let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(GoldenFile.self, from: Data(contentsOf: url))
    }
}

/// Known, documented differences: cases the simplified port is not expected to match (see REPORT.md).
/// Key: case name; value: the fields allowed to differ.
let knownDifferences: [String: Set<String>] = [
    // A 20-year-old head of household in New York: policyengine-us prices the Marketplace plan with the
    // child-only family tier (the enrollee is at or under the child age of 20), the port with the one-adult tier.
    // Reported in REPORT.md as a question for PolicyEngine.
    "random 2026-218 NY": ["aca"],
]

/// Medicaid pathways the port leaves out on purpose: people 65+ or with disabilities (non-MAGI groups) and the
/// medically needy. A Medicaid difference is allowed only for a person PolicyEngine puts in one of these.
let unportedMedicaidCategories: Set<String> = ["SENIOR_OR_DISABLED", "MEDICALLY_NEEDY", "SSI_RECIPIENT"]

final class GoldenTests: XCTestCase {
    /// Hand-picked households around the cutoffs, in every supported state.
    func testMatchesPolicyEngine() throws { try compare("golden") }

    /// Households drawn at random (make_golden.py --random 240 2026).
    func testMatchesPolicyEngineOnRandomHouseholds() throws { try compare("golden-random") }

    func compare(_ file: String) throws {
        let golden = try GoldenFile.load(file)
        let engine = try OnDeviceEngine()
        var failures: [String] = []
        var checked = 0
        var allowedDifferences = 0
        for c in golden.cases {
            let report = try engine.estimateSync(c.household)
            let allowed = knownDifferences[c.name] ?? []
            func check(_ field: String, _ got: Double, _ want: Double, tolerance: Double = 1) {
                checked += 1
                if abs(got - want) > tolerance && allowed.contains(field) { allowedDifferences += 1 }
                if abs(got - want) > tolerance && !allowed.contains(field) {
                    failures.append("\(c.name): \(field) got \(String(format: "%.2f", got)) want \(String(format: "%.2f", want))")
                }
            }
            func checkPeople(_ field: String, _ got: [Bool], _ want: [Bool]) {
                checked += 1
                let explained = got.indices.allSatisfy { i in
                    got[i] == want[i] || (field != "chip" && unportedMedicaidCategories.contains(c.expected.medicaidCategory[i]))
                }
                if got != want && explained { allowedDifferences += 1; return }
                if got != want && !allowed.contains(field) {
                    failures.append("\(c.name): \(field) got \(got) want \(want) (PolicyEngine categories \(c.expected.medicaidCategory))")
                }
            }
            check("snap", report.result(.snap)?.annualValue.map { $0 / 12 } ?? 0, c.expected.snapMonthly)
            let refs = c.household.adults.indices.map { PersonRef.adult($0) } + c.household.children.indices.map { PersonRef.child($0) }
            let medicaid = report.result(.medicaid)?.people ?? []
            let chip = report.result(.chip)?.people ?? []
            checkPeople("medicaid", refs.map { medicaid.contains($0) }, c.expected.medicaid)
            checkPeople("chip", refs.map { chip.contains($0) }, c.expected.chip)
            let aca = report.result(.acaPTC)?.annualValue ?? 0
            check("aca", aca, c.expected.acaPTC, tolerance: max(5, c.expected.acaPTC * 0.005))
            check("eitc", report.result(.eitc)?.annualValue ?? 0, c.expected.eitc)
            check("ctc", report.result(.ctc)?.annualValue ?? 0, c.expected.ctcValue)
            let tax = try TaxCreditRules.compute(c.household, year: try engine.parameters.on("\(engine.parameters.periods.taxYear)-01-01"))
            check("incomeTax", tax.incomeTaxBeforeCredits, c.expected.incomeTaxBeforeCredits)
            check("refundableCTC", tax.refundableCTC, c.expected.refundableCTC)
            check("cdcc", tax.cdcc, c.expected.cdcc)
            let snapMonth = try engine.parameters.on(engine.parameters.periods.snapMonth)
            let passThrough = (report.result(.snap)?.annualValue ?? 0) > 0 ? try SNAPRules.subjectToWorkRules(c.household, snapMonth) : []
            let nextYear = try MedicaidRules.compute(c.household, year: try engine.parameters.on("\(engine.parameters.periods.acaYear)-01-01"),
                                                     snapPassThrough: passThrough)
            checkPeople("acaYearMedicaid", nextYear.people.map { $0.medicaid != nil }, c.expected.acaMedicaid)
        }
        print("Golden \(file): \(golden.cases.count) households, \(checked) checks, \(failures.count) differences, \(allowedDifferences) documented differences")
        for f in failures { print("  " + f) }
        XCTAssertTrue(failures.isEmpty, "\(failures.count) differences from PolicyEngine:\n" + failures.joined(separator: "\n"))
    }
}
