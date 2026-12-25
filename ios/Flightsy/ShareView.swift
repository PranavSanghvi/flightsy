import AVKit
import SwiftUI

/// Share as a video, a picture or a link, like the website's share window.
struct ShareView: View {
    enum Kind: String, CaseIterable { case video = "Video", picture = "Picture", link = "Link" }
    let list: [Flight]
    @Environment(Screen.self) private var screen
    @Environment(\.dismiss) private var dismiss
    @State private var studio = Studio()
    @State private var kind = Kind.video
    @State private var picture: URL?
    @State private var still: UIImage?
    @State private var video: URL?
    @State private var player: AVQueuePlayer?
    @State private var loop: AVPlayerLooper?
    @State private var link: URL?
    @State private var progress: Double?
    @State private var problem = ""
    @State private var copied = false

    static let site: String? = { let s = Bundle.main.object(forInfoDictionaryKey: "FlightsySite") as? String ?? ""; return s.isEmpty ? nil : "https://" + s }()

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Text(title).font(.subheadline).foregroundStyle(Color.dim).multilineTextAlignment(.center)
                Picker("What to share", selection: $kind) { ForEach(Kind.allCases.filter { $0 != .link || Self.site != nil }, id: \.self) { Text($0.rawValue) } }.pickerStyle(.segmented).disabled(progress != nil)
                stage
                Text(say).font(.footnote).foregroundStyle(problem.isEmpty ? Color.dim : .hot).multilineTextAlignment(.center).frame(minHeight: 52, alignment: .top)
                actions
            }
            .padding(.horizontal, 20).padding(.bottom, 12).foregroundStyle(Color.ink).navigationTitle("Share").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task {
            do { let u = try await studio.picture(list, screen.look, km: screen.km); picture = u; still = UIImage(contentsOfFile: u.path) } catch { problem = "The picture did not finish. Close this and try again." }
            if let site = Self.site { link = try? await studio.link(list, site: site) }
        }
        .onChange(of: kind) { problem = ""; copied = false; if kind == .video { player?.play() } else { player?.pause() } }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false; player?.pause(); studio.close() }
    }

    private var stage: some View {
        ZStack {
            StudioView(studio: studio).opacity(0.011).allowsHitTesting(false).accessibilityHidden(true)
            RoundedRectangle(cornerRadius: 18).fill(Color(hex: 0x05070a))
            if let still { Image(uiImage: still).resizable().scaledToFit().accessibilityLabel("Preview") } else if problem.isEmpty { ProgressView() }
            if kind == .video, let player { VideoPlayer(player: player) }
            if let progress { VStack { Spacer(); ProgressView(value: progress).tint(Color.ice).padding(20) } }
        }.aspectRatio(9 / 16, contentMode: .fit).clipShape(.rect(cornerRadius: 18)).frame(maxHeight: .infinity)
    }

    @ViewBuilder private var actions: some View {
        switch kind {
        case .video:
            if let video { ShareLink(item: video) { wide("Share video") } }
            else { Button { film() } label: { wide(progress == nil ? "Make video" : "Making your video") }.disabled(progress != nil || still == nil).opacity(progress != nil || still == nil ? 0.5 : 1) }
        case .picture: if let picture, still != nil { ShareLink(item: picture) { wide("Share picture") } }
        case .link: if let link {
            HStack(spacing: 10) {
                Button { UIPasteboard.general.url = link; copied = true } label: { Text(copied ? "Copied" : "Copy").font(.body.weight(.semibold)).frame(maxWidth: .infinity).frame(height: 50).background(Color.lift, in: .capsule) }
                ShareLink(item: link) { wide("Share link") }
            }
        }
        }
    }
    private func wide(_ s: String) -> some View { Text(s).font(.body.weight(.semibold)).foregroundStyle(Color(hex: 0x0a0b0d)).frame(maxWidth: .infinity).frame(height: 50).background(Color.ink, in: .capsule) }

    private var title: String {
        let miles = screen.distance(list.reduce(0) { $0 + $1.miles })
        if list.count == 1, let f = list.first { return "\(f.a?.city ?? f.from) to \(f.b?.city ?? f.to), \(miles)" }
        let years = list.map(\.year).sorted(), a = years.first ?? "", b = years.last ?? ""
        return "\(screen.port.map { $0 + ", " } ?? "")\(a == b ? a : "\(a) to \(b)"): \(count(list.count, "flight")), \(miles)"
    }
    private var say: String {
        if !problem.isEmpty { return problem }
        return switch kind {
        case .video: progress != nil ? "Keep Flightsy open until it is done." : video != nil ? "Made for stories, chats and texts." : "A tall time lapse for Instagram, Snapchat, WhatsApp or Messages."
        case .picture: "A tall picture for stories and chats."
        case .link: "Opens a globe people can spin. It shows routes, dates and airlines, not flight numbers or notes. Anyone with the link can see it, and it can’t be taken back."
        }
    }

    private func film() {
        progress = 0; problem = ""; UIApplication.shared.isIdleTimerDisabled = true
        Task {
            defer { progress = nil; UIApplication.shared.isIdleTimerDisabled = false }
            do {
                let u = try await studio.video(list, screen.look, km: screen.km) { progress = $0 }
                let p = AVQueuePlayer(); p.isMuted = true; loop = AVPlayerLooper(player: p, templateItem: AVPlayerItem(url: u)); player = p; video = u; p.play()
            } catch { problem = "The video did not finish. Try again, or share the picture." }
        }
    }
}
