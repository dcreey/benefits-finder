// Benefits Finder — where to apply for each benefit (official government sites only).
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).
//
// Checked in December 2026. A human must re-check these before release (see REPORT.md).

import Foundation

public struct ApplyLink: Sendable, Equatable {
    /// Name of the site, shown on the button (not translated: it is the site's own name).
    public let site: String
    public let url: URL
}

public enum ApplyLinks {
    public static func link(for program: Program, in state: SupportedState) -> ApplyLink {
        switch program {
        case .snap, .medicaid, .chip:
            return stateBenefitsPortal(program, state)
        case .basicHealthProgram:
            return ApplyLink(site: "NY State of Health", url: URL(string: "https://nystateofhealth.ny.gov/")!)
        case .acaPTC:
            return marketplace(state)
        case .eitc:
            return ApplyLink(site: "IRS.gov", url: URL(string: "https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit-eitc")!)
        case .ctc:
            return ApplyLink(site: "IRS.gov", url: URL(string: "https://www.irs.gov/credits-deductions/individuals/child-tax-credit-and-credit-for-other-dependents")!)
        case .cdcc:
            return ApplyLink(site: "IRS.gov", url: URL(string: "https://www.irs.gov/credits-deductions/individuals/child-and-dependent-care-credit-information")!)
        }
    }

    /// Free tax filing help: IRS Free File and free tax help (VITA).
    public static let freeFiling = ApplyLink(site: "IRS Free File", url: URL(string: "https://www.irs.gov/e-file-do-your-taxes-for-free")!)
    public static let freeTaxHelp = ApplyLink(site: "IRS VITA", url: URL(string: "https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers")!)

    static func stateBenefitsPortal(_ program: Program, _ state: SupportedState) -> ApplyLink {
        switch state {
        case .CA:
            return ApplyLink(site: "BenefitsCal", url: URL(string: "https://benefitscal.com/")!)
        case .FL:
            if program == .chip { return ApplyLink(site: "Florida KidCare", url: URL(string: "https://www.floridakidcare.org/")!) }
            return ApplyLink(site: "MyACCESS Florida", url: URL(string: "https://myaccess.myflfamilies.com/")!)
        case .IL:
            return ApplyLink(site: "ABE Illinois", url: URL(string: "https://abe.illinois.gov/")!)
        case .NY:
            if program == .snap { return ApplyLink(site: "myBenefits NY", url: URL(string: "https://mybenefits.ny.gov/")!) }
            return ApplyLink(site: "NY State of Health", url: URL(string: "https://nystateofhealth.ny.gov/")!)
        case .PA:
            return ApplyLink(site: "COMPASS", url: URL(string: "https://www.compass.dhs.pa.gov/")!)
        case .TX:
            return ApplyLink(site: "Your Texas Benefits", url: URL(string: "https://www.yourtexasbenefits.com/")!)
        }
    }

    static func marketplace(_ state: SupportedState) -> ApplyLink {
        switch state {
        case .CA: return ApplyLink(site: "Covered California", url: URL(string: "https://www.coveredca.com/")!)
        case .IL: return ApplyLink(site: "Get Covered Illinois", url: URL(string: "https://getcovered.illinois.gov/")!)
        case .NY: return ApplyLink(site: "NY State of Health", url: URL(string: "https://nystateofhealth.ny.gov/")!)
        case .PA: return ApplyLink(site: "Pennie", url: URL(string: "https://pennie.com/")!)
        case .FL, .TX: return ApplyLink(site: "HealthCare.gov", url: URL(string: "https://www.healthcare.gov/")!)
        }
    }
}

/// Looks up text in English or Spanish regardless of the phone's language, so the app can offer its own switch.
public enum Localization {
    public static func bundle(for language: String) -> Bundle {
        if let path = Bundle.module.path(forResource: language, ofType: "lproj"), let b = Bundle(path: path) { return b }
        return Bundle.module
    }

    public static func string(_ key: String, language: String) -> String {
        bundle(for: language).localizedString(forKey: key, value: key, table: nil)
    }
}
