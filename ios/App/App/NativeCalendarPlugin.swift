import Capacitor
import EventKit
import UIKit

/// Reads and writes the device calendar for the iOS app. The web app cannot
/// do this; the server only tells the app which bookings to mirror.
@objc(NativeCalendarPlugin)
public class NativeCalendarPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeCalendarPlugin"
    public let jsName = "NativeCalendar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorizationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "upsertEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteMissing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listEvents", returnType: CAPPluginReturnPromise)
    ]

    private let store = EKEventStore()
    private let defaultsKey = "bridalync.appleCalendarEventIds"
    private let listLimit = 500

    @objc func authorizationStatus(_ call: CAPPluginCall) {
        call.resolve(["status": statusName()])
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        let finish: (Bool, Error?) -> Void = { granted, _ in
            call.resolve(["status": granted ? "authorized" : self.statusName()])
        }

        if #available(iOS 17.0, *) {
            store.requestFullAccessToEvents(completion: finish)
        } else {
            store.requestAccess(to: .event, completion: finish)
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        guard let url = URL(string: UIApplication.openSettingsURLString) else {
            call.reject("Could not open Settings.", "FAILED")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { _ in
                call.resolve(["ok": true])
            }
        }
    }

    @objc func upsertEvents(_ call: CAPPluginCall) {
        guard statusName() == "authorized" else {
            call.reject("Calendar access was not granted.", "DENIED")
            return
        }
        guard let range = dateRange(from: call) else {
            call.reject("Missing calendar dates.", "INVALID")
            return
        }

        let payloads = dictionaries(call, key: "events")
        DispatchQueue.main.async {
            do {
                guard let calendar = self.store.defaultCalendarForNewEvents else {
                    call.reject("No calendar is available on this iPhone.", "NO_CALENDAR")
                    return
                }

                var map = self.loadMap()
                for item in payloads {
                    guard
                        let key = self.stringValue(item["key"]),
                        let title = self.stringValue(item["title"]),
                        let startRaw = self.stringValue(item["start"]),
                        let endRaw = self.stringValue(item["end"]),
                        let urlRaw = self.stringValue(item["url"]),
                        let start = self.parseDate(startRaw),
                        let end = self.parseDate(endRaw),
                        let url = URL(string: urlRaw)
                    else { continue }

                    let event = self.findEvent(key: key, map: map, range: range)
                        ?? EKEvent(eventStore: self.store)
                    if event.calendar == nil {
                        event.calendar = calendar
                    }
                    event.title = title
                    event.notes = self.stringValue(item["notes"]) ?? ""
                    event.location = self.stringValue(item["location"])
                    event.startDate = start
                    event.endDate = end > start ? end : start.addingTimeInterval(3600)
                    event.url = url
                    try self.store.save(event, span: .thisEvent, commit: true)
                    if let identifier = event.eventIdentifier {
                        map[key] = identifier
                    }
                }
                self.saveMap(map)
                call.resolve(["ok": true])
            } catch {
                call.reject("Could not update Apple Calendar.", "FAILED")
            }
        }
    }

    @objc func deleteMissing(_ call: CAPPluginCall) {
        guard statusName() == "authorized" else {
            call.reject("Calendar access was not granted.", "DENIED")
            return
        }
        guard let range = dateRange(from: call) else {
            call.reject("Missing calendar dates.", "INVALID")
            return
        }

        let keep = Set(strings(call, key: "keys"))
        DispatchQueue.main.async {
            do {
                var map = self.loadMap()
                let predicate = self.store.predicateForEvents(
                    withStart: range.0,
                    end: range.1,
                    calendars: nil
                )
                for event in self.store.events(matching: predicate) {
                    guard let key = self.eventKey(event), !keep.contains(key) else { continue }
                    try self.store.remove(event, span: .thisEvent, commit: false)
                    map.removeValue(forKey: key)
                }
                try self.store.commit()
                let stale = map.keys.filter { key in
                    guard !keep.contains(key), let identifier = map[key] else { return false }
                    return self.store.event(withIdentifier: identifier) == nil
                }
                for key in stale {
                    map.removeValue(forKey: key)
                }
                self.saveMap(map)
                call.resolve(["ok": true])
            } catch {
                call.reject("Could not update Apple Calendar.", "FAILED")
            }
        }
    }

    @objc func listEvents(_ call: CAPPluginCall) {
        guard statusName() == "authorized" else {
            call.reject("Calendar access was not granted.", "DENIED")
            return
        }
        guard let range = dateRange(from: call) else {
            call.reject("Missing calendar dates.", "INVALID")
            return
        }

        DispatchQueue.main.async {
            let predicate = self.store.predicateForEvents(
                withStart: range.0,
                end: range.1,
                calendars: nil
            )
            var listed: [[String: String]] = []
            for event in self.store.events(matching: predicate) {
                if listed.count >= self.listLimit { break }
                if event.isAllDay || event.status == .canceled { continue }
                if event.hasRecurrenceRules { continue }
                if let identifier = event.eventIdentifier, identifier.contains("/RID") {
                    continue
                }
                if self.eventKey(event) != nil { continue }
                let title = event.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                guard !title.isEmpty, let start = event.startDate, let end = event.endDate else {
                    continue
                }
                let id = event.calendarItemExternalIdentifier ?? event.eventIdentifier
                guard let id, !id.isEmpty else { continue }
                listed.append([
                    "id": id,
                    "title": title,
                    "start": self.isoString(start),
                    "end": self.isoString(end)
                ])
            }
            call.resolve(["events": listed])
        }
    }

    private func statusName() -> String {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17.0, *) {
            switch status {
            case .fullAccess:
                return "authorized"
            case .notDetermined:
                return "notDetermined"
            case .restricted:
                return "restricted"
            default:
                return "denied"
            }
        }
        switch status {
        case .authorized:
            return "authorized"
        case .notDetermined:
            return "notDetermined"
        case .restricted:
            return "restricted"
        default:
            return "denied"
        }
    }

    private func dateRange(from call: CAPPluginCall) -> (Date, Date)? {
        guard
            let startRaw = call.getString("start"),
            let endRaw = call.getString("end"),
            let start = parseDate(startRaw),
            let end = parseDate(endRaw),
            start < end
        else { return nil }
        return (start, end)
    }

    private func dictionaries(_ call: CAPPluginCall, key: String) -> [[String: Any]] {
        let value = call.options[key]
        let items: [Any]
        if let array = value as? [Any] {
            items = array
        } else if let array = value as? NSArray {
            items = array.compactMap { $0 }
        } else {
            items = []
        }
        return items.compactMap { item in
            if let dict = item as? [String: Any] { return dict }
            guard let dict = item as? NSDictionary else { return nil }
            var result: [String: Any] = [:]
            for (rawKey, rawValue) in dict {
                guard let key = rawKey as? String else { continue }
                result[key] = rawValue
            }
            return result
        }
    }

    private func strings(_ call: CAPPluginCall, key: String) -> [String] {
        let value = call.options[key]
        let items: [Any]
        if let array = value as? [Any] {
            items = array
        } else if let array = value as? NSArray {
            items = array.compactMap { $0 }
        } else {
            items = []
        }
        return items.compactMap { stringValue($0) }
    }

    private func stringValue(_ value: Any?) -> String? {
        guard let value, !(value is NSNull) else { return nil }
        guard let string = value as? String else { return nil }
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private func parseDate(_ value: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = withFraction.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: value)
    }

    private func isoString(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }

    private func eventKey(_ event: EKEvent) -> String? {
        guard let url = event.url, url.scheme == "bridalync", url.host == "bookings" else {
            return nil
        }
        let parts = url.path.split(separator: "/").map(String.init)
        guard parts.count == 2, !parts[0].isEmpty, Int(parts[1]) != nil else { return nil }
        return "\(parts[0])/\(parts[1])"
    }

    private func findEvent(key: String, map: [String: String], range: (Date, Date)) -> EKEvent? {
        if let identifier = map[key], let event = store.event(withIdentifier: identifier) {
            return event
        }
        let predicate = store.predicateForEvents(withStart: range.0, end: range.1, calendars: nil)
        return store.events(matching: predicate).first { eventKey($0) == key }
    }

    private func loadMap() -> [String: String] {
        UserDefaults.standard.dictionary(forKey: defaultsKey) as? [String: String] ?? [:]
    }

    private func saveMap(_ map: [String: String]) {
        UserDefaults.standard.set(map, forKey: defaultsKey)
    }
}
