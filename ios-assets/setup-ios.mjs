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


/* 3. Native floating glass capsule. UIKit owns this control; selected icon alone turns violet. */
const viewControllerPath = path.join(APP_DIR, "ViewController.swift");
const viewControllerCode = `import UIKit
import Capacitor

final class ViewController: CAPBridgeViewController {
    private let capsule = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
    private let stack = UIStackView()
    private var tabButtons: [UIButton] = []
    private let destinations = ["home", "search", "playlists", "settings"]
    private let symbols = ["house.fill", "magnifyingglass", "music.note.list", "slider.horizontal.3"]
    private let titles = ["Home", "Search", "Playlists", "Settings"]
    private var selectedIndex = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        capsule.translatesAutoresizingMaskIntoConstraints = false
        capsule.clipsToBounds = true
        capsule.layer.cornerRadius = 29
        capsule.layer.borderWidth = 1
        capsule.layer.borderColor = UIColor.white.withAlphaComponent(0.13).cgColor
        view.addSubview(capsule)

        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .horizontal
        stack.alignment = .fill
        stack.distribution = .fillEqually
        stack.spacing = 2
        capsule.contentView.addSubview(stack)

        for index in destinations.indices {
            let button = UIButton(type: .system)
            var config = UIButton.Configuration.plain()
            config.image = UIImage(systemName: symbols[index])?.withTintColor(.white, renderingMode: .alwaysOriginal)
            config.attributedTitle = AttributedString(titles[index], attributes: AttributeContainer([
                .foregroundColor: UIColor.white,
                .font: UIFont.systemFont(ofSize: 10, weight: .semibold)
            ]))
            config.imagePlacement = .top
            config.imagePadding = 4
            config.contentInsets = NSDirectionalEdgeInsets(top: 7, leading: 2, bottom: 5, trailing: 2)
            button.configuration = config
            button.tag = index
            button.addTarget(self, action: #selector(selectTab(_:)), for: .touchUpInside)
            stack.addArrangedSubview(button)
            tabButtons.append(button)
        }
        NSLayoutConstraint.activate([
            capsule.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 14),
            capsule.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -14),
            capsule.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8),
            capsule.heightAnchor.constraint(equalToConstant: 66),
            stack.leadingAnchor.constraint(equalTo: capsule.contentView.leadingAnchor, constant: 5),
            stack.trailingAnchor.constraint(equalTo: capsule.contentView.trailingAnchor, constant: -5),
            stack.topAnchor.constraint(equalTo: capsule.contentView.topAnchor, constant: 3),
            stack.bottomAnchor.constraint(equalTo: capsule.contentView.bottomAnchor, constant: -3)
        ])
        updateSelection()
    }

    @objc private func selectTab(_ sender: UIButton) {
        selectedIndex = sender.tag
        updateSelection()
        let destination = destinations[selectedIndex]
        let script = "document.querySelector('[data-view=\\\"\\(destination)\\\"]')?.click();"
        bridge?.webView?.evaluateJavaScript(script)
    }

    private func updateSelection() {
        for (index, button) in tabButtons.enumerated() {
            var config = button.configuration ?? UIButton.Configuration.plain()
            let iconColor = index == selectedIndex
                ? UIColor(red: 0.65, green: 0.53, blue: 0.98, alpha: 1)
                : UIColor.white
            config.image = UIImage(systemName: symbols[index])?.withTintColor(iconColor, renderingMode: .alwaysOriginal)
            button.configuration = config
            button.backgroundColor = index == selectedIndex
                ? UIColor.white.withAlphaComponent(0.10)
                : .clear
            button.layer.cornerRadius = 22
        }
    }
}
`;
fs.writeFileSync(viewControllerPath, viewControllerCode, "utf8");

// 3b. Make the storyboard instantiate our custom Capacitor bridge controller.
// Without this, UIKit can keep loading the stock controller and the web CSS
// hides its own navigation, leaving an empty black area at the bottom.
const storyboardPath = path.join(APP_DIR, "Base.lproj", "Main.storyboard");
if (!fs.existsSync(storyboardPath)) {
  throw new Error("Main.storyboard introuvable : impossible de connecter le contrôleur natif Vitrine.");
}
let storyboard = fs.readFileSync(storyboardPath, "utf8");
if (!storyboard.includes('customClass="ViewController"')) {
  storyboard = storyboard.replace(
    /customClass="(?:CAPBridgeViewController|ViewController)"/,
    'customClass="ViewController"'
  );
}
if (!/customClass="ViewController"[^>]*customModule="App"/.test(storyboard)) {
  storyboard = storyboard.replace(
    /customClass="ViewController"(?![^>]*customModule=)/,
    'customClass="ViewController" customModule="App" customModuleProvider="target"'
  );
}
if (!storyboard.includes('customClass="ViewController"')) {
  throw new Error("Le contrôleur Vitrine n'a pas pu être affecté au storyboard.");
}
fs.writeFileSync(storyboardPath, storyboard, "utf8");
console.log("✔ Main.storyboard connecté à ViewController (capsule native)");

console.log("✔ Native floating Vitrine capsule configured");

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
