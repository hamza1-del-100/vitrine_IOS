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


/* 3. Apple's native iOS tab bar + Capacitor 8.5 UIScene wiring.
 * Keep UITabBar's default appearance untouched so iOS 26 supplies its own Liquid Glass.
 */
const nativeControllerCode = String.raw\`final class VitrineBridgeViewController: CAPBridgeViewController, UITabBarDelegate {
    private let nativeTabBar = UITabBar()
    private let destinations = ["home", "search", "playlists", "settings"]

    override func viewDidLoad() {
        super.viewDidLoad()

        nativeTabBar.translatesAutoresizingMaskIntoConstraints = false
        nativeTabBar.delegate = self
        nativeTabBar.tintColor = UIColor(red: 0.65, green: 0.53, blue: 0.98, alpha: 1)
        nativeTabBar.unselectedItemTintColor = .white
        nativeTabBar.items = [
            UITabBarItem(title: "Home", image: UIImage(systemName: "house"), selectedImage: UIImage(systemName: "house.fill")),
            UITabBarItem(title: "Search", image: UIImage(systemName: "magnifyingglass"), selectedImage: UIImage(systemName: "magnifyingglass")),
            UITabBarItem(title: "Playlists", image: UIImage(systemName: "music.note.list"), selectedImage: UIImage(systemName: "music.note.list")),
            UITabBarItem(title: "Settings", image: UIImage(systemName: "slider.horizontal.3"), selectedImage: UIImage(systemName: "slider.horizontal.3"))
        ]

        // No custom blur, background, corner radius, clipping, or capsule constraints:
        // UIKit/iOS 26 owns the tab bar's native appearance and Liquid Glass material.
        view.addSubview(nativeTabBar)
        NSLayoutConstraint.activate([
            nativeTabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            nativeTabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            nativeTabBar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            nativeTabBar.heightAnchor.constraint(equalToConstant: 49)
        ])

        nativeTabBar.items?.enumerated().forEach { $0.element.tag = $0.offset }
        nativeTabBar.selectedItem = nativeTabBar.items?.first
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        view.bringSubviewToFront(nativeTabBar)
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let index = item.tag
        guard destinations.indices.contains(index) else { return }
        let destination = destinations[index]
        let script = "document.querySelector('[data-view=\\"\\(destination)\\"]')?.click();"
        bridge?.webView?.evaluateJavaScript(script, completionHandler: nil)
    }
}\`;

const configuredAppDelegate = fs.readFileSync(appDelegatePath, "utf8");
if (!configuredAppDelegate.includes("final class VitrineBridgeViewController")) {
  fs.appendFileSync(appDelegatePath, "\\n" + nativeControllerCode + "\\n", "utf8");
}

// Capacitor 8.5+ uses UIScene. Its official template creates the bridge from SceneDelegate.
const sceneDelegatePath = path.join(APP_DIR, "SceneDelegate.swift");
const sceneDelegateCode = \`import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = VitrineBridgeViewController()
        window?.makeKeyAndVisible()
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
\`;
fs.writeFileSync(sceneDelegatePath, sceneDelegateCode, "utf8");

// Register SceneDelegate.swift in the generated Xcode App target.
// Merely writing the Swift file is not enough: Xcode must compile it.
const projectPath = path.join(IOS_DIR, "App", "App.xcodeproj", "project.pbxproj");
if (!fs.existsSync(projectPath)) throw new Error("Xcode project.pbxproj is missing");
let project = fs.readFileSync(projectPath, "utf8");
if (!project.includes("SceneDelegate.swift")) {
  const fileRefId = "A10000000000000000000001";
  const buildFileId = "A10000000000000000000002";
  const appRef = project.match(/^([\\t ]*)([A-F0-9]{24}) \\/\\* AppDelegate\\.swift \\*\\/ = \\{isa = PBXFileReference;[^\\n]*\\};/m);
  const appBuild = project.match(/^([\\t ]*)([A-F0-9]{24}) \\/\\* AppDelegate\\.swift in Sources \\*\\/ = \\{isa = PBXBuildFile;[^\\n]*\\};/m);
  const appGroupChild = project.match(/^([\\t ]*)([A-F0-9]{24}) \\/\\* AppDelegate\\.swift \\*\\/,?$/m);
  const appSourceChild = project.match(/^([\\t ]*)([A-F0-9]{24}) \\/\\* AppDelegate\\.swift in Sources \\*\\/,?$/m);
  if (!appRef || !appBuild || !appGroupChild || !appSourceChild) {
    throw new Error("Could not safely register SceneDelegate.swift in the Xcode project");
  }
  project = project.replace(appRef[0], appRef[0] + "\\n" + appRef[1] + fileRefId + " /* SceneDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = SceneDelegate.swift; sourceTree = \\"<group>\\"; };");
  project = project.replace(appBuild[0], appBuild[0] + "\\n" + appBuild[1] + buildFileId + " /* SceneDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = " + fileRefId + " /* SceneDelegate.swift */; };");
  project = project.replace(appGroupChild[0], appGroupChild[0] + "\\n" + appGroupChild[1] + fileRefId + " /* SceneDelegate.swift */,");
  project = project.replace(appSourceChild[0], appSourceChild[0] + "\\n" + appSourceChild[1] + buildFileId + " /* SceneDelegate.swift in Sources */,");
  fs.writeFileSync(projectPath, project, "utf8");
  console.log("✔ SceneDelegate.swift registered in the Xcode App target");
}

// The scene delegate creates the window in code, so remove any storyboard scene entry.
let scenePlist = fs.readFileSync(plistPath, "utf8");
scenePlist = scenePlist.replace(/\\s*<key>UISceneStoryboardFile<\\/key>\\s*<string>[^<]*<\\/string>/, "");
if (!scenePlist.includes("<key>UIApplicationSceneManifest</key>")) {
  const manifest = \`\\t<key>UIApplicationSceneManifest</key>
\\t<dict>
\\t\\t<key>UIApplicationSupportsMultipleScenes</key>
\\t\\t<false/>
\\t\\t<key>UISceneConfigurations</key>
\\t\\t<dict>
\\t\\t\\t<key>UIWindowSceneSessionRoleApplication</key>
\\t\\t\\t<array>
\\t\\t\\t\\t<dict>
\\t\\t\\t\\t\\t<key>UISceneConfigurationName</key>
\\t\\t\\t\\t\\t<string>Default Configuration</string>
\\t\\t\\t\\t\\t<key>UISceneDelegateClassName</key>
\\t\\t\\t\\t\\t<string>$(PRODUCT_MODULE_NAME).SceneDelegate</string>
\\t\\t\\t\\t</dict>
\\t\\t\\t</array>
\\t\\t</dict>
\\t</dict>
\`;
  scenePlist = scenePlist.replace("</dict>\\n</plist>", manifest + "</dict>\\n</plist>");
}
fs.writeFileSync(plistPath, scenePlist, "utf8");
console.log("✔ Native iOS tab bar, scene manifest, and Xcode target wiring configured");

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
