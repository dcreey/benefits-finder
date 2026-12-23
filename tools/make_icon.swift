// Benefits Finder app icon: an original design (gold checkmark in a magnifying-glass ring on a dark ground).
// Run: swift tools/make_icon.swift App/Resources/Assets.xcassets/AppIcon.appiconset/icon-1024.png (no alpha channel, as App Store Connect requires).
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let s = 1024
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: s, height: s, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
// Background: dark vertical gradient
let bg = CGGradient(colorsSpace: cs, colors: [CGColor(srgbRed: 0.10, green: 0.10, blue: 0.12, alpha: 1),
                                             CGColor(srgbRed: 0.03, green: 0.03, blue: 0.04, alpha: 1)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(bg, start: CGPoint(x: 0, y: s), end: CGPoint(x: 0, y: 0), options: [])
let gold = CGColor(srgbRed: 0.98, green: 0.73, blue: 0.24, alpha: 1)
ctx.setStrokeColor(gold); ctx.setFillColor(gold)
ctx.setLineCap(.round); ctx.setLineJoin(.round)
// Lens ring (CG origin is bottom-left)
let c = CGPoint(x: 450, y: 574), r: CGFloat = 250
ctx.setLineWidth(64)
ctx.strokeEllipse(in: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r))
// Handle
ctx.setLineWidth(96)
let a = -CGFloat.pi / 4
ctx.move(to: CGPoint(x: c.x + (r + 40) * cos(a), y: c.y + (r + 40) * sin(a)))
ctx.addLine(to: CGPoint(x: 820, y: 204))
ctx.strokePath()
// Checkmark inside the lens
ctx.setLineWidth(62)
ctx.move(to: CGPoint(x: 335, y: 585))
ctx.addLine(to: CGPoint(x: 420, y: 495))
ctx.addLine(to: CGPoint(x: 575, y: 680))
ctx.strokePath()
let img = ctx.makeImage()!
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, img, nil)
CGImageDestinationFinalize(dest)
