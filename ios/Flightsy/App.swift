import SwiftUI

@main struct FlightsyApp: App {
    @State private var log: Log
    @State private var screen = Screen()
    private let cloud: Cloud?

    init() {
        var url = Shared.config["supabaseUrl"], key = Shared.config["supabaseKey"]
        #if DEBUG // the tests point the app at a stand-in server
        let e = ProcessInfo.processInfo.environment; if let u = e["FLIGHTSY_URL"] { url = u; key = "test" }
        #endif
        cloud = Cloud(url: url, key: key); _log = State(initialValue: Log(cloud: cloud))
    }
    var body: some Scene {
        WindowGroup { MainView(cloud: cloud).environment(log).environment(screen).preferredColorScheme(.dark).tint(Color.ice) }
    }
}

struct MainView: View {
    let cloud: Cloud?
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    @Environment(\.scenePhase) private var phase
    @State private var globe = Globe()

    var body: some View {
        @Bindable var screen = screen
        GeometryReader { g in
            let full = g.size.height + g.safeAreaInsets.top + g.safeAreaInsets.bottom, sheet = screen.detent == Screen.low ? 96 + g.safeAreaInsets.bottom : full * 0.5
            let top = g.safeAreaInsets.top + 84, bottom = full - sheet - 64
            ZStack(alignment: .top) {
                GlobeView(globe: globe, content: content(CGRect(x: 0, y: top, width: g.size.width, height: max(120, bottom - top)))).ignoresSafeArea()
                header.padding(.leading, 20).padding(.trailing, 68).padding(.top, 4)
                if !log.flights.isEmpty {
                    Button { share() } label: { Image(systemName: "square.and.arrow.up").font(.body.weight(.semibold)).frame(width: 44, height: 44) }.modifier(Glass()).foregroundStyle(Color.ink).accessibilityLabel("Share")
                        .frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, 16).padding(.top, 8).opacity(screen.replaying == nil ? 1 : 0)
                }
                tools.padding(.horizontal, 16).frame(maxHeight: .infinity, alignment: .bottom).padding(.bottom, sheet - g.safeAreaInsets.bottom + 10).opacity(screen.detent == Screen.high ? 0 : 1)
            }
        }
        .background(Color(hex: 0x08090b)).ignoresSafeArea(.keyboard)
        .sheet(isPresented: .constant(true)) {
            PanelView(cloud: cloud)
                .presentationDetents([Screen.low, Screen.middle, Screen.high], selection: $screen.detent)
                .presentationBackgroundInteraction(.enabled(upThrough: Screen.middle)).presentationDragIndicator(.visible)
                .presentationBackground(Color.panel).presentationCornerRadius(28).interactiveDismissDisabled()
        }
        .onAppear {
            globe.tapped = { screen.port = $0; screen.open = nil }
            globe.replaying = { f, miles in screen.replaying = f; screen.replayed = miles; if f == nil, screen.detent == Screen.low { screen.detent = Screen.middle } }
            log.refresh(); globe.arrive()
        }
        .onChange(of: log.arrivals) { screen.reset(); arrive() }
        .onChange(of: screen.year) { screen.open = nil; screen.port = nil; arrive() }
        .onChange(of: screen.open) { _, id in globe.stopReplay(); if let f = log.flights.first(where: { $0.id == id }), f.miles > 0 { globe.fit([f]); if screen.detent == Screen.high { screen.detent = Screen.middle } } }
        .onChange(of: phase) { _, p in if p == .active { log.refresh(); globe.wake() } }
    }
    /// Waits for the globe to have the new flights before it turns to them.
    private func arrive() { Task { try? await Task.sleep(for: .milliseconds(60)); globe.arrive() } }

    private func content(_ free: CGRect) -> GlobeContent {
        GlobeContent(flights: screen.shown(log.flights), chosen: log.flights.first { $0.id == screen.open }, port: screen.port, look: screen.look, free: free, hidden: screen.detent == Screen.high || screen.sharing || phase == .background)
    }

    private var header: some View {
        let past = log.flights.filter { screen.inYear($0) && $0.flown }, ports = Set(past.flatMap { [$0.a, $0.b] }.compactMap { $0 }), miles = past.reduce(0) { $0 + $1.miles }
        return VStack(alignment: .leading, spacing: 0) {
            if let f = screen.replaying {
                Text(screen.number(screen.replayed)).font(.system(size: 42, weight: .semibold)).kerning(-1.4) + Text(screen.km ? " km" : " mi").font(.title3.weight(.medium)).foregroundStyle(Color.dim)
                Text("\(f.a?.city ?? f.from) to \(f.b?.city ?? f.to), \(Day.medium(f.date))").font(.subheadline.weight(.medium)).foregroundStyle(Color.dim)
            } else {
                Text(screen.number(miles)).font(.system(size: 42, weight: .semibold)).kerning(-1.4) + Text(screen.km ? " km" : " mi").font(.title3.weight(.medium)).foregroundStyle(Color.dim)
                Text(past.isEmpty ? (log.flights.isEmpty ? "Your map is ready for its first flight" : "Nothing flown in this view")
                     : "\(count(past.count, "flight")), \(count(ports.count, "airport")), \(countries(Set(ports.map(\.country)).count))").font(.subheadline.weight(.medium)).foregroundStyle(Color.dim)
            }
        }
        .monospacedDigit().contentTransition(.numericText()).animation(.smooth, value: miles).lineLimit(1).minimumScaleFactor(0.7)
        .shadow(color: .black, radius: 8).frame(maxWidth: .infinity, alignment: .leading).allowsHitTesting(false).accessibilityElement(children: .combine)
    }
    private func countries(_ n: Int) -> String { "\(n) \(n == 1 ? "country" : "countries")" }

    private var tools: some View {
        HStack {
            Button { replay() } label: { Label(screen.replaying == nil ? "Replay" : "Stop", systemImage: screen.replaying == nil ? "play.fill" : "stop.fill").font(.subheadline.weight(.semibold)).padding(.horizontal, 16).frame(height: 44) }.modifier(Glass())
            Spacer()
            Menu {
                Picker("Globe", selection: Bindable(screen).look) { ForEach(Look.allCases, id: \.self) { Text($0.rawValue) } }
                Button("Fit all routes", systemImage: "arrow.up.left.and.arrow.down.right") { globe.fit() }
            } label: { Image(systemName: "globe").font(.body.weight(.semibold)).frame(width: 44, height: 44) }.modifier(Glass()).accessibilityLabel("Globe style")
        }.foregroundStyle(Color.ink)
    }
    private func share() {
        let one = log.flights.first { $0.id == screen.open }, list = (one.map { [$0] } ?? screen.shown(log.flights)).filter { $0.flown && $0.miles > 0 }
        guard !list.isEmpty else { return screen.say(one == nil ? "No flown routes to share here." : "Upcoming flights stay private. Pick one you have taken.") }
        globe.stopReplay(); screen.page = .share(list)
    }
    private func replay() {
        if screen.replaying != nil { globe.stopReplay(); globe.fit(); return }
        let list = screen.shown(log.flights).filter { $0.flown && $0.miles > 0 }; guard !list.isEmpty else { return screen.say("No flown routes to replay here.") }
        screen.open = nil; screen.detent = Screen.low; Task { try? await Task.sleep(for: .milliseconds(350)); globe.replay(list) }
    }
}
