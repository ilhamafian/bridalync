import Capacitor

class BridalyncViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(NativeAuthPlugin())
        bridge?.registerPluginInstance(NativePushPlugin())
        bridge?.registerPluginInstance(NativeCalendarPlugin())
    }
}
