// Benefits Finder — reads the PolicyEngine US parameters exported by
// tools/policyengine-reference/export_parameters.py.
//
// Copyright (C) 2026 Useful AI Lab contributors. The parameter values are from
// policyengine-us, Copyright (C) PolicyEngine. Licensed under the GNU Affero
// General Public License v3.0 (see LICENSE).

import Foundation

/// A value in the exported parameter tree. Infinity is stored in JSON as the strings "inf" and "-inf".
public enum ParameterValue: Decodable, Sendable, Equatable {
    case number(Double)
    case bool(Bool)
    case string(String)
    case array([ParameterValue])
    case object([String: ParameterValue])
    case null

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null; return }
        if let b = try? c.decode(Bool.self) { self = .bool(b); return }
        if let d = try? c.decode(Double.self) { self = .number(d); return }
        if let s = try? c.decode(String.self) {
            switch s {
            case "inf": self = .number(.infinity)
            case "-inf": self = .number(-.infinity)
            default: self = .string(s)
            }
            return
        }
        if let a = try? c.decode([ParameterValue].self) { self = .array(a); return }
        self = .object(try c.decode([String: ParameterValue].self))
    }

    var asDouble: Double? {
        switch self {
        case .number(let d): return d
        case .bool(let b): return b ? 1 : 0
        default: return nil
        }
    }
}

public enum ParameterError: Error, CustomStringConvertible, Equatable {
    case missing(String)
    case wrongType(String)
    case noSnapshot(String)

    public var description: String {
        switch self {
        case .missing(let p): return "Missing parameter \(p)"
        case .wrongType(let p): return "Parameter \(p) has an unexpected type"
        case .noSnapshot(let d): return "No parameter snapshot for \(d)"
        }
    }
}

/// A bracket scale. `amount(at:)` is PolicyEngine's single-amount `calc` (the amount of the last threshold at or
/// below x); `marginal(_:)` is a marginal-rate `calc` (tax brackets).
public struct Scale: Sendable, Equatable {
    public var thresholds: [Double]
    public var amounts: [Double]
    public var rates: [Double]

    /// The value of the bracket containing x. With `rightClosed`, a value equal to a threshold falls in the bracket
    /// below it (PolicyEngine's `calc(x, right=True)`).
    public func amount(at x: Double, rightClosed: Bool = false) -> Double {
        var result = 0.0
        for (i, t) in thresholds.enumerated() {
            if rightClosed ? x > t : x >= t { result = amounts[i] } else { break }
        }
        return result
    }

    public func marginal(_ x: Double) -> Double {
        var total = 0.0
        for (i, t) in thresholds.enumerated() where x > t {
            let upper = i + 1 < thresholds.count ? thresholds[i + 1] : .infinity
            total += (min(x, upper) - t) * rates[i]
        }
        return total
    }
}

/// The parameter tree on one date.
public struct ParameterSnapshot: Sendable {
    public let date: String
    let root: ParameterValue

    public func node(_ path: String) throws -> ParameterValue {
        var current = root
        for part in path.split(separator: ".") {
            guard case .object(let children) = current, let next = children[String(part)] else {
                throw ParameterError.missing("\(path) on \(date)")
            }
            current = next
        }
        return current
    }

    public func has(_ path: String) -> Bool { (try? node(path)) != nil }

    public func number(_ path: String) throws -> Double {
        guard let d = try node(path).asDouble else { throw ParameterError.wrongType(path) }
        return d
    }

    public func bool(_ path: String) throws -> Bool { try number(path) != 0 }

    public func strings(_ path: String) throws -> [String] {
        guard case .array(let items) = try node(path) else { throw ParameterError.wrongType(path) }
        return items.compactMap { if case .string(let s) = $0 { return s } else { return nil } }
    }

    public func numbers(_ path: String) throws -> [Double] {
        guard case .array(let items) = try node(path) else { throw ParameterError.wrongType(path) }
        return try items.map { guard let d = $0.asDouble else { throw ParameterError.wrongType(path) }; return d }
    }

    public func scale(_ path: String) throws -> Scale {
        guard case .object(let o) = try node(path), case .array(let t)? = o["thresholds"] else {
            throw ParameterError.wrongType(path)
        }
        func list(_ key: String) -> [Double] {
            if case .array(let a)? = o[key] { return a.map { $0.asDouble ?? 0 } }
            return []
        }
        return Scale(thresholds: t.map { $0.asDouble ?? 0 }, amounts: list("amounts"), rates: list("rates"))
    }
}

public struct ParameterMeta: Decodable, Sendable {
    public let source: String
    public let copyright: String
    public let version: String
    public let commit: String
    public let exported: String
}

/// The periods the bundled parameters were exported for (see export_parameters.py).
public struct EstimatePeriods: Decodable, Sendable, Equatable {
    public let snapMonth: String
    public let snapFpgDate: String
    public let medicaidYear: Int
    public let acaYear: Int
    public let taxYear: Int

    enum CodingKeys: String, CodingKey {
        case snapMonth = "snap_month", snapFpgDate = "snap_fpg_date", medicaidYear = "medicaid_year"
        case acaYear = "aca_year", taxYear = "tax_year"
    }
}

public struct ParameterBundle: Sendable {
    public let meta: ParameterMeta
    public let periods: EstimatePeriods
    let snapshots: [String: ParameterSnapshot]

    private struct Raw: Decodable {
        let meta: ParameterMeta
        let periods: EstimatePeriods
        let snapshots: [String: ParameterValue]
    }

    public init(data: Data) throws {
        let raw = try JSONDecoder().decode(Raw.self, from: data)
        meta = raw.meta
        periods = raw.periods
        snapshots = Dictionary(uniqueKeysWithValues: raw.snapshots.map { ($0.key, ParameterSnapshot(date: $0.key, root: $0.value)) })
    }

    public static func bundled() throws -> ParameterBundle {
        guard let url = Bundle.module.url(forResource: "policyengine-parameters", withExtension: "json") else {
            throw ParameterError.missing("policyengine-parameters.json")
        }
        return try ParameterBundle(data: Data(contentsOf: url))
    }

    public func on(_ date: String) throws -> ParameterSnapshot {
        guard let s = snapshots[date] else { throw ParameterError.noSnapshot(date) }
        return s
    }
}
