import AppKit

func ink(_ rgb: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((rgb >> 16) & 255) / 255,
            green: CGFloat((rgb >> 8) & 255) / 255, blue: CGFloat(rgb & 255) / 255, alpha: 1)
}

func compassMark(in rect: NSRect, monochrome: NSColor? = nil) {
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    let transform = NSAffineTransform()
    transform.translateX(by: rect.minX, yBy: rect.minY)
    transform.scaleX(by: rect.width / 100, yBy: rect.height / 100)
    transform.concat()

    // The open sheet lets the needle reach beyond the upper-right corner.
    let sheet = NSBezierPath()
    sheet.move(to: NSPoint(x: 48, y: 75))
    sheet.line(to: NSPoint(x: 30, y: 75))
    sheet.curve(to: NSPoint(x: 20, y: 65), controlPoint1: NSPoint(x: 24, y: 75), controlPoint2: NSPoint(x: 20, y: 71))
    sheet.line(to: NSPoint(x: 20, y: 32))
    sheet.curve(to: NSPoint(x: 30, y: 22), controlPoint1: NSPoint(x: 20, y: 26), controlPoint2: NSPoint(x: 24, y: 22))
    sheet.line(to: NSPoint(x: 59, y: 22))
    sheet.curve(to: NSPoint(x: 69, y: 32), controlPoint1: NSPoint(x: 65, y: 22), controlPoint2: NSPoint(x: 69, y: 26))
    (monochrome ?? ink(0xF5ECD9)).setStroke()
    sheet.lineWidth = 10
    sheet.lineCapStyle = .round
    sheet.stroke()

    let needle = NSBezierPath()
    needle.move(to: NSPoint(x: 81, y: 83))
    needle.curve(to: NSPoint(x: 85, y: 80), controlPoint1: NSPoint(x: 83, y: 84), controlPoint2: NSPoint(x: 86, y: 83))
    needle.line(to: NSPoint(x: 74, y: 44))
    needle.curve(to: NSPoint(x: 69, y: 44), controlPoint1: NSPoint(x: 73, y: 41), controlPoint2: NSPoint(x: 70, y: 41))
    needle.line(to: NSPoint(x: 61, y: 56))
    needle.line(to: NSPoint(x: 47, y: 59))
    needle.curve(to: NSPoint(x: 46, y: 64), controlPoint1: NSPoint(x: 44, y: 60), controlPoint2: NSPoint(x: 43, y: 62))
    needle.close()
    (monochrome ?? ink(0xFFAA68)).setFill()
    needle.fill()
}

func png(of image: NSImage) -> Data {
    NSBitmapImageRep(data: image.tiffRepresentation!)!.representation(using: .png, properties: [:])!
}

let localBrand = CommandLine.arguments.count > 3

let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
var largestPNG = Data()
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let image = NSImage(size: NSSize(width: pixels, height: pixels), flipped: false) { _ in
            guard let graph = NSGraphicsContext.current?.cgContext else { return false }
            graph.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
            let tile = NSBezierPath(roundedRect: NSRect(x: 86, y: 86, width: 852, height: 852), xRadius: 194, yRadius: 194)
            if localBrand {
                NSGradient(starting: ink(0x286459), ending: ink(0x163C35))!.draw(in: tile, angle: -65)
                compassMark(in: NSRect(x: 180, y: 182, width: 660, height: 660))
                return true
            }
            let gradient = NSGradient(starting: NSColor(srgbRed: 0.71, green: 0.61, blue: 0.98, alpha: 1),
                                      ending: NSColor(srgbRed: 0.47, green: 0.38, blue: 0.88, alpha: 1))!
            gradient.draw(in: tile, angle: 42)
            NSColor(srgbRed: 0.125, green: 0.09, blue: 0.245, alpha: 1).setStroke()
            let mark = NSBezierPath(roundedRect: NSRect(x: 278, y: 322, width: 468, height: 380), xRadius: 64, yRadius: 64)
            mark.lineWidth = 40
            mark.stroke()
            let divider = NSBezierPath()
            divider.move(to: NSPoint(x: 446, y: 338))
            divider.line(to: NSPoint(x: 446, y: 686))
            divider.lineWidth = 34
            divider.lineCapStyle = .round
            divider.stroke()
            return true
        }
        let raster = png(of: image)
        if pixels == 1024 { largestPNG = raster }
        let suffix = scale == 2 ? "@2x" : ""
        try raster.write(to: output.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}

// The ICNS fallback uses the same embedded 1024-pixel PNG and TOC layout
// as macOS's single-image ICNS converter.
if CommandLine.arguments.count > 2 {
    func chunkHeader(_ type: String, _ length: Int) -> Data {
        var bytes = Data(type.utf8)
        var size = UInt32(length).bigEndian
        bytes.append(withUnsafeBytes(of: &size) { Data($0) })
        return bytes
    }
    let iconHeader = chunkHeader("ic10", largestPNG.count + 8)
    var data = chunkHeader("icns", 8 + 16 + iconHeader.count + largestPNG.count)
    data.append(chunkHeader("TOC ", 16))
    data.append(iconHeader)
    data.append(iconHeader)
    data.append(largestPNG)
    try data.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
}

if localBrand {
    let size = NSSize(width: 36, height: 36)
    let glyph = NSImage(size: size, flipped: false) { _ in
        compassMark(in: NSRect(x: -2, y: -2, width: 40, height: 40), monochrome: .black)
        return true
    }
    try png(of: glyph).write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
}
