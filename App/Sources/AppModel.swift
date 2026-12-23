// Benefits Finder — app state.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

import BenefitsKit
import Foundation
import SwiftUI

/// The two languages the app speaks. It follows the phone's language at first and can be switched in the app.
enum AppLanguage: String, CaseIterable, Identifiable {
    case en, es
    var id: String { rawValue }
    var name: String { self == .en ? "English" : "Español" }
    var locale: Locale { Locale(identifier: self == .en ? "en_US" : "es_US") }

    static var system: AppLanguage {
        Locale.preferredLanguages.first?.hasPrefix("es") == true ? .es : .en
    }
}

/// The answers being edited. Money is kept as whole dollars.
struct Answers: Equatable {
    var state: SupportedState = .CA
    var county: String?
    var adult1Age = 30
    var hasPartner = false
    var adult2Age = 30
    var childAges: [Int] = []
    var adult1Earnings = 0
    var adult2Earnings = 0
    var adult1Hours = 0
    var adult2Hours = 0
    var adult1Pregnant = false
    var adult2Pregnant = false
    var unemployment = 0
    var rent = 0
    var paysHeating = false
    var childCare = 0
    var medical = 0
    var savings = 0
    var jobInsurance = false

    var household: Household {
        var adults = [Adult(age: adult1Age, annualEarnings: Double(adult1Earnings), isPregnant: adult1Pregnant,
                            weeklyHours: Double(adult1Hours))]
        if hasPartner {
            adults.append(Adult(age: adult2Age, annualEarnings: Double(adult2Earnings), isPregnant: adult2Pregnant,
                                weeklyHours: Double(adult2Hours)))
        }
        return Household(state: state, county: county, adults: adults, children: childAges.map { Child(age: $0) },
                         annualUnemployment: Double(unemployment), monthlyRent: Double(rent), paysHeatingOrCooling: paysHeating,
                         monthlyChildCare: childAges.isEmpty ? 0 : Double(childCare), savings: Double(savings),
                         offeredAffordableJobInsurance: jobInsurance,
                         monthlyMedicalCostsOlder: hasOlderAdult ? Double(medical) : 0)
    }

    var hasOlderAdult: Bool { adult1Age >= 60 || (hasPartner && adult2Age >= 60) }

    /// A made-up example household, for trying the app.
    static let example = Answers(state: .TX, county: "HARRIS_COUNTY_TX", adult1Age: 29, childAges: [3, 8],
                                 adult1Earnings: 26_000, adult1Hours: 32, rent: 1_150, paysHeating: true, childCare: 250)
}

@MainActor
final class AppModel: ObservableObject {
    @Published var language: AppLanguage = .system
    @Published var answers = Answers()
    @Published var report: BenefitsReport?
    @Published var comparison: BenefitsReport?
    @Published var errorMessage: String?
    @Published var isWorking = false

    // Comparison with a PolicyEngine API server: off unless turned on, never saved.
    @Published var compareWithAPI = false
    @Published var apiAddress = "http://localhost:8080"
    @Published var apiToken = ""

    let engine: OnDeviceEngine?

    init() {
        engine = try? OnDeviceEngine()
        if ProcessInfo.processInfo.arguments.contains("-example") { answers = .example }
        if let lang = ProcessInfo.processInfo.arguments.firstIndex(of: "-language").flatMap({ i -> AppLanguage? in
            let args = ProcessInfo.processInfo.arguments
            return i + 1 < args.count ? AppLanguage(rawValue: args[i + 1]) : nil
        }) { language = lang }
    }

    func t(_ key: String) -> String { L10n.string(key, language) }

    func calculate() async {
        guard let engine else { errorMessage = t("error.rules"); return }
        isWorking = true
        defer { isWorking = false }
        do {
            report = try engine.estimateSync(answers.household)
            comparison = nil
            if compareWithAPI, let url = URL(string: apiAddress) {
                let api = PolicyEngineAPIEngine(baseURL: url, bearerToken: apiToken.isEmpty ? nil : apiToken,
                                                periods: engine.parameters.periods)
                do { comparison = try await api.estimate(answers.household) } catch { errorMessage = t("error.api") + " \(error)" }
            }
        } catch {
            errorMessage = t("error.rules") + " \(error)"
        }
    }
}

/// App text: the app's own strings first, then the rules engine's.
enum L10n {
    static func string(_ key: String, _ language: AppLanguage) -> String {
        if let path = Bundle.main.path(forResource: language.rawValue, ofType: "lproj"), let bundle = Bundle(path: path) {
            let s = bundle.localizedString(forKey: key, value: "\u{0}", table: nil)
            if s != "\u{0}" { return s }
        }
        return Localization.string(key, language: language.rawValue)
    }
}

enum Format {
    static func money(_ x: Double, _ language: AppLanguage) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "USD"
        f.locale = language.locale
        f.maximumFractionDigits = 0
        return f.string(from: NSNumber(value: x.rounded())) ?? "$\(Int(x.rounded()))"
    }

    static func percent(_ x: Double, _ language: AppLanguage) -> String {
        let f = NumberFormatter()
        f.numberStyle = .percent
        f.locale = language.locale
        f.maximumFractionDigits = x * 100 == (x * 100).rounded() ? 0 : 2
        return f.string(from: NSNumber(value: x)) ?? "\(x * 100)%"
    }

    /// "Harris County" from PolicyEngine's "HARRIS_COUNTY_TX".
    static func county(_ id: String) -> String {
        var parts = id.split(separator: "_").map(String.init)
        if parts.count > 1 { parts.removeLast() }
        return parts.map { $0.prefix(1) + $0.dropFirst().lowercased() }.joined(separator: " ")
    }
}
