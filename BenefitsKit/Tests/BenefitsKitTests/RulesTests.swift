// Unit tests: cases taken from policyengine-us's own test YAML (cited by file), plus checks on the engine's
// promises (privacy, every program has text in both languages and an official link).
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

@testable import BenefitsKit
import Foundation
import XCTest

final class RulesTests: XCTestCase {
    let bundle = try! ParameterBundle.bundled()

    // policyengine_us/tests/policy/baseline/gov/usda/snap/snap_max_allotment.yaml
    func testSNAPMaximumAllotments() throws {
        let jan26 = try bundle.on("2026-01-01")
        XCTAssertEqual(try jan26.number("gov.usda.snap.max_allotment.main.CONTIGUOUS_US.4"), 994)
        let jan27 = try bundle.on("2027-01-01")
        XCTAssertEqual(try jan27.number("gov.usda.snap.max_allotment.main.CONTIGUOUS_US.4"), 1023)
        XCTAssertEqual(try jan27.number("gov.usda.snap.max_allotment.main.CONTIGUOUS_US.1"), 306)
    }

    // policyengine_us/tests/policy/baseline/gov/usda/snap/snap_expected_contribution.yaml:
    // net income rounds half up to whole dollars, then 30% of it rounds up.
    func testSNAPExpectedContributionRounding() {
        XCTAssertEqual(Rules.ceilCents(0.3 * Rules.roundHalfUp(833)), 250)
        XCTAssertEqual(Rules.roundHalfUp(428.5), 429)
        XCTAssertEqual(Rules.ceilCents(0.3 * Rules.roundHalfUp(428.5)), 129)
    }

    // The app's made-up example household, checked against a run of policyengine-us at the pinned commit
    // (tools/policyengine-reference): SNAP 658/month, EITC 6,871.63, CTC 3,400, CDCC 185, children on Medicaid.
    func testExampleHouseholdMatchesPolicyEngine() throws {
        let h = Household(state: .TX, county: "HARRIS_COUNTY_TX", adults: [Adult(age: 29, annualEarnings: 26_000, weeklyHours: 32)],
                          children: [Child(age: 3), Child(age: 8)], monthlyRent: 1_150, paysHeatingOrCooling: true,
                          monthlyChildCare: 250)
        let report = try OnDeviceEngine().estimateSync(h)
        XCTAssertEqual(report.result(.snap)?.annualValue ?? 0, 658 * 12, accuracy: 1)
        XCTAssertEqual(report.result(.eitc)?.annualValue ?? 0, 6_871.63, accuracy: 1)
        XCTAssertEqual(report.result(.ctc)?.annualValue ?? 0, 3_400, accuracy: 1)
        XCTAssertEqual(report.result(.cdcc)?.annualValue ?? 0, 185, accuracy: 1)
        XCTAssertEqual(report.result(.medicaid)?.people, [.child(0), .child(1)])
        XCTAssertEqual(report.result(.acaPTC)?.eligibility, .unlikely) // Texas coverage gap: under 100% of the poverty line.
    }

    func testOnDeviceEngineKeepsDataOnDevice() throws {
        let engine = try OnDeviceEngine()
        XCTAssertFalse(engine.info.sendsDataOffDevice)
        XCTAssertTrue(engine.info.rulesVersion.contains(bundle.meta.version))
    }

    func testAPIRequestCarriesNoIdentifiers() throws {
        let h = Household(state: .NY, adults: [Adult(age: 40, annualEarnings: 30_000)], children: [Child(age: 5)])
        let api = PolicyEngineAPIEngine(baseURL: URL(string: "http://localhost:8080")!, periods: bundle.periods)
        XCTAssertTrue(api.info.sendsDataOffDevice)
        let body = String(decoding: try api.requestBody(h), as: UTF8.self)
        XCTAssertFalse(body.contains(h.adults[0].id.uuidString))
        XCTAssertTrue(body.contains("\"snap\""))
    }

    func testEveryProgramHasTextAndAnOfficialLink() {
        for program in Program.allCases {
            for lang in ["en", "es"] {
                XCTAssertNotEqual(Localization.string(program.nameKey, language: lang), program.nameKey, "\(lang) \(program)")
                XCTAssertNotEqual(Localization.string(program.summaryKey, language: lang), program.summaryKey, "\(lang) \(program)")
            }
            for state in SupportedState.allCases {
                let url = ApplyLinks.link(for: program, in: state).url
                XCTAssertEqual(url.scheme, "https")
            }
        }
    }

    /// Every step and note the engine produces for the golden households has English and Spanish text.
    func testEveryStepHasTextInBothLanguages() throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "golden", withExtension: "json", subdirectory: "Fixtures"))
        struct File: Decodable { struct Case: Decodable { let household: Household }; let cases: [Case] }
        let engine = try OnDeviceEngine()
        var keys = Set<String>()
        for c in try JSONDecoder().decode(File.self, from: Data(contentsOf: url)).cases {
            for r in try engine.estimateSync(c.household).results {
                keys.formUnion(r.steps.map(\.key))
                keys.formUnion(r.notes)
            }
        }
        for key in keys {
            for lang in ["en", "es"] { XCTAssertNotEqual(Localization.string(key, language: lang), key, "\(lang): \(key)") }
        }
    }

    func testEveryStateHasCounties() {
        for state in SupportedState.allCases { XCTAssertFalse(OnDeviceEngine.counties(in: state).isEmpty, state.rawValue) }
    }
}
