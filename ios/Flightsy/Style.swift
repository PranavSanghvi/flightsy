import SwiftUI

extension Color {
    init(hex: Int) { self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
    init?(css: Substring) { guard let n = Int(css.dropFirst(), radix: 16) else { return nil }; self.init(hex: css.count == 4 ? (n >> 8) * 0x110000 + (n >> 4 & 15) * 0x1100 + (n & 15) * 0x11 : n) }
    // The website's colors (web/app.css).
    static let ink = Color(hex: 0xf7f9fa), dim = Color(hex: 0xa0a8b0), card = Color(hex: 0x15181c), lift = Color(hex: 0x22262c), rule = Color.white.opacity(0.11)
    static let ice = Color(hex: 0x8fd3ff), hot = Color(hex: 0xff5f7e), panel = Color(hex: 0x0c0e11)
}

struct Card: ViewModifier {
    var edge = Color.rule
    func body(content: Content) -> some View { content.background(Color.card, in: .rect(cornerRadius: 16)).overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(edge) } }
}

struct Pill: ButtonStyle {
    var main = false
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.subheadline.weight(.semibold)).padding(.horizontal, 16).frame(minHeight: 44).foregroundStyle(main ? Color(hex: 0x0a0b0d) : .ink)
            .background(main ? Color.ink : .lift, in: .capsule).opacity(c.isPressed ? 0.7 : 1)
    }
}

/// Glass over the globe: the system's own on iOS 26, a blur before that.
struct Glass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.glassEffect(.regular.interactive(), in: .capsule) }
        else { content.background(.ultraThinMaterial, in: .capsule).overlay { Capsule().strokeBorder(Color.rule) } }
    }
}

/// The airline's logo, its code on its color, or a small plane.
struct AirlineMark: View {
    let flight: Flight
    var body: some View {
        let code = Shared.carrier(flight), livery = code.flatMap { Shared.liveries[$0] }?.split(separator: " ")
        Group {
            if let code, livery == nil, let logo = Self.logo(code) { Image(uiImage: logo).resizable().scaledToFit().padding(4).frame(width: 32, height: 32).background(.white) }
            else if let code, let livery { Text(code).font(.caption.bold()).foregroundStyle(livery.count > 1 ? Color(css: livery[1]) ?? .white : .white).frame(width: 32, height: 32).background(Color(css: livery[0]) ?? .lift) }
            else { Image(systemName: "airplane").font(.caption).foregroundStyle(Color.dim).frame(width: 32, height: 32).background(Color.lift) }
        }.clipShape(.rect(cornerRadius: 9)).accessibilityHidden(true)
    }
    private static let cache = NSCache<NSString, UIImage>()
    private static func logo(_ code: String) -> UIImage? {
        if let i = cache.object(forKey: code as NSString) { return i }
        guard let i = UIImage(contentsOfFile: Shared.file("logos/\(code).png").path) else { return nil }
        cache.setObject(i, forKey: code as NSString); return i
    }
}

/// JFK ——✈—— LHR
struct Leg: View {
    let from, to: String; var color = Color.ice; var size = 24.0
    var body: some View {
        HStack(spacing: 12) {
            Text(from.isEmpty ? "?" : from)
            Rectangle().fill(Color.dim.opacity(0.45)).frame(height: 1).overlay { Image(systemName: "airplane").font(.system(size: size * 0.55)).foregroundStyle(color).padding(.horizontal, 6).background(Color.card) }
            Text(to.isEmpty ? "?" : to)
        }.font(.system(size: size, weight: .semibold)).kerning(-0.3).accessibilityElement(children: .ignore).accessibilityLabel("\(from) to \(to)")
    }
}
