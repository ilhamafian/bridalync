import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit

@objc(NativeAuthPlugin)
public class NativeAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "NativeAuthPlugin"
    public let jsName = "NativeAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startWebAuth", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithApple", returnType: CAPPluginReturnPromise)
    ]

    private let callbackScheme = "bridalync"
    private var authSession: ASWebAuthenticationSession?
    private var appleController: ASAuthorizationController?
    private var pendingCall: CAPPluginCall?
    private weak var anchorWindow: UIWindow?

    @objc func startWebAuth(_ call: CAPPluginCall) {
        guard pendingCall == nil else {
            call.reject("Sign-in is already in progress.", "IN_PROGRESS")
            return
        }
        guard let urlString = call.getString("url"),
              let url = URL(string: urlString),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http" else {
            call.reject("Missing sign-in URL.", "INVALID")
            return
        }
        guard let window = bridge?.webView?.window else {
            call.reject("Could not present sign-in.", "FAILED")
            return
        }

        pendingCall = call
        anchorWindow = window

        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: callbackScheme) { [weak self] callbackURL, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.authSession = nil
                let current = self.pendingCall
                self.pendingCall = nil

                if let authError = error as? ASWebAuthenticationSessionError, authError.code == .canceledLogin {
                    current?.reject("Sign-in was cancelled.", "USER_CANCELLED")
                    return
                }
                if let error = error {
                    current?.reject(error.localizedDescription, "FAILED")
                    return
                }
                guard let callbackURL else {
                    current?.reject("Missing sign-in result.", "FAILED")
                    return
                }
                current?.resolve(["url": callbackURL.absoluteString])
            }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = false
        authSession = session

        DispatchQueue.main.async {
            if !session.start() {
                self.authSession = nil
                self.pendingCall = nil
                call.reject("Could not open Google sign-in.", "FAILED")
            }
        }
    }

    @objc func signInWithApple(_ call: CAPPluginCall) {
        guard pendingCall == nil else {
            call.reject("Sign-in is already in progress.", "IN_PROGRESS")
            return
        }
        guard let nonce = call.getString("nonce"), !nonce.isEmpty else {
            call.reject("Missing sign-in nonce.", "INVALID")
            return
        }
        guard let window = bridge?.webView?.window else {
            call.reject("Could not present sign-in.", "FAILED")
            return
        }

        pendingCall = call
        anchorWindow = window

        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = sha256Hex(nonce)

        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        appleController = controller

        DispatchQueue.main.async {
            controller.performRequests()
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchorWindow ?? bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        anchorWindow ?? bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        appleController = nil
        let call = pendingCall
        pendingCall = nil

        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let identityToken = String(data: tokenData, encoding: .utf8) else {
            call?.reject("Apple did not return a sign-in token.", "FAILED")
            return
        }

        var result: [String: String] = [
            "identityToken": identityToken,
            "user": credential.user
        ]
        if let email = credential.email, !email.isEmpty {
            result["email"] = email
        }
        if let givenName = credential.fullName?.givenName, !givenName.isEmpty {
            result["givenName"] = givenName
        }
        if let familyName = credential.fullName?.familyName, !familyName.isEmpty {
            result["familyName"] = familyName
        }
        call?.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        appleController = nil
        let call = pendingCall
        pendingCall = nil

        if let authError = error as? ASAuthorizationError, authError.code == .canceled {
            call?.reject("Sign-in was cancelled.", "USER_CANCELLED")
            return
        }
        call?.reject(error.localizedDescription, "FAILED")
    }

    private func sha256Hex(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}
