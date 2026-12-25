import Foundation

/// One flight, with the same fields as the website and the database.
struct Flight: Codable, Hashable, Identifiable {
    var id = "", date = "", airline = "", `operator` = "", number = "", from = "", to = "", time = "", note = ""
    var check = false

    init(id: String = "", date: String = "", airline: String = "", number: String = "", from: String = "", to: String = "") {
        self.id = id; self.date = date; self.airline = airline; self.number = number; self.from = from; self.to = to
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ k: CodingKeys) -> String { (try? c.decodeIfPresent(String.self, forKey: k)) ?? "" }
        id = try c.decode(String.self, forKey: .id); date = text(.date); airline = text(.airline); `operator` = text(.operator); number = text(.number)
        from = text(.from); to = text(.to); time = text(.time); note = text(.note)
        check = (try? c.decodeIfPresent(Bool.self, forKey: .check)) ?? false
    }

    var year: String { String(date.prefix(4)) }
    var flown: Bool { date < Day.today }
    var title: String { let t = [airline, number].filter { !$0.isEmpty }.joined(separator: " "); return t.isEmpty ? "Airline not known" : t }
    @MainActor var a: Airport? { Shared.airports[from] }
    @MainActor var b: Airport? { Shared.airports[to] }
    @MainActor var miles: Double { guard let a, let b else { return 0 }; return angle(a.vec, b.vec) * 3958.8 }

    /// Oldest first. Flights on one day run in the order they connect: known departure times always win, and the
    /// rest are placed so each flight leaves from where the last one landed.
    static func inOrder(_ list: [Flight]) -> [Flight] {
        let byTime = list.sorted { ($0.date, $0.time.isEmpty ? "99" : $0.time, $0.id) < ($1.date, $1.time.isEmpty ? "99" : $1.time, $1.id) }
        var out: [Flight] = [], i = 0
        while i < byTime.count {
            var j = i; while j < byTime.count, byTime[j].date == byTime[i].date { j += 1 }
            let day = Array(byTime[i..<j]), at = out.last?.to ?? ""; var best = day, top = -1
            func go(_ done: [Flight], _ left: [Flight], _ score: Int) {
                if left.isEmpty { if score > top { top = score; best = done }; return }
                for (n, f) in left.enumerated() where f.time.isEmpty || !left.contains(where: { !$0.time.isEmpty && $0.time < f.time }) {
                    var rest = left; rest.remove(at: n)
                    go(done + [f], rest, score + (f.from == (done.last?.to ?? at) ? 1 : 0))
                }
            }
            if day.count > 1, day.count < 7 { go([], day, 0) }
            out += best; i = j
        }
        return out
    }
}

/// Dates are plain local days, written 2025-03-01.
enum Day {
    private static func formatter(_ format: String) -> DateFormatter { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.calendar = Calendar(identifier: .gregorian); f.dateFormat = format; return f }
    private static let plain = formatter("yyyy-MM-dd")
    private static let short = formatter("MMM d"), medium = formatter("MMM d, yyyy"), long = formatter("EEEE, MMMM d, yyyy")
    static var today: String { plain.string(from: Date()) }
    static func text(_ d: Date) -> String { plain.string(from: d) }
    static func date(_ s: String) -> Date? { plain.date(from: s) }
    static func short(_ s: String) -> String { date(s).map(short.string) ?? s }
    static func medium(_ s: String) -> String { date(s).map(medium.string) ?? s }
    static func long(_ s: String) -> String { date(s).map(long.string) ?? s }
}

func count(_ n: Int, _ word: String) -> String { "\(n.formatted()) \(word)\(n == 1 ? "" : "s")" }

// The globe's axes: y is north, and longitude 0 faces +z.
func unit(_ lon: Double, _ lat: Double) -> SIMD3<Double> { let a = lon * .pi / 180, b = lat * .pi / 180; return [cos(b) * sin(a), sin(b), cos(b) * cos(a)] }
func angle(_ a: SIMD3<Double>, _ b: SIMD3<Double>) -> Double { acos(max(-1, min(1, (a * b).sum()))) }
/// The point a fraction t of the way along the great circle from a to b.
func between(_ a: SIMD3<Double>, _ b: SIMD3<Double>, _ t: Double) -> SIMD3<Double> {
    let d = angle(a, b); if d < 1e-9 { return a }
    let s = sin(d); return s < 1e-9 ? a : a * (sin((1 - t) * d) / s) + b * (sin(t * d) / s)
}
func lonLat(_ v: SIMD3<Double>) -> (lon: Double, lat: Double) { (atan2(v.x, v.z) * 180 / .pi, atan2(v.y, hypot(v.x, v.z)) * 180 / .pi) }

/// The flat map's projection, the same one the website uses (d3.geoEqualEarth).
enum EqualEarth {
    static func at(_ lon: Double, _ lat: Double) -> (x: Double, y: Double) {
        let l = asin(3.0.squareRoot() / 2 * sin(lat)), l2 = l * l, l6 = l2 * l2 * l2
        return (lon * cos(l) / (3.0.squareRoot() / 2 * (1.340264 - 0.243318 * l2 + l6 * (0.006251 + 0.034164 * l2))), l * (1.340264 - 0.081106 * l2 + l6 * (0.000893 + 0.003796 * l2)))
    }
}
