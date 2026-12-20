import AppKit
import SwiftUI
import Translation

func finish(_ message: String) -> Never {
    FileHandle.standardError.write(Data(message.utf8))
    exit(1)
}

var host: NSWindow?
if #available(macOS 15, *) {
    let lines = try JSONDecoder().decode([String].self, from: FileHandle.standardInput.readDataToEndOfFile())
    let source = Locale.Language(identifier: "en")
    let target = Locale.Language(identifier: CommandLine.arguments[1])
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    Task { @MainActor in
        guard await LanguageAvailability().status(from: source, to: target) == .installed else {
            finish("Download both languages in macOS Translation Languages first.")
        }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1, height: 1),
                              styleMask: .borderless, backing: .buffered, defer: false)
        host = window
        window.contentView = NSHostingView(rootView: Color.clear.frame(width: 1, height: 1)
            .translationTask(source: source, target: target) { session in
                do {
                    var results = [String]()
                    for line in lines {
                        results.append(try await session.translate(line).targetText)
                    }
                    FileHandle.standardOutput.write(try JSONEncoder().encode(results))
                    exit(0)
                } catch {
                    finish("Apple Translation failed.")
                }
            })
    }
    app.run()
} else {
    finish("Apple Translation requires macOS 15 or later.")
}
