// Benefits Finder — the household the questionnaire describes.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

import Foundation

/// The states the prototype offers. The rules engine reads parameters for every state, but only these have been
/// checked against PolicyEngine for made-up households (see Tests/BenefitsKitTests and REPORT.md).
public enum SupportedState: String, CaseIterable, Codable, Sendable, Identifiable {
    case CA, FL, IL, NY, PA, TX
    public var id: String { rawValue }
    public var name: String {
        switch self {
        case .CA: return "California"
        case .FL: return "Florida"
        case .IL: return "Illinois"
        case .NY: return "New York"
        case .PA: return "Pennsylvania"
        case .TX: return "Texas"
        }
    }
}

public struct Adult: Codable, Equatable, Sendable, Identifiable {
    public var id = UUID()
    public var age: Int
    /// Wages and salary before tax, per year.
    public var annualEarnings: Double
    public var isPregnant: Bool
    /// Hours worked in a usual week (SNAP's work rules for adults without young children).
    public var weeklyHours: Double

    enum CodingKeys: String, CodingKey { case age, annualEarnings, isPregnant, weeklyHours }

    public init(age: Int, annualEarnings: Double = 0, isPregnant: Bool = false, weeklyHours: Double = 0) {
        self.age = age
        self.annualEarnings = annualEarnings
        self.isPregnant = isPregnant
        self.weeklyHours = weeklyHours
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        age = try c.decode(Int.self, forKey: .age)
        annualEarnings = try c.decodeIfPresent(Double.self, forKey: .annualEarnings) ?? 0
        isPregnant = try c.decodeIfPresent(Bool.self, forKey: .isPregnant) ?? false
        weeklyHours = try c.decodeIfPresent(Double.self, forKey: .weeklyHours) ?? 0
    }
}

public struct Child: Codable, Equatable, Sendable, Identifiable {
    public var id = UUID()
    public var age: Int
    enum CodingKeys: String, CodingKey { case age }
    public init(age: Int) { self.age = age }
}

/// One household that is also one tax return and one SNAP household: one adult, or a married couple filing
/// jointly, and the children they claim. (Other living arrangements are not modeled yet; see DECISIONS.md.)
public struct Household: Codable, Equatable, Sendable {
    public var state: SupportedState
    /// PolicyEngine's county code, such as "HARRIS_COUNTY_TX". Used for the Marketplace benchmark premium and
    /// New York's SNAP utility allowance.
    public var county: String?
    public var adults: [Adult]
    public var children: [Child]
    /// Unemployment benefits per year (counted as income by every program here).
    public var annualUnemployment: Double
    public var monthlyRent: Double
    /// Pays for heating or cooling separately from rent (this sets SNAP's standard utility allowance).
    public var paysHeatingOrCooling: Bool
    public var monthlyChildCare: Double
    /// Cash in bank accounts.
    public var savings: Double
    /// Someone can get health insurance through a job that the law counts as affordable.
    public var offeredAffordableJobInsurance: Bool
    /// Out-of-pocket medical costs per month for household members 60 or older (premiums, including Medicare,
    /// prescriptions, doctor bills). SNAP deducts part of them.
    public var monthlyMedicalCostsOlder: Double

    public init(state: SupportedState, county: String? = nil, adults: [Adult], children: [Child] = [],
                annualUnemployment: Double = 0, monthlyRent: Double = 0, paysHeatingOrCooling: Bool = false,
                monthlyChildCare: Double = 0, savings: Double = 0, offeredAffordableJobInsurance: Bool = false,
                monthlyMedicalCostsOlder: Double = 0) {
        self.state = state
        self.county = county
        self.adults = adults
        self.children = children
        self.annualUnemployment = annualUnemployment
        self.monthlyRent = monthlyRent
        self.paysHeatingOrCooling = paysHeatingOrCooling
        self.monthlyChildCare = monthlyChildCare
        self.savings = savings
        self.offeredAffordableJobInsurance = offeredAffordableJobInsurance
        self.monthlyMedicalCostsOlder = monthlyMedicalCostsOlder
    }

    enum CodingKeys: String, CodingKey {
        case state, county, adults, children, annualUnemployment, monthlyRent, paysHeatingOrCooling, monthlyChildCare
        case savings, offeredAffordableJobInsurance, monthlyMedicalCostsOlder
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        state = try c.decode(SupportedState.self, forKey: .state)
        county = try c.decodeIfPresent(String.self, forKey: .county)
        adults = try c.decode([Adult].self, forKey: .adults)
        children = try c.decodeIfPresent([Child].self, forKey: .children) ?? []
        annualUnemployment = try c.decodeIfPresent(Double.self, forKey: .annualUnemployment) ?? 0
        monthlyRent = try c.decodeIfPresent(Double.self, forKey: .monthlyRent) ?? 0
        paysHeatingOrCooling = try c.decodeIfPresent(Bool.self, forKey: .paysHeatingOrCooling) ?? false
        monthlyChildCare = try c.decodeIfPresent(Double.self, forKey: .monthlyChildCare) ?? 0
        savings = try c.decodeIfPresent(Double.self, forKey: .savings) ?? 0
        offeredAffordableJobInsurance = try c.decodeIfPresent(Bool.self, forKey: .offeredAffordableJobInsurance) ?? false
        monthlyMedicalCostsOlder = try c.decodeIfPresent(Double.self, forKey: .monthlyMedicalCostsOlder) ?? 0
    }

    public var size: Int { adults.count + children.count }
    public var annualEarnings: Double { adults.reduce(0) { $0 + $1.annualEarnings } }
    public var isMarriedCouple: Bool { adults.count == 2 }
}
