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


/* 3. Native system tab bar. Capacitor 8.5+ creates its bridge in SceneDelegate, not Main.storyboard. */
const nativeControllerCode = "final class VitrineBridgeViewController: CAPBridgeViewController, UITabBarDelegate {\n    private let vitrineTabBar = UITabBar()\n    private let destinations = [\"home\", \"search\", \"playlists\", \"settings\"]\n\n    override func viewDidLoad() {\n        super.viewDidLoad()\n        vitrineTabBar.translatesAutoresizingMaskIntoConstraints = false\n        vitrineTabBar.delegate = self\n        vitrineTabBar.isTranslucent = true\n        vitrineTabBar.backgroundColor = .clear\n        vitrineTabBar.tintColor = UIColor(red: 0.65, green: 0.53, blue: 0.98, alpha: 1)\n        vitrineTabBar.unselectedItemTintColor = .white\n        vitrineTabBar.itemPositioning = .fill\n        vitrineTabBar.items = [\n            UITabBarItem(title: \"Home\", image: UIImage(systemName: \"house\"), selectedImage: UIImage(systemName: \"house.fill\")),\n            UITabBarItem(title: \"Search\", image: UIImage(systemName: \"magnifyingglass\"), selectedImage: UIImage(systemName: \"magnifyingglass\")),\n            UITabBarItem(title: \"Playlists\", image: UIImage(systemName: \"music.note.list\"), selectedImage: UIImage(systemName: \"music.note.list\")),\n            UITabBarItem(title: \"Settings\", image: UIImage(systemName: \"slider.horizontal.3\"), selectedImage: UIImage(systemName: \"slider.horizontal.3\"))\n        ]\n\n        // iOS 26 renders the system UITabBar with Apple's Liquid Glass treatment.\n        // Earlier iOS versions receive a native UIKit blur fallback.\n        if #unavailable(iOS 26.0) {\n            let appearance = UITabBarAppearance()\n            appearance.configureWithDefaultBackground()\n            appearance.backgroundEffect = UIBlurEffect(style: .systemUltraThinMaterialDark)\n            appearance.backgroundColor = UIColor.black.withAlphaComponent(0.18)\n            appearance.shadowColor = .clear\n            vitrineTabBar.standardAppearance = appearance\n            if #available(iOS 15.0, *) {\n                vitrineTabBar.scrollEdgeAppearance = appearance\n            }\n        }\n\n        // Inset the real system tab bar so it floats above the home indicator.\n        vitrineTabBar.layer.cornerRadius = 30\n        vitrineTabBar.layer.masksToBounds = true\n        view.addSubview(vitrineTabBar)\n        NSLayoutConstraint.activate([\n            vitrineTabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 14),\n            vitrineTabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -14),\n            vitrineTabBar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8),\n            vitrineTabBar.heightAnchor.constraint(equalToConstant: 68)\n        ])\n        vitrineTabBar.items?.enumerated().forEach { $0.element.tag = $0.offset }
        vitrineTabBar.selectedItem = vitrineTabBar.items?.first\n    }\n\n    override func viewDidLayoutSubviews() {\n        super.viewDidLayoutSubviews()\n        view.bringSubviewToFront(vitrineTabBar)\n    }\n\n    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {\n        let index = item.tag\n        guard destinations.indices.contains(index) else { return }\n        let destination = destinations[index]\n        let script = \"document.querySelector('[data-view=\\\"\\(destination)\\\"]')?.click();\"\n        bridge?.webView?.evaluateJavaScript(script, completionHandler: nil)\n    }\n}";
let configuredAppDelegate = fs.readFileSync(appDelegatePath, "utf8");
if (!configuredAppDelegate.includes("final class VitrineBridgeViewController")) {
  fs.appendFileSync(appDelegatePath, "\n" + nativeControllerCode + "\n", "utf8");
}

// Capacitor 8.5+ launches the bridge from SceneDelegate in code. Make it instantiate our subclass.
const sceneDelegatePath = path.join(APP_DIR, "SceneDelegate.swift");
const sceneDelegateCode = `import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let appWindow = UIWindow(windowScene: windowScene)
        appWindow.rootViewController = VitrineBridgeViewController()
        window = appWindow
        appWindow.makeKeyAndVisible()
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
`;
fs.writeFileSync(sceneDelegatePath, sceneDelegateCode, "utf8");
console.log("✔ SceneDelegate now launches VitrineBridgeViewController with the native UITabBar");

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
