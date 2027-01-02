import SwiftUI
import UniformTypeIdentifiers

/// The sheet: flights or stats, with years on top.
struct PanelView: View {
    let cloud: Cloud?
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    @State private var picking = false
    @FocusState private var searching: Bool

    var body: some View {
        @Bindable var screen = screen
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Picker("View", selection: $screen.tab) { ForEach(Screen.Tab.allCases, id: \.self) { Text($0.rawValue) } }.pickerStyle(.segmented).frame(maxWidth: 190)
                Spacer()
                Button { screen.page = .account } label: { Image(systemName: log.signedIn ? "person.crop.circle.fill" : "person.crop.circle").font(.title2).foregroundStyle(log.signedIn ? Color.ice : .ink).frame(width: 44, height: 44).overlay(alignment: .topTrailing) { if attention { Circle().fill(Color.hot).frame(width: 9, height: 9).padding(6) } } }.accessibilityLabel("Account and data")
                Button { screen.page = .add(Flight(date: Day.today)) } label: { Image(systemName: "plus").font(.body.weight(.bold)).foregroundStyle(Color(hex: 0x0a0b0d)).frame(width: 44, height: 44).background(Color.ink, in: .circle) }.accessibilityLabel("Add flight")
            }.padding(.horizontal, 16).padding(.top, 22).padding(.bottom, 8)
            ScrollViewReader { list in ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    if !log.flights.isEmpty { YearsView(); if screen.tab == .flights { search }; note }
                    if screen.tab == .flights { FlightsView(importing: { picking = true }) } else { StatsView() }
                }.padding(.horizontal, 16).padding(.bottom, 40)
            }.scrollDismissesKeyboard(.interactively).refreshable { await log.refreshAndWait() }.opacity(screen.detent == Screen.low ? 0 : 1)
                .onChange(of: screen.open) { _, id in
                    searching = false; guard let id else { return }
                    Task { try? await Task.sleep(for: .milliseconds(400)); if screen.open == id { withAnimation(.snappy) { list.scrollTo(id, anchor: .center) } } } // once the card and sheet have settled, so its buttons show
                }
            }
        }
        .foregroundStyle(Color.ink).monospacedDigit()
        .overlay(alignment: .bottom) { toast }
        .onChange(of: searching) { _, on in if on { screen.detent = Screen.high } }
        .onChange(of: screen.tab) { if screen.detent == Screen.low { screen.detent = Screen.middle } }
        .sheet(item: $screen.page) { p in
            switch p {
            case .add(let f): FlightForm(start: f, editing: false)
            case .edit(let f): FlightForm(start: f, editing: true)
            case .share(let list): ShareView(list: list)
            case .account: AccountView(cloud: cloud) { screen.page = nil; Task { try? await Task.sleep(for: .milliseconds(500)); picking = true } }
            }
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.commaSeparatedText, .plainText]) { r in if case .success(let u) = r { read(u) } }
        .onOpenURL { if $0.isFileURL { screen.page = nil; read($0) } }
    }
    private var attention: Bool { switch log.sync { case .waiting, .expired: true; default: false } }

    private func read(_ url: URL) {
        do { screen.say(try log.read(file: url)) } catch { screen.say((error as? LocalizedError)?.errorDescription ?? "That file could not be read.") }
        if url.path.contains("/Inbox/") { try? FileManager.default.removeItem(at: url) } // a copy iOS made when another app shared the file
    }

    private var search: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.dim)
            TextField("City, code, airline or flight", text: Bindable(screen).query).focused($searching).autocorrectionDisabled().submitLabel(.search)
            if !screen.query.isEmpty { Button { screen.query = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Color.dim).frame(width: 32, height: 44) }.accessibilityLabel("Clear search") }
        }.padding(.horizontal, 14).frame(height: 46).background(Color.card, in: .rect(cornerRadius: 14))
    }

    @ViewBuilder private var note: some View {
        let todo = log.flights.filter { $0.check && $0.flown }.count
        if let p = screen.port { row("\(p), \(Shared.airports[p]?.name ?? p)", "Clear") { screen.port = nil } }
        else if log.demo { row("These are sample flights", "Start my own") { log.leaveSample() } }
        else if screen.toCheck { row("Showing \(todo) to check", "Show all") { screen.toCheck = false } }
        else if todo > 0, screen.tab == .flights { row("\(todo) \(todo == 1 ? "flight needs" : "flights need") a quick check", "Review") { screen.year = nil; screen.toCheck = true } }
    }
    private func row(_ text: String, _ button: String, _ act: @escaping () -> Void) -> some View {
        HStack { Text(text).font(.subheadline).lineLimit(2); Spacer(); Button(button, action: act).font(.subheadline.weight(.semibold)).foregroundStyle(Color.ice).frame(minHeight: 44) }.padding(.horizontal, 14).modifier(Card())
    }

    @ViewBuilder private var toast: some View {
        if let t = screen.toast {
            HStack(spacing: 14) {
                Text(t.text).font(.subheadline.weight(.medium)); if let a = t.action { Button(a) { screen.toast = nil; t.act?() }.font(.subheadline.bold()).frame(minHeight: 32) }
            }
            .foregroundStyle(Color(hex: 0x0a0b0d)).padding(.horizontal, 18).padding(.vertical, 12).background(Color.ink, in: .rect(cornerRadius: 22)).padding(.horizontal, 16).padding(.bottom, 12)
            .transition(.move(edge: .bottom).combined(with: .opacity)).id(t.id)
            .task { AccessibilityNotification.Announcement(t.text).post(); try? await Task.sleep(for: .seconds(t.action == nil && t.text.count < 80 ? 4 : 8)); if screen.toast == t { withAnimation { screen.toast = nil } } }
        }
    }
}

