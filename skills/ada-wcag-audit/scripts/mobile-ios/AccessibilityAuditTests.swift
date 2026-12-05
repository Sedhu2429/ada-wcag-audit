// EXPERIMENTAL: written against the XCTest API but never compiled or run by the author of this skill.
// Add to a UI test target (Xcode 15 or later, iOS 17 or later) and adapt `walk` to your app's screens.
import XCTest

final class AccessibilityAuditTests: XCTestCase {
    func testAccessibilityOfMainScreens() throws {
        let app = XCUIApplication()
        app.launch()
        var issues: [String] = []

        try audit(app, screen: "Launch", into: &issues)
        try walk(app, into: &issues)

        // One line per issue, so that the log can be turned into a report.
        issues.forEach { print("A11Y-ISSUE \($0)") }
        XCTAssertTrue(issues.isEmpty, "\(issues.count) accessibility issue(s); search the log for A11Y-ISSUE")
    }

    /// Navigate to further screens here and audit each one. Use test accounts only.
    private func walk(_ app: XCUIApplication, into issues: inout [String]) throws {
        // app.buttons["Settings"].tap()
        // try audit(app, screen: "Settings", into: &issues)
    }

    private func audit(_ app: XCUIApplication, screen: String, into issues: inout [String]) throws {
        var found: [String] = []
        try app.performAccessibilityAudit { issue in
            let element = issue.element?.debugDescription.prefix(120) ?? "unknown element"
            found.append("[\(screen)] \(issue.compactDescription) :: \(element)")
            return true // Collect every issue instead of stopping at the first.
        }
        issues.append(contentsOf: found)
    }
}
