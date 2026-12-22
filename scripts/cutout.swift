// Cut out the foreground object of an image with the macOS Vision framework,
// crop it to a centered square with an even margin and write a PNG with alpha.
//
// Vision drops bright glows on light backgrounds (candle flames, sparks), so the
// Vision mask is combined with a background color key: pixels near the object
// that differ clearly from the flat background color are kept as well.
//
// Usage: swift scripts/cutout.swift <input> <output.png> [size=512] [margin=0.06]
// Requires macOS 14+ (VNGenerateForegroundInstanceMaskRequest).

import AppKit
import CoreImage
import Foundation
import Vision

let args = CommandLine.arguments
guard args.count >= 3 else {
  FileHandle.standardError.write("usage: cutout <input> <output.png> [size] [margin]\n".data(using: .utf8)!)
  exit(2)
}
let size = args.count > 3 ? Int(args[3]) ?? 512 : 512
let margin = args.count > 4 ? Double(args[4]) ?? 0.06 : 0.06

// Color key: distance to the background color (RGB, 0...441) mapped to alpha.
let keyLow = 20.0
let keyHigh = 70.0

func fail(_ msg: String) -> Never {
  FileHandle.standardError.write("error: \(msg)\n".data(using: .utf8)!)
  exit(1)
}

guard let input = CIImage(contentsOf: URL(fileURLWithPath: args[1])) else { fail("cannot read \(args[1])") }
let extent = input.extent
let w = Int(extent.width), h = Int(extent.height)

let request = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(ciImage: input)
do { try handler.perform([request]) } catch { fail("vision: \(error)") }
guard let result = request.results?.first, !result.allInstances.isEmpty else { fail("no foreground found") }

let maskBuffer: CVPixelBuffer
do {
  maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
} catch { fail("mask: \(error)") }
let mask = CIImage(cvPixelBuffer: maskBuffer)

// Region near the object in which the color key may add pixels.
let dilate = CIFilter(name: "CIMorphologyMaximum")!
dilate.setValue(mask, forKey: kCIInputImageKey)
dilate.setValue(Double(max(w, h)) * 0.05, forKey: kCIInputRadiusKey)
guard let near = dilate.outputImage?.cropped(to: extent) else { fail("dilate failed") }

let ctx = CIContext(options: [.workingColorSpace: NSNull()])
let space = CGColorSpaceCreateDeviceRGB()
let gray = CGColorSpaceCreateDeviceGray()

func renderRGBA(_ img: CIImage) -> [UInt8] {
  var buf = [UInt8](repeating: 0, count: w * h * 4)
  ctx.render(img, toBitmap: &buf, rowBytes: w * 4, bounds: extent, format: .RGBA8, colorSpace: space)
  return buf
}
func renderGray(_ img: CIImage) -> [UInt8] {
  var buf = [UInt8](repeating: 0, count: w * h)
  ctx.render(img, toBitmap: &buf, rowBytes: w, bounds: extent, format: .L8, colorSpace: gray)
  return buf
}

let rgba = renderRGBA(input)
let vis = renderGray(mask)
let nearMask = renderGray(near)

// Background color: mean of the four corner patches.
var bg = [0.0, 0.0, 0.0]
let patch = 24
var count = 0.0
for (cx, cy) in [(0, 0), (w - patch, 0), (0, h - patch), (w - patch, h - patch)] {
  for y in cy..<(cy + patch) {
    for x in cx..<(cx + patch) {
      let i = (y * w + x) * 4
      bg[0] += Double(rgba[i]); bg[1] += Double(rgba[i + 1]); bg[2] += Double(rgba[i + 2])
      count += 1
    }
  }
}
bg = bg.map { $0 / count }

// Final alpha and premultiplied output pixels; track bounding box.
var out = [UInt8](repeating: 0, count: w * h * 4)
var minX = w, minY = h, maxX = -1, maxY = -1
for y in 0..<h {
  for x in 0..<w {
    let p = y * w + x
    let i = p * 4
    var a = Double(vis[p]) / 255
    if nearMask[p] > 127 {
      let dr = Double(rgba[i]) - bg[0], dg = Double(rgba[i + 1]) - bg[1], db = Double(rgba[i + 2]) - bg[2]
      let d = (dr * dr + dg * dg + db * db).squareRoot()
      let k = min(1, max(0, (d - keyLow) / (keyHigh - keyLow)))
      a = max(a, k)
    }
    if a <= 0 { continue }
    out[i] = UInt8((Double(rgba[i]) * a).rounded())
    out[i + 1] = UInt8((Double(rgba[i + 1]) * a).rounded())
    out[i + 2] = UInt8((Double(rgba[i + 2]) * a).rounded())
    out[i + 3] = UInt8((a * 255).rounded())
    if a > 0.06 {
      if x < minX { minX = x }
      if x > maxX { maxX = x }
      if y < minY { minY = y }
      if y > maxY { maxY = y }
    }
  }
}
guard maxX >= minX else { fail("empty mask") }

let provider = CGDataProvider(data: Data(out) as CFData)!
guard let full = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                         space: space, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                         provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
else { fail("image create") }

// Square canvas around the object, object centered, even margin.
let bw = Double(maxX - minX + 1), bh = Double(maxY - minY + 1)
let side = max(bw, bh) / (1 - 2 * margin)
let scale = Double(size) / side
let canvas = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                       space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
canvas.interpolationQuality = .high
// CGContext origin is bottom-left; pixel rows above are top-down.
let drawW = Double(w) * scale, drawH = Double(h) * scale
let ox = (Double(size) - bw * scale) / 2 - Double(minX) * scale
let oyTop = (Double(size) - bh * scale) / 2 - Double(minY) * scale
let oy = Double(size) - oyTop - drawH
canvas.draw(full, in: CGRect(x: ox, y: oy, width: drawW, height: drawH))
guard let final = canvas.makeImage() else { fail("final render") }

let rep = NSBitmapImageRep(cgImage: final)
guard let png = rep.representation(using: .png, properties: [:]) else { fail("png encode") }
do { try png.write(to: URL(fileURLWithPath: args[2])) } catch { fail("write: \(error)") }
print("\(args[2]) bbox=\(maxX - minX + 1)x\(maxY - minY + 1) bg=\(bg.map { Int($0) })")
