import MetalKit
import SwiftUI

enum Look: String, CaseIterable { case live = "Live", night = "Night", dots = "Dots", flat = "Flat" }

/// What the globe shows. The screen fills this in whenever something changes.
struct GlobeContent: Equatable {
    var flights: [Flight] = []
    var chosen: Flight?
    var port: String?
    var look = Look.live
    var free = CGRect.zero // the part of the screen the list leaves clear
    var hidden = false
}

struct GlobeView: UIViewRepresentable {
    let globe: Globe, content: GlobeContent
    func makeUIView(context: Context) -> MTKView { globe.view }
    func updateUIView(_ v: MTKView, context: Context) { globe.show(content) }
}

@MainActor final class Globe: NSObject, MTKViewDelegate, UIGestureRecognizerDelegate {
    struct Camera { var lon = -150.0, lat = 10.0, k = 0.55 }
    private struct Route { let points: [(v: SIMD3<Double>, up: Double)]; let a, b: SIMD3<Double>; let far, top, phase: Double }
    private struct Line { let route: Route; var n = 0, past = false }
    private struct Mark { var at, way: SIMD2<Float>; var color: SIMD4<Float>; var kind: SIMD2<Float> }
    private struct Scene { var C, V: SIMD2<Float>; var R, K, T, D: Float; var S: SIMD4<Float>; var size: SIMD2<Float>; var M, pad: Int32 }
    private typealias Point = (x: Double, y: Double)

    let view = MTKView(frame: .zero, device: MTLCreateSystemDefaultDevice())
    var tapped: (String?) -> Void = { _ in }
    var replaying: (Flight?, Double) -> Void = { _, _ in } // the flight in the air now and the miles before it; nil at the end

    private var content = GlobeContent(), camera = Camera(), lines: [Line] = [], counts: [String: Int] = [:]
    private var routes: [String: Route] = [:], ports: [String: SIMD3<Double>] = [:], spots: [(code: String, x: Double, y: Double, r: Double, on: Bool)] = []
    private var queue: MTLCommandQueue!, earth, glow, solid: MTLRenderPipelineState!, textures: [MTLTexture] = []
    private var world: World?, visited: Set<Int> = [], placed = false
    private var labels: [UILabel] = [], widths: [String: CGSize] = [:], plane = CAShapeLayer()
    private var now = 0.0, born = 0.0, touched = 0.0, calm = 0.0, sway = 0.0, moving = 0.0
    private var flight: (from: Camera, to: Camera, start: Double, length: Double)?
    private var fling = CGPoint.zero
    private var tour: (list: [Flight], i: Int, t: Double, miles: Double, last: Double)?
    private var flat: Bool { content.look == .flat }
    private var still: Bool { UIAccessibility.isReduceMotionEnabled }
    private var clock: Double { CACurrentMediaTime() }

    static let ice = SIMD3<Float>(143, 211, 255) / 255, hot = SIMD3<Float>(255, 95, 126) / 255, white = SIMD3<Float>(240, 246, 250) / 255