/// A bar for each year; the tallest is the most flown.
struct YearsView: View {
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    var body: some View {
        let sums = Dictionary(grouping: log.flights, by: \.year).mapValues { l in (past: l.filter(\.flown).reduce(0) { $0 + $1.miles }, all: l.reduce(0) { $0 + $1.miles }) }, most = max(1, sums.values.map(\.all).max() ?? 1)
        ScrollView(.horizontal) {
            HStack(spacing: 2) {
                bar(nil, "All", 1, false)
                ForEach(sums.keys.sorted(by: >), id: \.self) { y in let s = sums[y]!; bar(y, y, (s.past > 0 ? s.past : s.all) / most, s.past == 0).accessibilityLabel("\(y), \(screen.distance(s.past > 0 ? s.past : s.all))") }
            }
        }.scrollIndicators(.hidden)
    }
    private func bar(_ y: String?, _ text: String, _ part: Double, _ ahead: Bool) -> some View {
        let on = screen.year == y
        return Button { screen.year = y } label: {
            VStack(spacing: 6) {
                Spacer(minLength: 0)
                RoundedRectangle(cornerRadius: 5).fill(ahead ? .clear : on ? Color.ice : Color(hex: 0x3a424b)).overlay { if ahead { RoundedRectangle(cornerRadius: 5).strokeBorder(on ? Color.ice : .dim, style: .init(lineWidth: 1, dash: [3, 3])) } }.frame(width: 24, height: 4 + part * 40)
                Text(text).font(.footnote).foregroundStyle(on ? Color.ink : .dim)
            }.frame(width: 50, height: 76).padding(.bottom, 6).background(on ? Color.lift : .clear, in: .rect(cornerRadius: 12)).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }
}

struct FlightsView: View {
    let importing: () -> Void
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    var body: some View {
        let q = Shared.fold(screen.query.trimmingCharacters(in: .whitespaces)), list: [Flight] = screen.shown(log.flights).filter { q.isEmpty || words($0).contains(q) }.reversed()
        let next = list.filter { !$0.flown }, past = list.filter(\.flown), years = Dictionary(grouping: past, by: \.year)
        if list.isEmpty { empty } else {
            if !next.isEmpty { group("Upcoming", next) }
            ForEach(years.keys.sorted(by: >), id: \.self) { group($0, years[$0]!) }
        }
    }
    private func words(_ f: Flight) -> String {
        Shared.fold([f.from, f.to, f.a?.city, f.b?.city, f.a.flatMap { Self.region($0.country) }, f.b.flatMap { Self.region($0.country) }, f.airline, f.operator, f.number, f.date, f.note].compactMap { $0 }.joined(separator: " "))
    }
    static func region(_ code: String) -> String? { Locale(identifier: "en_US").localizedString(forRegionCode: code) }

