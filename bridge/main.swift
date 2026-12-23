import Foundation
import EventKit
import CryptoKit

// MARK: - Output models (contract v1)

struct BridgeError: Codable {
    let code: String
    let message: String
    let hint: String
}

struct CalendarDescriptor: Codable {
    let id: String
    let title: String
    let source: String
    let colorHex: String?
}

struct CalendarEventOutput: Codable {
    let instanceId: String
    let seriesId: String?
    let isRecurring: Bool
    let calendarId: String
    let calendarName: String
    let title: String
    let startISO: String
    let endISO: String
    let isAllDay: Bool
    let eventStatus: String          // confirmed | tentative | canceled | none
    let participantStatus: String    // organizer | accepted | tentative | declined | pending | unknown
    let availability: String         // busy | free | tentative | unavailable | notSupported
    let notesText: String?
    let changeFingerprint: String
}

struct CalendarsResponse: Codable {
    let ok: Bool
    let authorizationStatus: String
    let calendars: [CalendarDescriptor]?
    let error: BridgeError?
}

struct EventsResponse: Codable {
    let ok: Bool
    let authorizationStatus: String
    let date: String?
    let timeZone: String?
    let events: [CalendarEventOutput]?
    let error: BridgeError?
}

// MARK: - Helpers

func authStatusName(_ status: EKAuthorizationStatus) -> String {
    switch status {
    case .notDetermined: return "notDetermined"
    case .restricted: return "restricted"
    case .denied: return "denied"
    case .fullAccess: return "fullAccess"
    case .writeOnly: return "writeOnly"
    @unknown default: return "unknown(\(status.rawValue))"
    }
}

func eventStatusName(_ status: EKEventStatus) -> String {
    switch status {
    case .confirmed: return "confirmed"
    case .tentative: return "tentative"
    case .canceled: return "canceled"
    case .none: return "none"
    @unknown default: return "none"
    }
}

func participantStatusName(for event: EKEvent) -> String {
    if let attendees = event.attendees, let me = attendees.first(where: { $0.isCurrentUser }) {
        switch me.participantStatus {
        case .accepted: return "accepted"
        case .tentative: return "tentative"
        case .declined: return "declined"
        case .pending: return "pending"
        default: return "unknown"
        }
    }
    if let organizer = event.organizer, organizer.isCurrentUser {
        return "organizer"
    }
    return "organizer"
}

func availabilityName(_ availability: EKEventAvailability) -> String {
    switch availability {
    case .busy: return "busy"
    case .free: return "free"
    case .tentative: return "tentative"
    case .unavailable: return "unavailable"
    case .notSupported: return "notSupported"
    @unknown default: return "notSupported"
    }
}

func cgColorToHex(_ color: CGColor?) -> String? {
    guard let color = color,
          let rgb = color.converted(to: CGColorSpaceCreateDeviceRGB(), intent: .defaultIntent, options: nil),
          let comps = rgb.components, comps.count >= 3 else {
        return nil
    }
    let r = Int(round(max(0, min(1, comps[0])) * 255))
    let g = Int(round(max(0, min(1, comps[1])) * 255))
    let b = Int(round(max(0, min(1, comps[2])) * 255))
    return String(format: "#%02X%02X%02X", r, g, b)
}

func sha256Short(_ input: String) -> String {
    let digest = SHA256.hash(data: Data(input.utf8))
    return digest.map { String(format: "%02x", $0) }.joined().prefix(16).description
}