    override init() {
        super.init()
        view.delegate = self; view.colorPixelFormat = .bgra8Unorm; view.clearColor = MTLClearColor(red: 0.031, green: 0.035, blue: 0.043, alpha: 1)
        view.presentsWithTransaction = true // keeps the labels exactly on their airports
        view.isMultipleTouchEnabled = true; view.preferredFramesPerSecond = 60; view.backgroundColor = .black
        view.isAccessibilityElement = true; view.accessibilityLabel = "Globe with your flights"; view.accessibilityHint = "Drag to turn, pinch to zoom"
        plane.path = Self.planeShape; plane.fillColor = UIColor.white.cgColor; plane.shadowColor = UIColor(red: 1, green: 0.37, blue: 0.49, alpha: 1).cgColor
        plane.shadowRadius = 8; plane.shadowOpacity = 1; plane.shadowOffset = .zero; plane.isHidden = true; view.layer.addSublayer(plane)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(panned)), pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched))
        pan.delegate = self; pinch.delegate = self; view.addGestureRecognizer(pan); view.addGestureRecognizer(pinch)
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tap)))
        setUp(); touched = clock; born = clock
    }

    private func setUp() {
        guard let device = view.device, let source = try? String(contentsOf: Shared.file("Earth.metal.txt"), encoding: .utf8) else { return }
        let lib: MTLLibrary
        do { lib = try device.makeLibrary(source: source, options: nil) } catch { assertionFailure("\(error)"); return }
        queue = device.makeCommandQueue()
        func pipe(_ v: String, _ f: String, _ from: MTLBlendFactor? = nil) -> MTLRenderPipelineState? {
            let d = MTLRenderPipelineDescriptor(); d.vertexFunction = lib.makeFunction(name: v); d.fragmentFunction = lib.makeFunction(name: f)
            let c = d.colorAttachments[0]!; c.pixelFormat = view.colorPixelFormat
            if let from { c.isBlendingEnabled = true; c.sourceRGBBlendFactor = .one; c.destinationRGBBlendFactor = from; c.sourceAlphaBlendFactor = .one; c.destinationAlphaBlendFactor = .one }
            return try? device.makeRenderPipelineState(descriptor: d)
        }
        earth = pipe("earthVertex", "earthFragment"); glow = pipe("markVertex", "markFragment", .one); solid = pipe("markVertex", "markFragment", .oneMinusSourceAlpha)
        let loader = MTKTextureLoader(device: device), options: [MTKTextureLoader.Option: Any] = [.SRGB: false, .generateMipmaps: true]
        Task {
            guard let night = try? await loader.newTexture(URL: Shared.file("night.jpg"), options: options), let day = try? await loader.newTexture(URL: Shared.file("day.jpg"), options: options) else { return }
            world = await Task.detached { World.load() }.value
            guard let mask = await paint(visited) else { return }
            textures = [night, day, mask]; mark(); wake()
        }
    }

    private func paint(_ visited: Set<Int>) async -> MTLTexture? {
        guard let world, let device = view.device else { return nil }
        let m = await Task.detached { world.mask(visited: visited) }.value
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: m.width, height: m.height, mipmapped: true); d.usage = .shaderRead
        guard let t = device.makeTexture(descriptor: d), let b = queue.makeCommandBuffer(), let e = b.makeBlitCommandEncoder() else { return nil }
        m.bytes.withUnsafeBytes { t.replace(region: MTLRegionMake2D(0, 0, m.width, m.height), mipmapLevel: 0, withBytes: $0.baseAddress!, bytesPerRow: m.width * 4) }
        e.generateMipmaps(for: t); e.endEncoding(); b.commit(); return t
    }

    /// Colors in the countries that have been flown to.
    private func mark() {
        guard let world, !textures.isEmpty else { return }
        let been = Set(content.flights.filter(\.flown).flatMap { [$0.a, $0.b] }.compactMap { $0 })
        Task {
            let next = await Task.detached { Set(been.compactMap { world.country(at: CGPoint(x: $0.lon, y: $0.lat)) }) }.value
            guard next != visited else { return }
            visited = next; if let t = await paint(next), visited == next { textures[2] = t; wake() }
        }
    }

    // MARK: what is shown

    func show(_ c: GlobeContent) {
        guard c != content else { return }
        let old = content; content = c
        if c.flights != old.flights {
            var m: [String: Line] = [:]; counts = [:]
            for f in c.flights { guard let a = f.a, let b = f.b else { continue }
                let k = [f.from, f.to].sorted().joined(), past = f.flown
                m[k, default: Line(route: route(a, b))].n += 1; if past { m[k]!.past = true }
            }
            for f in c.flights { for p in [f.a, f.b] { if let p { counts[p.code, default: 0] += 1; ports[p.code] = p.vec } } }
            lines = m.sorted { ($0.value.n, $0.key) < ($1.value.n, $1.key) }.map(\.value); mark()
        }
        if let f = c.chosen { for p in [f.a, f.b] { if let p { ports[p.code] = p.vec } } }
        if c.look != old.look, placed, flat || camera.k > 7 { stopReplay(); fit() }
        view.isPaused = c.hidden; if !c.hidden { wake() }
    }

    private func route(_ a: Airport, _ b: Airport) -> Route {
        if let r = routes[a.code + b.code] { return r }
        let far = angle(a.vec, b.vec), top = min(0.42, 0.02 + far * 0.2), k = Array((a.code + b.code).utf8).map(Int.init)
        let r = Route(points: (0...48).map { let t = Double($0) / 48; return (between(a.vec, b.vec, t), top * sin(.pi * t)) }, a: a.vec, b: b.vec, far: far, top: top,
                      phase: Double((k[0] * 7 + k[4] * 13 + k[2] * 3) % 17) / 17)
        routes[a.code + b.code] = r; return r
    }

    func wake() { touched = clock; if !content.hidden { view.isPaused = false } }

    // MARK: camera

    /// How many points one Earth radius takes up; on the flat map, one unit of the projection.
    private var radius: Double { (flat ? max(content.free.width / 5.4, content.free.height * 0.4) : min(content.free.width * 0.47, content.free.height * 0.487)) * camera.k }

    /// Turns and zooms so the flights fit; with none, a quiet view of the Atlantic.
    func fit(_ list: [Flight]? = nil, seconds: Double = 1.3) {
        let at = Set((list ?? content.flights).flatMap { [$0.a, $0.b] }.compactMap { $0 }).map(\.vec)
        guard !at.isEmpty else { return fly(to: Camera(lon: -40, lat: 24, k: 1), seconds) }
        let c = lonLat(at.reduce(.zero, +)), far = at.map { angle($0, unit(c.lon, c.lat)) }.max()!
        fly(to: Camera(lon: c.lon, lat: max(-55, min(list == nil ? 38 : 60, c.lat)), k: flat && far > 1 ? 1 : max(1, min(4.2, 0.72 / sin(min(1.5, max(0.05, far)))))), seconds)
    }
    func arrive() { born = clock; stopReplay(); fit(seconds: 2.2) }

    private func fly(to: Camera, _ seconds: Double) {
        bake(); fling = .zero; wake()
        if still { camera = to; flight = nil } else { flight = (camera, to, clock, seconds) }
    }
    /// While nobody is touching it the globe sways gently; this folds the sway into the real view.
    private func bake() { camera.lon += sway; sway = 0; calm = clock + 2.5 }

    private func turn(_ dx: Double, _ dy: Double) {
        let d = 180 / .pi / max(1, radius); bake()
        camera.lon = (camera.lon - dx * d + 540).truncatingRemainder(dividingBy: 360) - 180; camera.lat = max(-85, min(85, camera.lat + dy * d)); wake()
    }
    private func halt() { if tour != nil { stopReplay() }; flight = nil }

    @objc private func panned(_ g: UIPanGestureRecognizer) {
        switch g.state {
        case .began: halt(); fling = .zero; fallthrough
        case .changed: let t = g.translation(in: view); g.setTranslation(.zero, in: view); turn(t.x, t.y); moving = clock
        case .ended: let v = g.velocity(in: view); if !still { fling = CGPoint(x: v.x / 60, y: v.y / 60) }
        default: break
        }
    }
    @objc private func pinched(_ g: UIPinchGestureRecognizer) {
        if g.state == .began { halt() }
        camera.k = max(0.7, min(12, camera.k * g.scale)); g.scale = 1; bake(); wake(); moving = clock
    }
    @objc private func tap(_ g: UITapGestureRecognizer) {
        wake(); if tour != nil { stopReplay(); return }
        let p = g.location(in: view), near = spots.map { (hypot($0.x - p.x, $0.y - p.y), $0.code) }.filter { $0.0 < 26 }.min { $0.0 < $1.0 }?.1
        tapped(near == content.port ? nil : near)
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    // MARK: replay

    func replay(_ list: [Flight]) {
        guard let f = list.first else { return }
        bake(); flight = nil; fling = .zero; tour = (list, 0, 0, 0, clock); wake(); replaying(f, 0)
    }
    func stopReplay() { guard tour != nil else { return }; tour = nil; bake(); replaying(nil, 0) }

    private func step(_ dt: Double) {
        guard var t = tour, let a = t.list[t.i].a, let b = t.list[t.i].b else { return }
        wake(); let miles = t.list[t.i].miles; t.t += still ? dt / 0.7 : dt / (0.35 + min(1.3, miles * 0.0002))
        if still { let m = lonLat(between(a.vec, b.vec, 0.5)); camera.lon = m.lon; camera.lat = m.lat }
        else {
            let g = lonLat(between(unit(camera.lon, camera.lat), between(a.vec, b.vec, min(1, t.t)), 1 - exp(-dt / 0.26))); camera.lon = g.lon; camera.lat = g.lat
            if !flat { camera.k += (max(1.05, min(3, 1.5 / sqrt(max(0.2, miles / 2400)))) - camera.k) * (1 - exp(-dt / 0.9)) }
        }
        if t.t < 1 { tour = t; return }
        t.miles += miles; t.i += 1; t.t = 0
        if t.i < t.list.count { tour = t; replaying(t.list[t.i], t.miles) } else { stopReplay(); fit() }
    }

    // MARK: drawing

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) { wake() }

    func draw(in view: MTKView) {
        let t = clock, dt = min(0.06, t - now); now = t
        if !placed { guard content.free.width > 0 else { return }; placed = true }
        if let f = flight {
            let u = min(1, max(0, (t - f.start) / f.length)), e = u < 0.5 ? 4 * u * u * u : 1 - pow(-2 * u + 2, 3) / 2
            let p = lonLat(between(unit(f.from.lon, f.from.lat), unit(f.to.lon, f.to.lat), e)); camera = Camera(lon: p.lon, lat: p.lat, k: f.from.k * pow(f.to.k / f.from.k, e)); calm = t + 1.5
            if u >= 1 { flight = nil }
        }
        if hypot(fling.x, fling.y) > 0.25 { let k = pow(0.94, dt * 60); turn(fling.x * dt * 60, fling.y * dt * 60); fling = CGPoint(x: fling.x * k, y: fling.y * k) }
        step(dt)
        let idle = !still && !flat && tour == nil && flight == nil && content.chosen == nil
        sway = idle && t > calm ? sin((t - calm) / 5.2) * 14 * min(1, (t - calm) / 4) : (idle ? sway : 0)
        // Full speed while something moves, 30 frames a second for the idle glow, and after 90 seconds untouched nothing, to save battery.
        let busy = tour != nil || flight != nil || t - moving < 1.5 || t - born < 1.8
        view.preferredFramesPerSecond = busy ? 60 : 30; if t - touched > 90 || still && !busy && !textures.isEmpty { view.isPaused = true }
        render(t)
    }

    private func render(_ t: Double) {
        guard let pass = view.currentRenderPassDescriptor, let drawable = view.currentDrawable, let buffer = queue?.makeCommandBuffer(), let e = buffer.makeRenderCommandEncoder(descriptor: pass) else { return }
        let d = Double(view.drawableSize.width / max(1, view.bounds.width)), size = view.bounds.size, c = content.free, lon = (camera.lon + sway) * .pi / 180, lat = camera.lat * .pi / 180
        let cx = c.midX, cy = c.midY, r = radius, sl = sin(lon), cl = cos(lon), sp = sin(lat), cp = cos(lat)
        // Screen position of a point `up` Earth radii above the ground, or nil when the globe hides it.
        let flat = flat, middle = EqualEarth.at(0, lat).y
        func place(_ v: SIMD3<Double>, _ up: Double) -> Point? {
            if flat { let p = EqualEarth.at(remainder(atan2(v.x, v.z) - lon, 2 * .pi), asin(max(-1, min(1, v.y)))); return (cx + p.x * r, cy - (p.y - middle) * r) }
            let x = v.x * cl - v.z * sl, z = v.x * sl + v.z * cl, y = v.y * cp - z * sp, q = v.y * sp + z * cp, s = 1 + up
            return q < 0 && x * x + y * y < 1 / (s * s) ? nil : (cx + x * s * r, cy - y * s * r)
        }
        func along(_ route: Route, _ u: Double) -> Point? { let u = max(0, min(1, u)); return place(between(route.a, route.b, u), route.top * sin(.pi * u)) }

        var light: [Mark] = [], dots: [Mark] = []
        func stroke(_ pts: [Point?], _ rgb: SIMD3<Float>, _ width: Double, _ alpha: Double, dashed: Bool = false, taper: Double = 0) {
            let half = width / 2, reach = width * 2.5 + 0.5
            var runs: [[SIMD2<Double>]] = [[]]
            for q in pts { // broken where the globe hides the line, and where the flat map wraps round
                guard let q else { runs.append([]); continue }
                let p = SIMD2(q.x, q.y); if flat, let last = runs[runs.count - 1].last, abs(p.x - last.x) > size.width * 0.5 { runs.append([]) }
                runs[runs.count - 1].append(p)
            }
            for p in runs where p.count > 1 {
                var far = 0.0, last: (Mark, Mark)?
                for i in p.indices {
                    let v = p[min(i + 1, p.count - 1)] - p[max(i - 1, 0)], len = max(1e-6, (v * v).sum().squareRoot()), n = SIMD2(-v.y, v.x) / len * reach
                    if i > 0 { let s = p[i] - p[i - 1]; far += (s * s).sum().squareRoot() }
                    let fade = taper > 0 ? 1 - Double(i) / Double(p.count - 1) : 1, color = SIMD4(rgb, Float(alpha * fade)), kind = SIMD2(Float(half), dashed ? 1 : 0)
                    let a = Mark(at: SIMD2<Float>(p[i] + n), way: [Float(reach), Float(far)], color: color, kind: kind), b = Mark(at: SIMD2<Float>(p[i] - n), way: [Float(-reach), Float(far)], color: color, kind: kind)
                    if let (c, d) = last { light += [c, d, a, d, a, b] }
                    last = (a, b)
                }
            }
        }
        func disc(_ x: Double, _ y: Double, _ radius: Double, _ rgb: SIMD3<Float>, _ alpha: Double, ring: Bool = false) {
            let e = Float(radius + 1.5), at = SIMD2(Float(x), Float(y)), q: [SIMD2<Float>] = [[-e, -e], [e, -e], [-e, e], [e, -e], [-e, e], [e, e]]
            dots += q.map { Mark(at: at + $0, way: $0, color: SIMD4(rgb, Float(alpha)), kind: [Float(radius), ring ? 3 : 2]) }
        }

        // routes
        let chosen = tour == nil ? content.chosen : nil, grow = still ? 1 : min(1, (t - born) / 1.6)
        var shown = lines, tally = counts
        if let tour {
            var m: [String: Line] = [:]; tally = [:]
            for f in tour.list[..<tour.i] { if let a = f.a, let b = f.b { m[[f.from, f.to].sorted().joined(), default: Line(route: route(a, b), past: true)].n += 1; tally[f.from, default: 0] += 1; tally[f.to, default: 0] += 1 } }
            tally[tour.list[tour.i].from, default: 0] += 1; shown = Array(m.values)
        }
        for (i, l) in shown.enumerated() {
            let u = tour != nil ? 1 : max(0, min(1, grow * 1.6 - Double(i) / Double(shown.count) * 0.6)), end = 1 - pow(1 - u, 3)
            let pts = l.route.points.prefix(max(2, Int((end * 48).rounded(.up)) + 1)).map { place($0.v, $0.up) }
            stroke(pts, l.past ? Self.ice : Self.white, 1 + min(1.8, Double(l.n - 1) * 0.3), chosen != nil ? 0.13 : l.past ? 0.72 : 0.8, dashed: !l.past)
            if still || chosen != nil || end < 1 || !l.past { continue }
            // a comet of light runs along each route
            let head = (t / (2.6 + l.route.far * 2.6) + l.route.phase).truncatingRemainder(dividingBy: 1) * 1.5 - 0.1
            stroke((0...9).map { let u = head - Double($0) * 0.012; return u >= 0 && u <= 1 ? along(l.route, u) : nil }, [1, 1, 1], 2, 0.85, taper: 1)
        }
        // the chosen flight, or the one in the air during a replay
        var jet: (Route, Double)?
        if let f = chosen, let a = f.a, let b = f.b { let r = route(a, b); stroke(r.points.map { place($0.v, $0.up) }, Self.hot, 3, 1); let u = (t / 5.2).truncatingRemainder(dividingBy: 1); jet = (r, still ? 0.5 : (1 - cos(.pi * u)) / 2) }
        if let tour, let a = tour.list[tour.i].a, let b = tour.list[tour.i].b { let r = route(a, b), u = min(1, tour.t), n = max(1, Int((u * 40).rounded(.up))); stroke((0...n).map { along(r, u * Double($0) / Double(n)) }, Self.hot, 3, 1); jet = (r, u) }
        CATransaction.begin(); CATransaction.setDisableActions(true)
        plane.isHidden = true
        if let (r, u) = jet, let p = along(r, u), let m = along(r, u + 0.012), let n = along(r, u - 0.012) {
            plane.isHidden = false; plane.position = CGPoint(x: p.x, y: p.y); plane.setAffineTransform(CGAffineTransform(rotationAngle: atan2(m.y - n.y, m.x - n.x)))
        }

        // airports
        if let f = chosen { for c in [f.from, f.to] where ports[c] != nil { tally[c] = max(1, tally[c] ?? 0) } }
        spots = []
        for (code, n) in tally.sorted(by: { ($0.value, $1.key) > ($1.value, $0.key) }) {
            guard let v = ports[code], let p = place(v, 0), p.x > -20, p.y > -20, p.x < size.width + 20, p.y < size.height + 20 else { continue }
            let r = 2 + min(3.4, Double(n).squareRoot() * 0.55), on = code == content.port || chosen.map { $0.from == code || $0.to == code } ?? false, rgb = on ? Self.hot : Self.ice
            if n > 5 || on, !still { let u = (t / 2.6 + Double(n) * 0.13).truncatingRemainder(dividingBy: 1); disc(p.x, p.y, r + u * (on ? 22 : 13), rgb, (1 - u) * 0.7, ring: true) }
            disc(p.x, p.y, r + 3.5, rgb, 0.28); disc(p.x, p.y, r, [1, 1, 1], 1); spots.append((code, p.x, p.y, r, on))
        }
        name(chosen != nil)
        CATransaction.commit()

        // the sun's direction right now, in the globe's axes
        let day = Date().timeIntervalSince1970 / 86400, year = (Double(Calendar(identifier: .gregorian).ordinality(of: .day, in: .year, for: Date()) ?? 1) - 80) * 2 * .pi / 365
        let eot = 9.87 * sin(2 * year) - 7.53 * cos(year) - 1.5 * sin(year), sun = unit(-15 * (day.truncatingRemainder(dividingBy: 1) * 24 - 12 + eot / 60), 23.44 * sin(year))
        if textures.count == 3, let earth, let glow, let solid {
            var s = Scene(C: [Float(cx * d), Float((size.height - cy) * d)], V: [Float(lon), Float(flat ? middle : lat)], R: Float(r * d), K: Float(camera.k), T: still ? 0 : Float(t.truncatingRemainder(dividingBy: 3600)), D: Float(d),
                          S: [Float(sun.x), Float(sun.y), Float(sun.z), 0], size: [Float(view.drawableSize.width), Float(view.drawableSize.height)], M: content.look == .live ? 1 : content.look == .dots ? 2 : flat ? 3 : 0, pad: 0)
            e.setRenderPipelineState(earth); e.setFragmentBytes(&s, length: MemoryLayout<Scene>.stride, index: 0); e.setFragmentTextures(textures, range: 0..<3); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
            var points = SIMD2<Float>(Float(size.width), Float(size.height))
            for (pipe, marks) in [(glow, light), (solid, dots)] where !marks.isEmpty {
                guard let b = view.device?.makeBuffer(bytes: marks, length: MemoryLayout<Mark>.stride * marks.count) else { continue }
                e.setRenderPipelineState(pipe); e.setVertexBuffer(b, offset: 0, index: 0); e.setVertexBytes(&points, length: 8, index: 1); e.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: marks.count)
            }
        }
        e.endEncoding(); buffer.commit(); buffer.waitUntilScheduled(); drawable.present()
    }

    /// Airport codes beside their dots, busiest first, skipping any that would overlap.
    private func name(_ chosen: Bool) {
        var boxes: [CGRect] = [], used = 0
        for s in spots.filter(\.on) + spots.filter({ !$0.on }) where !chosen || s.on {
            let text = Self.label(s.code, s.on), key = s.code + (s.on ? "+" : ""), size = widths[key] ?? text.size(); widths[key] = size
            let sides = [s.x + s.r + 6, s.x - s.r - 6 - size.width].map { CGRect(x: $0, y: s.y - size.height / 2, width: size.width, height: size.height) }
            let clear = sides.first { b in !boxes.contains { $0.intersects(b) } && !spots.contains { $0.code != s.code && b.insetBy(dx: -$0.r, dy: -$0.r).contains(CGPoint(x: $0.x, y: $0.y)) } }
            guard let b = clear ?? (s.on ? sides[0] : nil) else { continue }
            boxes.append(b)
            if used == labels.count { let l = UILabel(); l.layer.shadowColor = UIColor.black.cgColor; l.layer.shadowOpacity = 0.9; l.layer.shadowRadius = 2; l.layer.shadowOffset = .zero; view.addSubview(l); labels.append(l) }
            let l = labels[used]; used += 1; if l.attributedText?.string != s.code || l.tag != (s.on ? 1 : 0) { l.attributedText = text; l.tag = s.on ? 1 : 0 }
            l.frame = b; l.isHidden = false
        }
        for l in labels[used...] { l.isHidden = true }
    }
    private static func label(_ s: String, _ on: Bool) -> NSAttributedString { NSAttributedString(string: s, attributes: [.font: UIFont.systemFont(ofSize: on ? 17 : 13, weight: .semibold), .foregroundColor: UIColor.white]) }
    private static let planeShape: CGPath = {
        let p = CGMutablePath()
        p.addLines(between: [(14, 0), (10, -2), (3, -2), (-3, -13), (-6, -13), (-3, -2), (-9, -2), (-12, -6), (-14, -6), (-12, 0), (-14, 6), (-12, 6), (-9, 2), (-3, 2), (-6, 13), (-3, 13), (3, 2), (10, 2)].map { CGPoint(x: $0.0, y: $0.1) })
        p.closeSubpath(); return p
    }()
}