    @ViewBuilder private func group(_ title: String, _ list: [Flight]) -> some View {
        HStack(alignment: .firstTextBaseline) { Text(title).font(.headline); Spacer(); Text("\(count(list.count, "flight")), \(screen.distance(list.reduce(0) { $0 + $1.miles }))").font(.subheadline).foregroundStyle(Color.dim) }
            .padding(.horizontal, 4).padding(.top, 14).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
        ForEach(list) { FlightCard(flight: $0) }
    }
    @ViewBuilder private var empty: some View {
        if log.flights.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                Text("No flights yet. Add your first one, or bring your history with you.").foregroundStyle(Color.dim)
                Button("Add a flight") { screen.page = .add(Flight(date: Day.today)) }.buttonStyle(Pill(main: true))
                HStack { Button("Import a file", action: importing).buttonStyle(Pill()); Button("See a sample") { log.showSample() }.buttonStyle(Pill()) }
                Text(Self.flighty).font(.footnote).foregroundStyle(Color.dim)
                if log.accounts, !log.signedIn { Button("Already use the website? Sign in") { screen.page = .account }.font(.subheadline.weight(.semibold)).foregroundStyle(Color.ice).frame(minHeight: 44) }
            }.padding(.top, 16).padding(.horizontal, 4)
        } else { Text("No flights match. Clear the search or pick another year.").foregroundStyle(Color.dim).padding(.top, 24).padding(.horizontal, 4) }
    }
    static let flighty = "Use Flighty? In its settings, open Account Data, choose Export Your Flights, then share the file to Flightsy or import it here."
}

struct FlightCard: View {
    let flight: Flight
    @Environment(Log.self) private var log
    @Environment(Screen.self) private var screen
    var body: some View {
        let f = flight, open = screen.open == f.id
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.snappy) { screen.open = open ? nil : f.id } } label: {
                VStack(spacing: 5) {
                    Leg(from: f.from, to: f.to, color: open ? .hot : f.flown ? .ice : .ink)
                    HStack { Text(f.a?.city ?? "Unknown"); Spacer(); Text(f.b?.city ?? "Unknown") }.font(.subheadline).foregroundStyle(Color.dim).lineLimit(1)
                    HStack(spacing: 10) { AirlineMark(flight: f); Text("\(Day.short(f.date)), \(f.title)").lineLimit(1); Spacer(); if f.miles > 0 { Text(screen.distance(f.miles)) } }.font(.subheadline).padding(.top, 6)
                }.padding(14).contentShape(.rect)
            }.buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
            if open {
                VStack(alignment: .leading, spacing: 12) {
                    Text([Day.long(f.date), f.time.isEmpty ? "" : "Scheduled \(f.time.replacing("-", with: " to ", maxReplacements: 1)) local", f.operator.isEmpty ? "" : "Operated by \(f.operator)", f.note].filter { !$0.isEmpty }.joined(separator: "\n")).font(.subheadline).foregroundStyle(Color.dim).textSelection(.enabled)
                    if !log.demo {
                        if f.check, f.flown { Text("This one is marked for checking. Did you take it?").font(.subheadline) }
                        HStack {
                            if f.check, f.flown { Button("I took it") { var g = f; g.check = false; if log.put([g]) { screen.say("Marked as flown") } }.buttonStyle(Pill(main: true)) }
                            Button("Edit") { screen.page = .edit(f) }.buttonStyle(Pill())
                            Button("Delete") { withAnimation { screen.open = nil; log.remove(f) }; screen.say("Flight deleted", action: "Undo") { log.put([f]) } }.buttonStyle(Pill())
                        }
                    }
                }.padding([.horizontal, .bottom], 14)
            }
        }.modifier(Card(edge: open ? .hot : .rule))
    }
}
