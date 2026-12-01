import AppKit
import ApplicationServices

/// Window snapping: moves the focused window of the frontmost app to the left half, the right half or the
/// whole of its screen (the visible area: no menu bar, no Dock). Needs Accessibility.
/// Left on a window already in the left half sends it to the right half of the screen to its left; right
/// likewise to the right. With no screen there, it stays.
enum Windows {
    enum SnapError: Error { case accessibility, noWindow }

    @MainActor static func snap(_ to: String) throws {
        guard AXIsProcessTrusted() else { throw SnapError.accessibility }
        guard let app = NSWorkspace.shared.frontmostApplication else { throw SnapError.noWindow }
        let axApp = AXUIElementCreateApplication(app.processIdentifier)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(axApp, kAXFocusedWindowAttribute as CFString, &value) == .success,
              let ref = value, CFGetTypeID(ref) == AXUIElementGetTypeID() else { throw SnapError.noWindow }
        let window = ref as! AXUIElement

        // AX frames are top-left based on the primary screen; NSScreen frames are bottom-left based.
        guard let primary = NSScreen.screens.first else { throw SnapError.noWindow }
        let flip = { (r: CGRect) in CGRect(x: r.minX, y: primary.frame.height - r.maxY, width: r.width, height: r.height) }
        let screens = NSScreen.screens.map { (frame: flip($0.frame), area: flip($0.visibleFrame)) }
        let current = frame(of: window)
        let target = Layout.target(to, window: current, screens: screens)

        // Apps with AXEnhancedUserInterface on (Chrome, while any assistive app runs) animate AX moves and drop
        // the size or position mid-way, most of all across screens: a window ended up half on each. Off while
        // moving, back after.
        let enhanced = bool(axApp, "AXEnhancedUserInterface")
        if enhanced { setBool(axApp, "AXEnhancedUserInterface", false) }
        defer { if enhanced { setBool(axApp, "AXEnhancedUserInterface", true) } }

        // Size, position, size again: a window that can't grow past its screen yet gets its full size once moved.
        // Then check, once the app has settled (read at once, the frame still says the target): a size set while
        // still on the old screen can come back clamped to that screen's height, so it is set again.
        for _ in 0..<3 {
            set(window, size: target.size)
            set(window, origin: target.origin)
            set(window, size: target.size)
            usleep(60_000)
            if Layout.landed(frame(of: window), on: target) { break }
        }
    }

    private static func frame(of window: AXUIElement) -> CGRect {
        var origin = CGPoint.zero, size = CGSize.zero
        var v: CFTypeRef?
        if AXUIElementCopyAttributeValue(window, kAXPositionAttribute as CFString, &v) == .success, let v {
            AXValueGetValue(v as! AXValue, .cgPoint, &origin)
        }
        if AXUIElementCopyAttributeValue(window, kAXSizeAttribute as CFString, &v) == .success, let v {
            AXValueGetValue(v as! AXValue, .cgSize, &size)
        }
        return CGRect(origin: origin, size: size)
    }

    private static func bool(_ el: AXUIElement, _ attr: String) -> Bool {
        var v: CFTypeRef?
        return AXUIElementCopyAttributeValue(el, attr as CFString, &v) == .success && (v as? Bool) == true
    }

    private static func setBool(_ el: AXUIElement, _ attr: String, _ on: Bool) {
        AXUIElementSetAttributeValue(el, attr as CFString, (on ? kCFBooleanTrue : kCFBooleanFalse) as CFTypeRef)
    }

    private static func set(_ window: AXUIElement, origin: CGPoint) {
        var p = origin
        if let v = AXValueCreate(.cgPoint, &p) { AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, v) }
    }

    private static func set(_ window: AXUIElement, size: CGSize) {
        var s = size
        if let v = AXValueCreate(.cgSize, &s) { AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, v) }
    }
}

/// Where a snap puts a window: pure geometry, all in AX coordinates (top-left of the primary screen).
enum Layout {
    typealias Screen = (frame: CGRect, area: CGRect)

    static func target(_ to: String, window: CGRect, screens: [Screen]) -> CGRect {
        guard !screens.isEmpty else { return window }
        // The screen holding most of the window. Its center can sit off every screen (screens of different
        // heights), and the old fallback, the screen with the keyboard focus, could be the other monitor.
        let here = screens.max { overlap($0.frame, window) < overlap($1.frame, window) }!
        switch to {
        case "left":
            if near(window, half(here.area, left: true)),
               let next = screens.filter({ $0.frame.midX < here.frame.midX }).max(by: { $0.frame.midX < $1.frame.midX }) {
                return half(next.area, left: false)
            }
            return half(here.area, left: true)
        case "right":
            if near(window, half(here.area, left: false)),
               let next = screens.filter({ $0.frame.midX > here.frame.midX }).min(by: { $0.frame.midX < $1.frame.midX }) {
                return half(next.area, left: true)
            }
            return half(here.area, left: false)
        default:
            return here.area
        }
    }

    static func half(_ area: CGRect, left: Bool) -> CGRect {
        let w = (area.width / 2).rounded()
        return left ? CGRect(x: area.minX, y: area.minY, width: w, height: area.height)
                    : CGRect(x: area.minX + w, y: area.minY, width: area.width - w, height: area.height)
    }

    /// Already in that half: same left edge and width. Top and height are left out: macOS may push a window
    /// below a menu bar the screen's visible area doesn't count, and some apps round their height.
    static func near(_ a: CGRect, _ b: CGRect) -> Bool {
        abs(a.minX - b.minX) <= 2 && abs(a.width - b.width) <= 2
    }

    /// Where it landed counts as the target when the edges match and the height is off only by that menu bar.
    static func landed(_ got: CGRect, on want: CGRect) -> Bool {
        near(got, want) && abs(got.maxY - want.maxY) <= 2
    }

    private static func overlap(_ a: CGRect, _ b: CGRect) -> CGFloat {
        let i = a.intersection(b)
        return i.isNull ? 0 : i.width * i.height
    }
}
