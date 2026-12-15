#!/usr/bin/env node
/**
 * Génère et configure le projet Xcode iOS (Capacitor) pour Vitrine :
 * - Icône 1024x1024 sans canal alpha + Splash sombre
 * - UIBackgroundModes (audio) + UIUserInterfaceStyle (Dark) dans Info.plist
 * - AVAudioSession (.playback) + contrôles écran verrouillé dans AppDelegate.swift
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
  console.log("→ Génération du projet Xcode iOS via Capacitor...");
  execSync("npx cap add ios", { stdio: "inherit" });
}

// 1. Info.plist : UIBackgroundModes (audio) + UIUserInterfaceStyle (Dark)
const plistPath = path.join(APP_DIR, "Info.plist");
let plist = fs.readFileSync(plistPath, "utf8");
if (!plist.includes("<key>UIBackgroundModes</key>")) {
  plist = plist.replace(
    "</dict>\n</plist>",
    `\t<key>UIUserInterfaceStyle</key>\n\t<string>Dark</string>\n\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>audio</string>\n\t</array>\n</dict>\n</plist>`
  );
  fs.writeFileSync(plistPath, plist, "utf8");
  console.log("✔ Info.plist configuré (Background Audio + Dark Mode)");
}

// 2. AppDelegate.swift : AVAudioSession (.playback) + Remote Control Events
const appDelegatePath = path.join(APP_DIR, "AppDelegate.swift");
const appDelegateCode = `import UIKit
import AVFoundation
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
            application.beginReceivingRemoteControlEvents()
        } catch {
            print("AVAudioSession setup error: \\(error)")
        }
        return true
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
`;
fs.writeFileSync(appDelegatePath, appDelegateCode, "utf8");
console.log("✔ AppDelegate.swift configuré (AVAudioSession .playback)");


/* 3. Native UIKit tab bar. UIKit owns the tab bar so iOS renders its real system material. */
const viewControllerPath = path.join(APP_DIR, "ViewController.swift");
const viewControllerCode = `import UIKit
import Capacitor

final class ViewController: CAPBridgeViewController, UITabBarDelegate {
    private let vitrineTabBar = UITabBar()
    private var tabBarHeight: NSLayoutConstraint?

    private let destinations: [Int: String] = [
        0: "home",
        1: "search",
        2: "library",
        3: "playlist:liked",
        4: "playlists"
    ]

    override func viewDidLoad() {
        super.viewDidLoad()

        vitrineTabBar.delegate = self
        vitrineTabBar.items = [
            UITabBarItem(title: "Home", image: UIImage(systemName: "house"), tag: 0),
            UITabBarItem(title: "Search", image: UIImage(systemName: "magnifyingglass"), tag: 1),
            UITabBarItem(title: "Library", image: UIImage(systemName: "music.note.list"), tag: 2),
            UITabBarItem(title: "Liked", image: UIImage(systemName: "heart"), tag: 3),
            UITabBarItem(title: "Playlists", image: UIImage(systemName: "square.stack"), tag: 4)
        ]
        vitrineTabBar.selectedItem = vitrineTabBar.items?.first
        vitrineTabBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(vitrineTabBar)

        tabBarHeight = vitrineTabBar.heightAnchor.constraint(equalToConstant: 49)
        NSLayoutConstraint.activate([
            vitrineTabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            vitrineTabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            vitrineTabBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            tabBarHeight!
        ])
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        tabBarHeight?.constant = 49 + view.safeAreaInsets.bottom
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard let destination = destinations[item.tag] else { return }
        let escaped = destination.replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
        let script = "document.querySelector('[data-view=\\\"' + '\\(escaped)' + '\\\"]')?.click();"
        bridge?.webView?.evaluateJavaScript(script)
    }
}
`;
fs.writeFileSync(viewControllerPath, viewControllerCode, "utf8");
console.log("✔ Native Vitrine UIKit tab bar configured");

// 4. Icône 1024x1024 & Splash sombre
const iconSrc = path.join(__dirname, "AppIcon-512@2x.png");
const splashSrc = path.join(__dirname, "splash-2732x2732.png");
fs.copyFileSync(iconSrc, path.join(APP_DIR, "Assets.xcassets", "AppIcon.appiconset", "AppIcon-512@2x.png"));
const splashDestDir = path.join(APP_DIR, "Assets.xcassets", "Splash.imageset");
for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
  fs.copyFileSync(splashSrc, path.join(splashDestDir, name));
}
console.log("✔ Icône Vitrine & Splash sombre copiés");

// 5. Synchronisation finale Capacitor
execSync("npx cap sync ios", { stdio: "inherit" });
console.log("✔ Projet iOS prêt pour xcodebuild !");
