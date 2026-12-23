// Benefits Finder — shared pieces of the on-device rules.
//
// Ported from policyengine-us (https://github.com/PolicyEngine/policyengine-us),
// commit 616b95b01cfa824509b70574f165a1e113f53b91 (version 2.243.2):
// variables/gov/hhs/tax_unit_fpg.py (fpg), variables/household/.../state_group.
// Copyright (C) PolicyEngine. Port Copyright (C) 2026 Useful AI Lab contributors.
// Licensed under the GNU Affero General Public License v3.0 (see LICENSE).

import Foundation

enum Rules {
    /// The poverty-guideline geography: Alaska and Hawaii have their own guidelines.
    static func stateGroup(_ state: String) -> String {
        switch state {
        case "AK": return "AK"
        case "HI": return "HI"
        default: return "CONTIGUOUS_US"
        }
    }

    /// Annual federal poverty guideline for a household size (policyengine-us `fpg`, linear form; the literal
    /// table applies only to 2016).
    static func fpg(size: Int, state: String, _ p: ParameterSnapshot) throws -> Double {
        let group = stateGroup(state)
        let first = try p.number("gov.hhs.fpg.first_person.\(group)")
        let additional = try p.number("gov.hhs.fpg.additional_person.\(group)")
        return first + additional * Double(size - 1)
    }

    /// Round half up to whole dollars after rounding to cents (as policyengine-us does for SNAP net income).
    static func roundHalfUp(_ x: Double) -> Double { (roundCents(x) + 0.5).rounded(.down) }

    static func roundCents(_ x: Double) -> Double { (x * 100).rounded() / 100 }

    /// Ceiling after rounding to cents, so float noise doesn't add a dollar.
    static func ceilCents(_ x: Double) -> Double { roundCents(x).rounded(.up) }
}