func emitJSON<T: Encodable>(_ payload: T, outPath: String?, exitCode: Int32) -> Never {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    let data = (try? encoder.encode(payload)) ?? Data("{\"ok\":false}".utf8)
    if let outPath {
        try? data.write(to: URL(fileURLWithPath: outPath))
    } else {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
    exit(exitCode)
}

// MARK: - CLI Argument Parsing

let args = CommandLine.arguments
var listCalendars = false
var dateString: String? = nil
var calendarIdFilter: Set<String>? = nil
var outPath: String? = nil

var i = 1
while i < args.count {
    switch args[i] {
    case "--list-calendars":
        listCalendars = true
    case "--date":
        if i + 1 < args.count { dateString = args[i + 1]; i += 1 }
    case "--calendar-ids":
        if i + 1 < args.count {
            let raw = args[i + 1]
            let ids = raw.split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            calendarIdFilter = Set(ids)
            i += 1
        }
    case "--out":
        if i + 1 < args.count { outPath = args[i + 1]; i += 1 }
    default:
        break
    }
    i += 1
}

// MARK: - EventKit Access

let store = EKEventStore()
var status = EKEventStore.authorizationStatus(for: .event)

if status == .notDetermined {
    let sem = DispatchSemaphore(value: 0)
    store.requestFullAccessToEvents { _, _ in
        sem.signal()
    }
    _ = sem.wait(timeout: .now() + 30)
    status = EKEventStore.authorizationStatus(for: .event)
}

guard status == .fullAccess else {
    let err = BridgeError(
        code: status == .restricted ? "CALENDAR_PERMISSION_RESTRICTED" : "CALENDAR_PERMISSION_DENIED",
        message: "EventKit calendar access has not been granted (status: \(authStatusName(status))).",
        hint: "Allow calendar access for Obsidian or the calendar bridge in System Settings → Privacy & Security → Calendars."
    )
    if listCalendars {
        emitJSON(CalendarsResponse(ok: false, authorizationStatus: authStatusName(status), calendars: nil, error: err), outPath: outPath, exitCode: 2)
    } else {
        emitJSON(EventsResponse(ok: false, authorizationStatus: authStatusName(status), date: nil, timeZone: nil, events: nil, error: err), outPath: outPath, exitCode: 2)
    }
}

let allCalendars = store.calendars(for: .event)

if listCalendars {
    let descriptors = allCalendars
        .map {
            CalendarDescriptor(
                id: $0.calendarIdentifier,
                title: $0.title,
                source: $0.source?.title ?? "Local",
                colorHex: cgColorToHex($0.cgColor)
            )
        }
        .sorted { ($0.source, $0.title) < ($1.source, $1.title) }
    emitJSON(
        CalendarsResponse(ok: true, authorizationStatus: authStatusName(status), calendars: descriptors, error: nil),
        outPath: outPath,
        exitCode: 0
    )
}

// MARK: - Resolve Date Window

let cal = Calendar.current
let targetDate: Date
if let dateString = dateString {
    let parts = dateString.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3,
          let parsed = cal.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else {
        let err = BridgeError(
            code: "INVALID_ARGUMENTS",
            message: "Invalid date format: \(dateString). Expected YYYY-MM-DD.",
            hint: "Example: --date 2026-12-21"
        )
        emitJSON(EventsResponse(ok: false, authorizationStatus: authStatusName(status), date: nil, timeZone: nil, events: nil, error: err), outPath: outPath, exitCode: 3)
    }
    targetDate = parsed
} else {
    targetDate = Date()
}

let startOfDay = cal.startOfDay(for: targetDate)
let endOfDay = cal.date(byAdding: .day, value: 1, to: startOfDay) ?? targetDate

let isoDay = ISO8601DateFormatter()
isoDay.formatOptions = [.withFullDate]
isoDay.timeZone = cal.timeZone

let isoLocal = ISO8601DateFormatter()
isoLocal.formatOptions = [.withInternetDateTime]
isoLocal.timeZone = cal.timeZone

let isoUTC = ISO8601DateFormatter()
isoUTC.formatOptions = [.withInternetDateTime]
isoUTC.timeZone = TimeZone(secondsFromGMT: 0)

let selectedCalendars: [EKCalendar]
if let filter = calendarIdFilter {
    selectedCalendars = allCalendars.filter { filter.contains($0.calendarIdentifier) }
} else {
    selectedCalendars = allCalendars
}

let ekEvents: [EKEvent]
if selectedCalendars.isEmpty {
    ekEvents = []
} else {
    let predicate = store.predicateForEvents(withStart: startOfDay, end: endOfDay, calendars: selectedCalendars)
    ekEvents = store.events(matching: predicate).sorted {
        if $0.startDate != $1.startDate { return $0.startDate < $1.startDate }
        return ($0.title ?? "") < ($1.title ?? "")
    }
}

let outputs: [CalendarEventOutput] = ekEvents.map { ev in
    let calId = ev.calendar.calendarIdentifier
    let extId = ev.calendarItemExternalIdentifier ?? ev.eventIdentifier ?? UUID().uuidString
    let occDate = ev.occurrenceDate ?? ev.startDate ?? startOfDay
    let occUTC = isoUTC.string(from: occDate)
    let instanceId = "\(calId)|\(extId)|\(occUTC)"

    let isRecurring = ev.hasRecurrenceRules || ev.isDetached
    let seriesId: String? = isRecurring ? "\(calId)|\(extId)" : nil

    let title = (ev.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let safeTitle = title.isEmpty ? "(Untitled)" : title
    let startUTC = isoUTC.string(from: ev.startDate)
    let endUTC = isoUTC.string(from: ev.endDate)
    let evStatus = eventStatusName(ev.status)
    let partStatus = participantStatusName(for: ev)
    let fingerprint = sha256Short("\(safeTitle)|\(startUTC)|\(endUTC)|\(evStatus)|\(partStatus)")

    return CalendarEventOutput(
        instanceId: instanceId,
        seriesId: seriesId,
        isRecurring: isRecurring,
        calendarId: calId,
        calendarName: ev.calendar.title,
        title: safeTitle,
        startISO: isoLocal.string(from: ev.startDate),
        endISO: isoLocal.string(from: ev.endDate),
        isAllDay: ev.isAllDay,
        eventStatus: evStatus,
        participantStatus: partStatus,
        availability: availabilityName(ev.availability),
        notesText: ev.notes,
        changeFingerprint: fingerprint
    )
}

emitJSON(
    EventsResponse(
        ok: true,
        authorizationStatus: authStatusName(status),
        date: isoDay.string(from: startOfDay),
        timeZone: cal.timeZone.identifier,
        events: outputs,
        error: nil
    ),
    outPath: outPath,
    exitCode: 0
)
