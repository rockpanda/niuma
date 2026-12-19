import AppKit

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
        let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
        let png = bitmap.representation(using: .png, properties: [:])!
        if pixels == 1024 { largestPNG = png }
        let suffix = scale == 2 ? "@2x" : ""
        try png.write(to: output.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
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
