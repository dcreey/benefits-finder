// Benefits Finder — a comparison engine that asks a PolicyEngine household API server.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
//
// THIS SENDS THE HOUSEHOLD'S ANSWERS OFF THE PHONE. The app uses it only when someone turns on the comparison
// in Settings, and labels its results. It exists to check the on-device port, not to be the default.
//
// PolicyEngine's hosted API (https://household.api.policyengine.org) needs OAuth credentials that PolicyEngine
// issues and that its terms say must be kept confidential, so they can't ship inside an app. This engine is
// meant for a self-hosted copy of the open-source API (Docker image ghcr.io/policyengine/policyengine-household-api,
// no authentication by default), or for a developer's own credentials typed in at run time and never saved.

import Foundation

public struct PolicyEngineAPIEngine: BenefitsEngine {
    public var baseURL: URL
    public var bearerToken: String?
    public var periods: EstimatePeriods
    var session: URLSession

    public init(baseURL: URL, bearerToken: String? = nil, periods: EstimatePeriods, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.bearerToken = bearerToken
        self.periods = periods
        self.session = session
    }

    public var info: EngineInfo {
        EngineInfo(id: "policyengine-api", nameKey: "engine.api.name", sendsDataOffDevice: true,
                   rulesVersion: "PolicyEngine API at \(baseURL.host ?? baseURL.absoluteString)")
    }

    public enum APIError: Error, Equatable { case http(Int), badResponse }

    /// The request body: PolicyEngine's household JSON, with null for each value to calculate.
    public func requestBody(_ h: Household) throws -> Data {
        let years = Array(Set([periods.medicaidYear, periods.acaYear, periods.taxYear])).sorted().map(String.init)
        func perYear(_ v: Any) -> [String: Any] { Dictionary(uniqueKeysWithValues: years.map { ($0, v) }) }
        let month = String(periods.snapMonth.prefix(7))
        var people: [String: Any] = [:]
        var adults: [String] = []
        var kids: [String] = []
        for (i, a) in h.adults.enumerated() {
            var p: [String: Any] = ["age": perYear(a.age), "employment_income": perYear(a.annualEarnings),
                                    "is_pregnant": perYear(a.isPregnant),
                                    "is_medicaid_eligible": [String(periods.medicaidYear): NSNull(), String(periods.acaYear): NSNull()],
                                    "is_chip_eligible": [String(periods.medicaidYear): NSNull()]]
            if h.offeredAffordableJobInsurance { p["offered_aca_disqualifying_esi"] = perYear(true) }
            if i == 0 {
                p["unemployment_compensation"] = perYear(h.annualUnemployment)
                p["rent"] = perYear(h.monthlyRent * 12)
                p["bank_account_assets"] = perYear(h.savings)
            }
            people["adult\(i + 1)"] = p
            adults.append("adult\(i + 1)")
        }
        for (i, c) in h.children.enumerated() {
            var p: [String: Any] = ["age": perYear(c.age),
                                    "is_medicaid_eligible": [String(periods.medicaidYear): NSNull(), String(periods.acaYear): NSNull()],
                                    "is_chip_eligible": [String(periods.medicaidYear): NSNull()]]
            if h.offeredAffordableJobInsurance { p["offered_aca_disqualifying_esi"] = perYear(true) }
            people["child\(i + 1)"] = p
            kids.append("child\(i + 1)")
        }
        let members = adults + kids
        var marital: [String: Any] = adults.count == 2 ? ["couple": ["members": adults]] : ["m_adult1": ["members": ["adult1"]]]
        for k in kids { marital["m_\(k)"] = ["members": [k]] }
        var household: [String: Any] = ["members": members, "state_code": perYear(h.state.rawValue)]
        if let county = h.county { household["county_str"] = perYear(county) }
        let tax = String(periods.taxYear)
        let body: [String: Any] = ["household": [
            "people": people,
            "tax_units": ["tax_unit": ["members": members, "eitc": [tax: NSNull()], "ctc_value": [tax: NSNull()],
                                       "aca_ptc": [String(periods.acaYear): NSNull()]]],
            "families": ["family": ["members": members]],
            "spm_units": ["spm_unit": ["members": members, "childcare_expenses": perYear(h.monthlyChildCare * 12),
                                       "has_heating_cooling_expense": perYear(h.paysHeatingOrCooling),
                                       "snap": [month: NSNull()]]],
            "marital_units": marital,
            "households": ["household": household],
        ]]
        return try JSONSerialization.data(withJSONObject: body, options: [.sortedKeys])
    }

    public func estimate(_ household: Household) async throws -> BenefitsReport {
        var request = URLRequest(url: baseURL.appendingPathComponent("us/calculate"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = bearerToken, !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = try requestBody(household)
        request.timeoutInterval = 60
        let (data, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) { throw APIError.http(http.statusCode) }
        return try parse(data, household: household)
    }

    public func parse(_ data: Data, household h: Household) throws -> BenefitsReport {
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw APIError.badResponse }
        let root = (json["result"] as? [String: Any]) ?? json
        func value(_ path: [String]) -> Any? {
            var node: Any? = root
            for key in path { node = (node as? [String: Any])?[key] }
            return node
        }
        func number(_ path: [String]) -> Double { (value(path) as? NSNumber)?.doubleValue ?? 0 }
        func flag(_ path: [String]) -> Bool { (value(path) as? NSNumber)?.boolValue ?? false }
        let month = String(periods.snapMonth.prefix(7))
        let names = h.adults.indices.map { ("adult\($0 + 1)", PersonRef.adult($0)) } + h.children.indices.map { ("child\($0 + 1)", PersonRef.child($0)) }
        let medicaid = names.filter { flag(["people", $0.0, "is_medicaid_eligible", String(periods.medicaidYear)]) }.map(\.1)
        let chip = names.filter { flag(["people", $0.0, "is_chip_eligible", String(periods.medicaidYear)]) }.map(\.1)
        let snap = number(["spm_units", "spm_unit", "snap", month])
        let aca = number(["tax_units", "tax_unit", "aca_ptc", String(periods.acaYear)])
        let eitc = number(["tax_units", "tax_unit", "eitc", String(periods.taxYear)])
        let ctc = number(["tax_units", "tax_unit", "ctc_value", String(periods.taxYear)])
        var results = [
            BenefitResult(program: .snap, eligibility: snap > 0 ? .likely : .unlikely, annualValue: snap * 12, showMonthly: true),
            BenefitResult(program: .medicaid, eligibility: medicaid.isEmpty ? .unlikely : .likely, people: medicaid),
        ]
        if !h.children.isEmpty { results.append(BenefitResult(program: .chip, eligibility: chip.isEmpty ? .unlikely : .likely, people: chip)) }
        results.append(BenefitResult(program: .acaPTC, eligibility: aca > 0 ? .likely : .unlikely, annualValue: aca))
        results.append(BenefitResult(program: .eitc, eligibility: eitc > 0 ? .likely : .unlikely, annualValue: eitc))
        if !h.children.isEmpty { results.append(BenefitResult(program: .ctc, eligibility: ctc > 0 ? .likely : .unlikely, annualValue: ctc)) }
        return BenefitsReport(engine: info, periods: periods, results: results)
    }
}
