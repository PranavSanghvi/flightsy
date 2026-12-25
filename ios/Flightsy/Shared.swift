import Foundation
import JavaScriptCore

struct Airport: Hashable {
    let code, name, city, country: String
    let lon, lat: Double
    let big: Bool
    var vec: SIMD3<Double> { unit(lon, lat) }
}

/// The website's own rules and data, read from its files: airports, airlines, sample trips, and CSV in and out.
@MainActor enum Shared {
    static let airports: [String: Airport] = {
        guard let data = try? Data(contentsOf: file("airports.json")), let rows = try? JSONSerialization.jsonObject(with: data) as? [[Any]] else { return [:] }
        return Dictionary(rows.compactMap { r -> (String, Airport)? in
            guard r.count > 6, let code = r[0] as? String, let lat = r[4] as? Double, let lon = r[5] as? Double else { return nil }
            return (code, Airport(code: code, name: r[1] as? String ?? "", city: r[2] as? String ?? "", country: r[3] as? String ?? "", lon: lon, lat: lat, big: (r[6] as? Int ?? 0) > 0))
        }, uniquingKeysWith: { a, _ in a })
    }()

    private static let js: JSContext = {
        let c = JSContext()!
        c.evaluateScript("var window = {}")
        for f in ["config.js", "shared.js", "flighty.js"] { c.evaluateScript((try? String(contentsOf: file(f), encoding: .utf8)) ?? "") }
        c.evaluateScript("""
        function readFile(text, codes, here) {
          const known = new Set(codes); let rows = CSV.rows(text); const flighty = CSV.isFlighty(rows);
          if (flighty) rows = fromFlighty(rows, AIRLINES, CSV.head);
          const { list, bad } = CSV.read(rows, c => known.has(c)), add = CSV.fresh(list, here, flighty);
          return JSON.stringify({ add, bad, same: list.length - add.length, off: rows.filter(r => !r).length });
        }
        """)
        return c
    }()

    static let airlines = js.evaluateScript("AIRLINES")?.toDictionary() as? [String: String] ?? [:]
    static let liveries = js.evaluateScript("LIVERY")?.toDictionary() as? [String: String] ?? [:]
    static let sample: [Flight] = decode(js.evaluateScript("JSON.stringify(SAMPLE)")) ?? []
    static let config = (js.evaluateScript("window.APP_CONFIG")?.toDictionary() as? [String: Any] ?? [:]).compactMapValues { $0 as? String }
    private static let codes = Dictionary(airlines.map { ($1.lowercased(), $0) }, uniquingKeysWith: { a, _ in a })

    /// The two-letter code whose logo goes with a flight, or nil.
    static func carrier(_ f: Flight) -> String? {
        let two = String(f.number.prefix(2)).uppercased()
        return codes[f.airline.trimmingCharacters(in: .whitespaces).lowercased()] ?? (airlines[two] == nil ? nil : two)
    }

    struct Import: Decodable { let add: [Flight]; let bad: [Int]; let same, off: Int }
    struct Unreadable: LocalizedError { let errorDescription: String? }

    static func read(csv text: String, here: [Flight]) throws -> Import {
        js.exception = nil
        let out = js.objectForKeyedSubscript("readFile").call(withArguments: [text, Array(airports.keys), here.map { ["date": $0.date, "number": $0.number, "from": $0.from, "to": $0.to] }])
        if let e = js.exception { js.exception = nil; throw Unreadable(errorDescription: e.objectForKeyedSubscript("message")?.toString() ?? "That file could not be read.") }
        guard let r: Import = decode(out) else { throw Unreadable(errorDescription: "That file could not be read.") }
        return r
    }

    static func csv(_ flights: [Flight]) -> String {
        guard let data = try? JSONEncoder().encode(flights), let text = String(data: data, encoding: .utf8) else { return "" }
        js.setObject(text, forKeyedSubscript: "flightsJSON" as NSString)
        return js.evaluateScript("CSV.write(JSON.parse(flightsJSON))")?.toString() ?? ""
    }

    static func search(_ q: String, used: Set<String>) -> [Airport] {
        let q = fold(q.trimmingCharacters(in: .whitespaces)); guard q.count > 1 else { return [] }
        return airports.values.compactMap { a -> (Double, Airport)? in
            let i = a.code.lowercased() == q ? 0.0 : fold(a.city).hasPrefix(q) ? 1 : fold(a.name).contains(q) ? 2 : 9
            return i < 9 ? (i - (used.contains(a.code) ? 0.5 : 0) - (a.big ? 0.4 : 0), a) : nil
        }.sorted { ($0.0, $0.1.code) < ($1.0, $1.1.code) }.prefix(6).map(\.1)
    }

    nonisolated static func fold(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased() }
    nonisolated static func file(_ name: String) -> URL { Bundle.main.bundleURL.appendingPathComponent(name) }
    private static func decode<T: Decodable>(_ v: JSValue?) -> T? { v?.toString().data(using: .utf8).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
}
