// swift-tools-version: 6.0
// Benefits Finder's rules engine. AGPL-3.0: it ports rules from PolicyEngine US (see ../LICENSE and ../README.md).
import PackageDescription

let package = Package(
    name: "BenefitsKit",
    defaultLocalization: "en",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "BenefitsKit", targets: ["BenefitsKit"])],
    targets: [
        .target(name: "BenefitsKit", resources: [.process("Resources")]),
        .testTarget(name: "BenefitsKitTests", dependencies: ["BenefitsKit"], resources: [.copy("Fixtures")]),
    ]
)
