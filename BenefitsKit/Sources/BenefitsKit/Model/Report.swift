// Benefits Finder — what a rules engine returns.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

import Foundation

public enum Program: String, CaseIterable, Codable, Sendable, Identifiable {
    case snap, medicaid, chip, basicHealthProgram, acaPTC, eitc, ctc, cdcc
    public var id: String { rawValue }
    /// Localization key for the program's name (see Resources/*.lproj/Localizable.strings).
    public var nameKey: String { "program.\(rawValue).name" }
    public var summaryKey: String { "program.\(rawValue).summary" }
}

public enum Eligibility: String, Codable, Sendable {
    case likely, unlikely, notEstimated
}

/// One line of "how it was worked out". `key` is a localization key; the value is formatted by the app.
public struct Step: Codable, Sendable, Equatable {
    public enum Value: Codable, Sendable, Equatable {
        case money(Double), percent(Double), count(Int), yes(Bool), text(String), none
    }
    public var key: String
    public var value: Value
    /// The person the line is about, for person-by-person programs.
    public var person: PersonRef?
    public init(_ key: String, _ value: Value = .none, person: PersonRef? = nil) {
        self.key = key
        self.value = value
        self.person = person
    }
}

public enum PersonRef: Codable, Sendable, Equatable, Hashable {
    case adult(Int), child(Int)
}

public struct BenefitResult: Codable, Sendable, Equatable, Identifiable {
    public var id: Program { program }
    public var program: Program
    public var eligibility: Eligibility
    /// Estimated value per year in dollars, if the program pays a dollar amount (Medicaid and CHIP don't).
    public var annualValue: Double?
    /// Show the value per month (SNAP) rather than per year.
    public var showMonthly: Bool
    /// Who the result applies to, for programs decided person by person.
    public var people: [PersonRef]
    public var steps: [Step]
    /// Localization keys for caveats specific to this result.
    public var notes: [String]

    public init(program: Program, eligibility: Eligibility, annualValue: Double? = nil, showMonthly: Bool = false,
                people: [PersonRef] = [], steps: [Step] = [], notes: [String] = []) {
        self.program = program
        self.eligibility = eligibility
        self.annualValue = annualValue
        self.showMonthly = showMonthly
        self.people = people
        self.steps = steps
        self.notes = notes
    }
}

public struct EngineInfo: Codable, Sendable, Equatable {
    public var id: String
    public var nameKey: String
    /// True when the household's answers are sent to another computer to be worked out.
    public var sendsDataOffDevice: Bool
    /// The PolicyEngine version and commit the rules come from.
    public var rulesVersion: String
}

public struct BenefitsReport: Codable, Sendable, Equatable {
    public var engine: EngineInfo
    public var periods: EstimatePeriods
    public var results: [BenefitResult]

    public func result(_ program: Program) -> BenefitResult? { results.first { $0.program == program } }

    /// Total estimated cash-like value per year of the benefits the household likely qualifies for.
    public var totalAnnualValue: Double {
        results.filter { $0.eligibility == .likely }.compactMap(\.annualValue).reduce(0, +)
    }
}

extension EstimatePeriods: Encodable {
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(snapMonth, forKey: .snapMonth)
        try c.encode(snapFpgDate, forKey: .snapFpgDate)
        try c.encode(medicaidYear, forKey: .medicaidYear)
        try c.encode(acaYear, forKey: .acaYear)
        try c.encode(taxYear, forKey: .taxYear)
    }
}

/// A rules engine: anything that turns a household into benefit estimates. The app talks only to this protocol,
/// so the on-device port and the PolicyEngine API (or a future clean-room engine) can be swapped.
public protocol BenefitsEngine: Sendable {
    var info: EngineInfo { get }
    func estimate(_ household: Household) async throws -> BenefitsReport
}
