import CoreGraphics
import Foundation

/// Country shapes, from the website's world.json (TopoJSON).
struct World: Sendable {
    struct Country: Sendable { let name: String; let shapes: [[[CGPoint]]] } // polygons of rings; the first ring is the outline, and one that crosses the date line runs on past 180
    let countries: [Country]

    static func load() -> World? {
        guard let d = try? Data(contentsOf: Shared.file("world.json")), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let t = j["transform"] as? [String: [Double]], let scale = t["scale"], let shift = t["translate"], let raw = j["arcs"] as? [[[Int]]],
              let list = ((j["objects"] as? [String: Any])?["countries"] as? [String: Any])?["geometries"] as? [[String: Any]] else { return nil }
        let arcs = raw.map { arc -> [CGPoint] in
            var x = 0, y = 0
            return arc.map { x += $0[0]; y += $0[1]; return CGPoint(x: Double(x) * scale[0] + shift[0], y: Double(y) * scale[1] + shift[1]) }
        }
        func ring(_ ids: [Int]) -> [CGPoint] { ids.reduce(into: []) { out, i in let a = i < 0 ? arcs[~i].reversed() : arcs[i]; out += out.isEmpty ? a : Array(a.dropFirst()) } }
        // Follows a ring over the date line instead of jumping back across the map. Antarctica goes all the way round, so it stays as it is.
        func whole(_ r: [CGPoint]) -> [CGPoint] {
            var shift = 0.0, out: [CGPoint] = []
            for (i, p) in r.enumerated() { if i > 0 { let d = p.x - r[i - 1].x; if d > 180 { shift -= 360 } else if d < -180 { shift += 360 } }; out.append(CGPoint(x: p.x + shift, y: p.y)) }
            return shift == 0 ? out : r
        }
        return World(countries: list.map { g in
            let shapes: [[[Int]]] = g["type"] as? String == "Polygon" ? [g["arcs"] as? [[Int]] ?? []] : g["arcs"] as? [[[Int]]] ?? []
            return Country(name: (g["properties"] as? [String: String])?["name"] ?? "", shapes: shapes.map { $0.map { whole(ring($0)) } })
        })
    }

    /// Which country a place is in, by its position in the list.
    func country(at p: CGPoint) -> Int? {
        countries.firstIndex { $0.shapes.contains { rings in [0, 360, -360].contains { turn in rings.reduce(false) { $0 != inside(CGPoint(x: p.x + turn, y: p.y), $1) } } } }
    }
    private func inside(_ p: CGPoint, _ ring: [CGPoint]) -> Bool {
        var hit = false, j = ring.count - 1
        for i in ring.indices { let a = ring[i], b = ring[j]; if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { hit.toggle() }; j = i }
        return hit
    }

    /// Land, visited countries and borders as one picture for the shader: red, green and blue.
    func mask(visited: Set<Int>) -> (width: Int, height: Int, bytes: Data) {
        let w = 2048, h = 1024
        let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        c.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: w, height: h)); c.setBlendMode(.plusLighter)
        func at(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x + 180) / 360 * Double(w), y: (p.y + 90) / 180 * Double(h)) }
        let turns = [0, w, -w].map { CGAffineTransform(translationX: CGFloat($0), y: 0) } // what runs off one side comes back on the other
        func path(_ s: [[CGPoint]]) -> CGPath { let m = CGMutablePath(); for r in s where !r.isEmpty { m.addLines(between: r.map(at)); m.closeSubpath() }; return m }
        for (i, k) in countries.enumerated() {
            c.setFillColor(CGColor(red: 1, green: visited.contains(i) ? 1 : 0, blue: 0, alpha: 1))
            for s in k.shapes { let p = path(s); for t in turns where p.boundingBox.applying(t).intersects(CGRect(x: 0, y: 0, width: w, height: h)) { c.saveGState(); c.concatenate(t); c.addPath(p); c.fillPath(using: .evenOdd); c.restoreGState() } }
        }
        c.setStrokeColor(CGColor(red: 0, green: 0, blue: 1, alpha: 1)); c.setLineWidth(1.1)
        let lines = CGMutablePath()
        for k in countries { for s in k.shapes { for r in s { // the cut along the date line and the south pole is not a border
            var open = false
            for i in r.indices.dropFirst() {
                let a = r[i - 1], b = r[i], cut = abs(abs(a.x) - 180) < 0.1 && abs(abs(b.x) - 180) < 0.1 || abs(a.x - b.x) > 180 || a.y < -89 || b.y < -89
                if cut { open = false; continue }
                if !open { lines.move(to: at(a)); open = true }
                lines.addLine(to: at(b))
            }
        } } }
        for t in turns { c.saveGState(); c.concatenate(t); c.addPath(lines); c.strokePath(); c.restoreGState() }
        return (w, h, Data(bytes: c.data!, count: w * h * 4))
    }
}
