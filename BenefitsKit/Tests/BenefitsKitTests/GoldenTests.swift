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

    static func load() throws -> GoldenFile {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "golden", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(GoldenFile.self, from: Data(contentsOf: url))
    }
}

/// Known, documented differences: cases the simplified port is not expected to match (see REPORT.md).
/// Key: case name; value: the fields allowed to differ.
let knownDifferences: [String: Set<String>] = [:]

final class GoldenTests: XCTestCase {
    func testMatchesPolicyEngine() throws {
        let golden = try GoldenFile.load()
        let engine = try OnDeviceEngine()
        var failures: [String] = []
        var checked = 0
        for c in golden.cases {
            let report = try engine.estimateSync(c.household)
            let allowed = knownDifferences[c.name] ?? []
            func check(_ field: String, _ got: Double, _ want: Double, tolerance: Double = 1) {
                checked += 1
                if abs(got - want) > tolerance && !allowed.contains(field) {
                    failures.append("\(c.name): \(field) got \(String(format: "%.2f", got)) want \(String(format: "%.2f", want))")
                }
            }
            func checkPeople(_ field: String, _ got: [Bool], _ want: [Bool]) {
                checked += 1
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
            let nextYear = try MedicaidRules.compute(c.household, year: try engine.parameters.on("\(engine.parameters.periods.acaYear)-01-01"))
            checkPeople("acaYearMedicaid", nextYear.people.map { $0.medicaid != nil }, c.expected.acaMedicaid)
        }
        print("Golden: \(golden.cases.count) households, \(checked) checks, \(failures.count) differences")
        for f in failures { print("  " + f) }
        XCTAssertTrue(failures.isEmpty, "\(failures.count) differences from PolicyEngine:\n" + failures.joined(separator: "\n"))
    }
}
