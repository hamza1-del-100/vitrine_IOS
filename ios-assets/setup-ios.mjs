#!/usr/bin/env node
/**
 * Configure le projet iOS Capacitor de Vitrine.
 * Native audio session, Now Playing controls, app icon and splash.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const IOS_DIR = path.join(ROOT, "ios");
const APP_DIR = path.join(IOS_DIR, "App", "App");

process.chdir(ROOT);

if (!fs.existsSync(IOS_DIR)) {
  console.log("→ Generating the iOS project with Capacitor...");
  execSync("npx cap add ios", { stdio: "inherit" });
}

const plistPath = path.join(APP_DIR, "Info.plist");
let plist = fs.readFileSync(plistPath, "utf8");

if (!plist.includes("<key>UIBackgroundModes</key>")) {
  plist = plist.replace(
    "</dict>\n</plist>",
    "\t<key>UIUserInterfaceStyle</key>\n\t<string>Dark</string>\n\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>audio</string>\n\t</array>\n</dict>\n</plist>"
  );
}

if (!plist.includes("<key>UIApplicationSceneManifest</key>")) {
  const sceneManifest = [
    "\t<key>UIApplicationSceneManifest</key>",
    "\t<dict>",
    "\t\t<key>UIApplicationSupportsMultipleScenes</key>",
    "\t\t<false/>",
    "\t\t<key>UISceneConfigurations</key>",
    "\t\t<dict>",
    "\t\t\t<key>UIWindowSceneSessionRoleApplication</key>",
    "\t\t\t<array>",
    "\t\t\t\t<dict>",
    "\t\t\t\t\t<key>UISceneConfigurationName</key>",
    "\t\t\t\t\t<string>Default Configuration</string>",
    "\t\t\t\t\t<key>UISceneDelegateClassName</key>",
    "\t\t\t\t\t<string>$(PRODUCT_MODULE_NAME).SceneDelegate</string>",
    "\t\t\t\t</dict>",
    "\t\t\t</array>",
    "\t\t</dict>",
    "\t</dict>"
  ].join("\n");
  plist = plist.replace("</dict>\n</plist>", sceneManifest + "\n</dict>\n</plist>");
}
plist = plist.replace(/\s*<key>UISceneStoryboardFile<\/key>\s*<string>[^<]*<\/string>/, "");
fs.writeFileSync(plistPath, plist, "utf8");

// Keep AppDelegate, SceneDelegate and the bridge subclass in the already-compiled
// AppDelegate.swift file. This avoids relying on Xcode's folder auto-discovery.
const appDelegatePath = path.join(APP_DIR, "AppDelegate.swift");
const appDelegateCode = String.raw`import UIKit
import AVFoundation
import Capacitor
import MediaPlayer
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        do {
            let audioSession = AVAudioSession.sharedInstance()
            try audioSession.setCategory(.playback, mode: .default, options: [])
            try audioSession.setActive(true)
            application.beginReceivingRemoteControlEvents()
        } catch {
            print("AVAudioSession setup error: \(error)")
        }
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(
            name: "Default Configuration",
            sessionRole: connectingSceneSession.role
        )
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

// The actual iOS 26 UIKit tab bar is used without a custom capsule, custom blur,
// manual background, or forced corner radius. UIKit owns its native Liquid Glass.
final class VitrineBridgeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private var currentArtworkURL: String?
    private var cachedArtwork: MPMediaItemArtwork?

    override func viewDidLoad() {
        super.viewDidLoad()
        configureNowPlaying()
    }

    func navigate(to destination: String, attempt: Int = 0) {
        let allowed = ["home", "search", "playlists", "settings"]
        guard allowed.contains(destination), attempt < 20 else { return }

        DispatchQueue.main.async {
            let webView = self.bridge?.webView ?? self.findWebView(in: self.view)
            guard let webView = webView else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                    self.navigate(to: destination, attempt: attempt + 1)
                }
                return
            }

            let script = """
            (() => {
                if (typeof window.vitrineNavigate !== 'function') return false;
                return window.vitrineNavigate('\(destination)') === true;
            })();
            """
            webView.evaluateJavaScript(script) { result, error in
                if let error = error {
                    print("Vitrine native navigation error: \\(error)")
                }
                if (result as? Bool) != true {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                        self.navigate(to: destination, attempt: attempt + 1)
                    }
                }
            }
        }
    }

    private func findWebView(in view: UIView) -> WKWebView? {
        if let webView = view as? WKWebView { return webView }
        for child in view.subviews {
            if let webView = findWebView(in: child) { return webView }
        }
        return nil
    }

    private func sendRemoteEvent(_ name: String, detail: String? = nil) {
        let script: String
        if let detail = detail {
            script = "window.dispatchEvent(new CustomEvent('\(name)', { detail: \(detail) }));"
        } else {
            script = "window.dispatchEvent(new Event('\(name)'));"
        }
        DispatchQueue.main.async {
            self.bridge?.webView?.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    private func configureNowPlaying() {
        bridge?.webView?.configuration.userContentController.add(self, name: "vitrineNowPlaying")
        bridge?.webView?.configuration.userContentController.add(self, name: "vitrineNavigation")
        bridge?.webView?.configuration.userContentController.add(self, name: "vitrinePlayerPresentation")
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.pauseCommand.isEnabled = true
        center.togglePlayPauseCommand.isEnabled = true
        center.nextTrackCommand.isEnabled = true
        center.previousTrackCommand.isEnabled = true
        center.skipForwardCommand.isEnabled = false
        center.skipBackwardCommand.isEnabled = false
        center.changePlaybackPositionCommand.isEnabled = true

        center.playCommand.addTarget { [weak self] _ in
            self?.sendRemoteEvent("vitrine:remote-play")
            return .success
        }
        center.pauseCommand.addTarget { [weak self] _ in
            self?.sendRemoteEvent("vitrine:remote-pause")
            return .success
        }
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.sendRemoteEvent("vitrine:remote-toggle")
            return .success
        }
        center.nextTrackCommand.addTarget { [weak self] _ in
            self?.sendRemoteEvent("vitrine:remote-next")
            return .success
        }
        center.previousTrackCommand.addTarget { [weak self] _ in
            self?.sendRemoteEvent("vitrine:remote-previous")
            return .success
        }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let positionEvent = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self?.sendRemoteEvent("vitrine:remote-seek", detail: String(positionEvent.positionTime))
            return .success
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "vitrineNavigation", let destination = message.body as? String {
            (tabBarController as? VitrineNativeTabBarController)?.selectTab(destination)
            return
        }
        if message.name == "vitrinePlayerPresentation", let expanded = message.body as? Bool {
            (tabBarController as? VitrineNativeTabBarController)?.setTabBarHidden(expanded)
            return
        }
        guard message.name == "vitrineNowPlaying", let payload = message.body as? [String: Any] else { return }
        let title = payload["title"] as? String ?? "Vitrine"
        let artist = payload["artist"] as? String ?? ""
        let album = payload["album"] as? String ?? "Vitrine"
        let duration = payload["duration"] as? Double ?? 0
        let elapsed = payload["elapsed"] as? Double ?? 0
        let isPlaying = payload["isPlaying"] as? Bool ?? false

        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: artist,
            MPMediaItemPropertyAlbumTitle: album,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: elapsed,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0
        ]
        if let artwork = cachedArtwork { info[MPMediaItemPropertyArtwork] = artwork }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info

        if let artworkURL = payload["artwork"] as? String,
           artworkURL != currentArtworkURL,
           let url = URL(string: artworkURL), url.scheme == "https" || url.scheme == "http" {
            currentArtworkURL = artworkURL
            cachedArtwork = nil
            URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                guard let data = data, let image = UIImage(data: data) else { return }
                let artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                DispatchQueue.main.async {
                    self?.cachedArtwork = artwork
                    var updatedInfo = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
                    updatedInfo[MPMediaItemPropertyArtwork] = artwork
                    MPNowPlayingInfoCenter.default().nowPlayingInfo = updatedInfo
                }
            }.resume()
        }
    }

}

// A single WKWebView is hosted beside a real UIKit UITabBar. Using a
// UITabBarController with placeholder view controllers would cover the web app
// with empty child screens, so this container keeps one persistent web view.
final class VitrineNativeTabBarController: UIViewController, UITabBarDelegate {
    private let webController = VitrineBridgeViewController()
    private let nativeTabBar = UITabBar()
    private let destinations = ["home", "search", "playlists", "settings"]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let symbols = ["house", "magnifyingglass", "music.note.list", "gearshape"]
        let titles = ["Home", "Search", "Playlists", "Settings"]
        nativeTabBar.items = titles.enumerated().map { index, title in
            UITabBarItem(
                title: title,
                image: UIImage(systemName: symbols[index]),
                selectedImage: UIImage(systemName: symbols[index] + ".fill")
            )
        }
        nativeTabBar.selectedItem = nativeTabBar.items?.first
        nativeTabBar.delegate = self
        nativeTabBar.isTranslucent = true
        nativeTabBar.translatesAutoresizingMaskIntoConstraints = false

        addChild(webController)
        webController.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webController.view)
        view.addSubview(nativeTabBar)

        NSLayoutConstraint.activate([
            webController.view.topAnchor.constraint(equalTo: view.topAnchor),
            webController.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webController.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webController.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            nativeTabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            nativeTabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            nativeTabBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            nativeTabBar.heightAnchor.constraint(equalToConstant: 84)
        ])
        webController.didMove(toParent: self)
        view.bringSubviewToFront(nativeTabBar)
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let index = item == tabBar.items?.first ? 0 : (tabBar.items ?? []).firstIndex(of: item) ?? -1
        guard destinations.indices.contains(index) else { return }
        webController.navigate(to: destinations[index])
    }

    func selectTab(_ destination: String) {
        guard let index = destinations.firstIndex(of: destination),
              let items = nativeTabBar.items, items.indices.contains(index) else { return }
        nativeTabBar.selectedItem = items[index]
    }

    func setTabBarHidden(_ hidden: Bool) {
        nativeTabBar.isHidden = hidden
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let appWindow = UIWindow(windowScene: windowScene)
        appWindow.rootViewController = VitrineNativeTabBarController()
        window = appWindow
        appWindow.makeKeyAndVisible()
        SceneDelegateProxy.shared.scene(
            scene,
            willConnectTo: session,
            options: connectionOptions
        )
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
`;
fs.writeFileSync(appDelegatePath, appDelegateCode, "utf8");
console.log("✔ AppDelegate, SceneDelegate and Now Playing bridge configured");

// Keep the SceneDelegate.swift source entry that Capacitor's Xcode project
// already registers. The SceneDelegate type itself lives in AppDelegate.swift;
// this placeholder prevents Xcode's Sources phase from referencing a missing file.
const separateSceneDelegate = path.join(APP_DIR, "SceneDelegate.swift");
fs.writeFileSync(
  separateSceneDelegate,
  "// SceneDelegate is implemented in AppDelegate.swift.",
  "utf8"
);

// App icon and launch splash.
const iconSrc = path.join(__dirname, "AppIcon-512@2x.png");
const splashSrc = path.join(__dirname, "splash-2732x2732.png");
fs.copyFileSync(
  iconSrc,
  path.join(APP_DIR, "Assets.xcassets", "AppIcon.appiconset", "AppIcon-512@2x.png")
);
const splashDestDir = path.join(APP_DIR, "Assets.xcassets", "Splash.imageset");
for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
  fs.copyFileSync(splashSrc, path.join(splashDestDir, name));
}
console.log("✔ Vitrine app icon and splash copied");

// Synchronize Capacitor after native files and plist are configured.
execSync("npx cap sync ios", { stdio: "inherit" });
console.log("✔ iOS project synchronized and ready for xcodebuild");
