// DEV ONLY. Screenshot fallback for macOS without Chrome: loads a page in WebKit, waits for the game,
// runs a setup script, then saves a PNG. scripts/shot.mjs compiles this once to scripts/.bin/wkshot (swiftc). Copied from gutter-punch.
//   wkshot <url> <out.png> <width> <height> <setup.js> <info.js>
// Prints the info expression's result, then any page errors (lines starting "PAGE ERROR: ").
import WebKit
import AppKit

let a = CommandLine.arguments
guard a.count >= 7 else { print("usage: wkshot url out w h setup.js info.js"); exit(2) }
let url = URL(string: a[1])!, out = a[2], W = Double(a[3])!, H = Double(a[4])!
let setup = (try? String(contentsOfFile: a[5], encoding: .utf8)) ?? ""
let info = (try? String(contentsOfFile: a[6], encoding: .utf8)) ?? "''"

class Shot: NSObject, WKNavigationDelegate {
  var wv: WKWebView!
  var tries = 0
  func start() {
    let cfg = WKWebViewConfiguration()
    let trap = "window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));addEventListener('unhandledrejection',e=>__errs.push(String(e.reason)));const __ce=console.error;console.error=(...x)=>{__errs.push(x.map(String).join(' '));__ce(...x)};"
    cfg.userContentController.addUserScript(WKUserScript(source: trap, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    wv = WKWebView(frame: NSRect(x: 0, y: 0, width: W, height: H), configuration: cfg)
    wv.navigationDelegate = self
    wv.load(URLRequest(url: url))
    DispatchQueue.main.asyncAfter(deadline: .now() + 30) { print("timed out"); exit(1) }
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { poll() }
  func poll() {
    wv.evaluateJavaScript("!!(window.GP && GP.state)") { r, _ in
      if (r as? Bool) == true { self.run() }
      else { self.tries += 1; if self.tries > 100 { print("game never started"); self.errors { exit(1) }; return }; DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.poll() } }
    }
  }
  func run() {
    wv.evaluateJavaScript(setup + "\n;0") { _, err in
      if let err = err { print("setup failed: \(err)") }
      // let fonts load and a few frames draw
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
        let cfg = WKSnapshotConfiguration(); cfg.rect = NSRect(x: 0, y: 0, width: W, height: H)
        self.wv.takeSnapshot(with: cfg) { img, e in
          guard let img = img, let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t), let png = b.representation(using: .png, properties: [:]) else { print("snapshot failed: \(String(describing: e))"); exit(1) }
          try? png.write(to: URL(fileURLWithPath: out))
          self.wv.evaluateJavaScript(info) { r, _ in
            print(out); print((r as? String) ?? "")
            self.errors { exit(0) }
          }
        }
      }
    }
  }
  func errors(_ then: @escaping () -> Void) {
    wv.evaluateJavaScript("(window.__errs||[]).join('\\n')") { r, _ in
      if let s = r as? String, !s.isEmpty { for l in s.split(separator: "\n") { print("PAGE ERROR: \(l)") } }
      then()
    }
  }
}
let app = NSApplication.shared
let s = Shot(); s.start()
app.run()
