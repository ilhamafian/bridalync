import Capacitor

/// Reports whether this binary talks to the APNs sandbox. Debug builds use a
/// development provisioning profile; TestFlight and the App Store do not.
/// The web app is loaded from the server, so it cannot tell those builds apart.
@objc(NativePushPlugin)
public class NativePushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativePushPlugin"
    public let jsName = "NativePush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "environment", returnType: CAPPluginReturnPromise)
    ]

    @objc func environment(_ call: CAPPluginCall) {
        #if DEBUG
        call.resolve(["environment": "sandbox"])
        #else
        call.resolve(["environment": "production"])
        #endif
    }
}
