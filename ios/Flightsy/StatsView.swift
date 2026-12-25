import SwiftUI

struct StatsView: View {
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    private let moon = 238_855.0, around = 24_901.0

    var body: some View {
        let l = screen.shown(log.flights).filter(\.flown), known = l.filter { $0.miles > 0 }.sorted { $0.miles > $1.miles }, miles = known.reduce(0) { $0 + $1.miles }
        let ports = tally(l.flatMap { [$0.a?.code, $0.b?.code].compactMap { $0 } }), lands = Set(ports.compactMap { Shared.airports[$0.0]?.country }).compactMap(FlightsView.region).sorted()
        if l.isEmpty { Text("No flown flights here yet.").foregroundStyle(Color.dim).padding(.top, 24) } else {
            VStack(alignment: .leading, spacing: 6) {
                Text("Distance flown").font(.subheadline).foregroundStyle(Color(hex: 0xc4d3dd))
                Text(screen.distance(miles)).font(.system(size: 42, weight: .semibold)).kerning(-1.2).minimumScaleFactor(0.6).lineLimit(1)
                ProgressView(value: min(1, miles / moon)).tint(Color.ice).padding(.vertical, 6)
                Text("\(miles < moon ? "\(Int((miles / moon * 100).rounded()))% of the way to the Moon" : String(format: "%.1f trips to the Moon", miles / moon)), or \(String(format: "%.1f", miles / around)) times around the Earth").font(.subheadline).foregroundStyle(Color(hex: 0xc4d3dd))
            }.frame(maxWidth: .infinity, alignment: .leading).padding(16).background { RoundedRectangle(cornerRadius: 16).fill(RadialGradient(colors: [Color(hex: 0x1f5273), .card], center: .topTrailing, startRadius: 0, endRadius: 340)) }.overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color.rule) }
            LazyVGrid(columns: [GridItem(spacing: 8), GridItem()], spacing: 8) {
                fact("Flights", l.count.formatted()); fact("Hours in the air", "~" + Int(known.reduce(0) { $0 + $1.miles / 500 + 0.6 }.rounded()).formatted()); fact("Airports", "\(ports.count)"); fact("Countries", "\(lands.count)")
                if let long = known.first, let short = known.last { leg("Longest", long); leg("Shortest", short) }
            }
            bars("Most used airports", ports.prefix(8).map { ($0.0, "\($0.0) \(Shared.airports[$0.0]?.city ?? "")", $0.1) }) { screen.port = $0; screen.open = nil; screen.detent = Screen.middle }
            bars("Airlines", tally(l.map(\.airline).filter { !$0.isEmpty }).prefix(10).map { ($0.0, $0.0, $0.1) })
            bars("Most flown routes", tally(known.map { [$0.from, $0.to].sorted().joined(separator: " – ") }).prefix(6).map { ($0.0, $0.0, $0.1) })
            VStack(alignment: .leading, spacing: 8) { Text("Countries").font(.subheadline).foregroundStyle(Color.dim); Text(lands.joined(separator: ", ")).fixedSize(horizontal: false, vertical: true) }.frame(maxWidth: .infinity, alignment: .leading).padding(16).modifier(Card())
            Text("Distances are great circle routes between airports, and hours are estimated from them. Countries include connections.\(l.count > known.count ? " \(count(l.count - known.count, "flight")) with a missing airport \(l.count - known.count == 1 ? "isn’t" : "aren’t") counted in the distance." : "")").font(.footnote).foregroundStyle(Color.dim).padding(4)
        }
    }
    private func tally(_ keys: [String]) -> [(String, Int)] { Dictionary(keys.map { ($0, 1) }, uniquingKeysWith: +).sorted { ($1.value, $0.key) < ($0.value, $1.key) }.map { ($0.key, $0.value) } }
    private func fact(_ t: String, _ v: String) -> some View { VStack(alignment: .leading, spacing: 6) { Text(t).font(.subheadline).foregroundStyle(Color.dim); Text(v).font(.system(size: 30, weight: .semibold)).kerning(-0.8) }.frame(maxWidth: .infinity, alignment: .leading).padding(16).modifier(Card()).accessibilityElement(children: .combine) }
    private func leg(_ t: String, _ f: Flight) -> some View {
        VStack(alignment: .leading, spacing: 8) { Text(t).font(.subheadline).foregroundStyle(Color.dim); Leg(from: f.from, to: f.to, size: 19); HStack { Text(screen.distance(f.miles)); Spacer(); Text(f.year) }.font(.footnote).foregroundStyle(Color.dim) }.padding(16).modifier(Card())
    }
    private func bars(_ title: String, _ rows: [(id: String, name: String, n: Int)], tap: ((String) -> Void)? = nil) -> some View {
        let top = Double(max(1, rows.map(\.n).max() ?? 1))
        return VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.subheadline).foregroundStyle(Color.dim).padding(.bottom, 4)
            ForEach(rows, id: \.id) { r in
                let bar = VStack(spacing: 5) {
                    HStack { Text(r.name).lineLimit(1); Spacer(); Text("\(r.n)").foregroundStyle(Color.dim) }
                    GeometryReader { Capsule().fill(LinearGradient(colors: [Color(hex: 0x3f8dbd), .ice], startPoint: .leading, endPoint: .trailing)).frame(width: $0.size.width * Double(r.n) / top) }.frame(height: 5)
                }.frame(minHeight: 40).contentShape(.rect)
                if let tap { Button { tap(r.id) } label: { bar }.buttonStyle(.plain) } else { bar.accessibilityElement(children: .combine) }
            }
        }.padding(16).modifier(Card())
    }
}
