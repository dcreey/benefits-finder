// Benefits Finder — screens.
// Copyright (C) 2026 Useful AI Lab contributors. Licensed under the GNU AGPL v3.0 (see LICENSE).

import BenefitsKit
import SwiftUI

@main
struct BenefitsFinderApp: App {
    @StateObject private var model = AppModel()
    var body: some Scene {
        WindowGroup {
            RootView().environmentObject(model).environment(\.locale, model.language.locale)
        }
    }
}

enum Route: Hashable { case questions, results, detail(Program) }

struct RootView: View {
    @EnvironmentObject var model: AppModel
    @State private var path: [Route] = []
    @State private var showSettings = false

    var body: some View {
        NavigationStack(path: $path) {
            WelcomeView(start: { path.append(.questions) }, example: {
                model.answers = .example
                Task { await model.calculate(); path = [.questions, .results] }
            })
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .questions: QuestionnaireView(done: { Task { await model.calculate(); path.append(.results) } })
                case .results: ResultsView()
                case .detail(let program):
                    if let report = model.report, let r = report.result(program) { DetailView(result: r, report: report) }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }
                        .accessibilityLabel(model.t("settings.title"))
                }
            }
        }
        .sheet(isPresented: $showSettings) { SettingsView() }
        .onAppear {
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-showResults") { Task { await model.calculate(); path = [.questions, .results] } }
            if let i = args.firstIndex(of: "-showDetail"), i + 1 < args.count, let program = Program(rawValue: args[i + 1]) {
                Task { await model.calculate(); path = [.questions, .results, .detail(program)] }
            }
            if args.contains("-showQuestions") { path = [.questions] }
            if args.contains("-showSettings") { showSettings = true }
        }
    }
}

// MARK: - Welcome

struct WelcomeView: View {
    @EnvironmentObject var model: AppModel
    var start: () -> Void
    var example: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image(systemName: "checklist.checked").font(.system(size: 48)).foregroundStyle(.tint)
                Text(model.t("welcome.title")).font(.largeTitle.bold())
                Text(model.t("welcome.body")).font(.title3)
                PrivacyNote(sendsData: false)
                VStack(alignment: .leading, spacing: 8) {
                    Text(model.t("welcome.covers")).font(.headline)
                    ForEach([Program.snap, .medicaid, .chip, .acaPTC, .eitc, .ctc, .cdcc]) { p in
                        Label(model.t(p.nameKey), systemImage: "checkmark.circle").font(.subheadline)
                    }
                    Text(model.t("welcome.states")).font(.footnote).foregroundStyle(.secondary)
                }
                Button(action: start) {
                    Text(model.t("welcome.start")).frame(maxWidth: .infinity).padding(.vertical, 6)
                }.buttonStyle(.borderedProminent).controlSize(.large)
                Button(model.t("welcome.example"), action: example).frame(maxWidth: .infinity)
                CreditFooter()
            }.padding()
        }
        .navigationTitle("")
    }
}

struct PrivacyNote: View {
    @EnvironmentObject var model: AppModel
    var sendsData: Bool
    var host: String?
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: sendsData ? "exclamationmark.icloud.fill" : "lock.iphone")
                .font(.title2).foregroundStyle(sendsData ? .orange : .green)
            Text(sendsData ? model.t("privacy.sent").replacingOccurrences(of: "%@", with: host ?? "") : model.t("privacy.onDevice"))
                .font(.subheadline)
        }
        .padding().frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(sendsData ? Color.orange.opacity(0.12) : Color.green.opacity(0.10)))
    }
}

struct CreditFooter: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(model.t("credit.policyengine")).font(.footnote)
            Link(model.t("credit.link"), destination: URL(string: "https://policyengine.org")!).font(.footnote)
            Text(model.t("credit.estimate")).font(.footnote).foregroundStyle(.secondary)
        }.padding(.top, 8)
    }
}

// MARK: - Questionnaire

struct QuestionnaireView: View {
    @EnvironmentObject var model: AppModel
    var done: () -> Void
    @State private var step = 0
    private let steps = 5

    var body: some View {
        VStack(spacing: 0) {
            ProgressView(value: Double(step + 1), total: Double(steps)).padding(.horizontal)
            Form {
                switch step {
                case 0: whereSection
                case 1: whoSection
                case 2: incomeSection
                case 3: homeSection
                default: lastSection
                }
            }
            HStack {
                if step > 0 { Button(model.t("nav.back")) { step -= 1 }.buttonStyle(.bordered) }
                Spacer()
                if step < steps - 1 {
                    Button(model.t("nav.next")) { step += 1 }.buttonStyle(.borderedProminent)
                } else {
                    Button(model.t("nav.results"), action: done).buttonStyle(.borderedProminent)
                }
            }.padding()
        }
        .navigationTitle(model.t("questions.title"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private var a: Binding<Answers> { $model.answers }

    var whereSection: some View {
        Section {
            Picker(model.t("q.state"), selection: a.state) {
                ForEach(SupportedState.allCases) { Text($0.name).tag($0) }
            }
            .onChange(of: model.answers.state) { _, _ in model.answers.county = nil }
            Picker(model.t("q.county"), selection: a.county) {
                Text(model.t("q.county.unsure")).tag(String?.none)
                ForEach(OnDeviceEngine.counties(in: model.answers.state), id: \.self) { Text(Format.county($0)).tag(String?.some($0)) }
            }
        } header: { Text(model.t("q.where")) } footer: { Text(model.t("q.county.help")) }
    }

    var whoSection: some View {
        Group {
            Section(model.t("q.you")) {
                Stepper(value: a.adult1Age, in: 18...99) { LabeledContent(model.t("q.age"), value: "\(model.answers.adult1Age)") }
                Toggle(model.t("q.pregnant"), isOn: a.adult1Pregnant)
            }
            Section {
                Toggle(model.t("q.partner"), isOn: a.hasPartner)
                if model.answers.hasPartner {
                    Stepper(value: a.adult2Age, in: 18...99) { LabeledContent(model.t("q.partnerAge"), value: "\(model.answers.adult2Age)") }
                    Toggle(model.t("q.partnerPregnant"), isOn: a.adult2Pregnant)
                }
            } footer: { Text(model.t("q.partner.help")) }
            Section {
                ForEach(model.answers.childAges.indices, id: \.self) { i in
                    Stepper(value: a.childAges[i], in: 0...18) {
                        LabeledContent(model.t("q.childAge").replacingOccurrences(of: "%d", with: "\(i + 1)"), value: "\(model.answers.childAges[i])")
                    }
                }
                .onDelete { model.answers.childAges.remove(atOffsets: $0) }
                if model.answers.childAges.count < 8 {
                    Button(model.t("q.addChild")) { model.answers.childAges.append(5) }
                }
            } header: { Text(model.t("q.children")) } footer: { Text(model.t("q.children.help")) }
        }
    }

    var incomeSection: some View {
        Group {
            Section {
                MoneyField(label: model.t("q.earnings"), value: a.adult1Earnings)
                Stepper(value: a.adult1Hours, in: 0...80) { LabeledContent(model.t("q.hours"), value: "\(model.answers.adult1Hours)") }
            } header: { Text(model.t("q.yourWork")) } footer: { Text(model.t("q.earnings.help")) }
            if model.answers.hasPartner {
                Section(model.t("q.partnerWork")) {
                    MoneyField(label: model.t("q.earnings"), value: a.adult2Earnings)
                    Stepper(value: a.adult2Hours, in: 0...80) { LabeledContent(model.t("q.hours"), value: "\(model.answers.adult2Hours)") }
                }
            }
            Section {
                MoneyField(label: model.t("q.unemployment"), value: a.unemployment)
            } footer: { Text(model.t("q.unemployment.help")) }
        }
    }

    var homeSection: some View {
        Group {
            Section {
                MoneyField(label: model.t("q.rent"), value: a.rent)
                Toggle(model.t("q.heating"), isOn: a.paysHeating)
            } header: { Text(model.t("q.home")) } footer: { Text(model.t("q.heating.help")) }
            if !model.answers.childAges.isEmpty {
                Section { MoneyField(label: model.t("q.childCare"), value: a.childCare) } footer: { Text(model.t("q.childCare.help")) }
            }
            if model.answers.hasOlderAdult {
                Section { MoneyField(label: model.t("q.medical"), value: a.medical) } footer: { Text(model.t("q.medical.help")) }
            }
        }
    }

    var lastSection: some View {
        Group {
            Section { MoneyField(label: model.t("q.savings"), value: a.savings) } footer: { Text(model.t("q.savings.help")) }
            Section { Toggle(model.t("q.jobInsurance"), isOn: a.jobInsurance) } footer: { Text(model.t("q.jobInsurance.help")) }
            Section { PrivacyNote(sendsData: model.compareWithAPI, host: URL(string: model.apiAddress)?.host) }
        }
    }
}

struct MoneyField: View {
    var label: String
    @Binding var value: Int
    var body: some View {
        LabeledContent(label) {
            TextField("0", value: $value, format: .number)
                .keyboardType(.numberPad).multilineTextAlignment(.trailing).frame(maxWidth: 140)
                .overlay(alignment: .leading) { Text("$").foregroundStyle(.secondary).offset(x: -12) }
        }
    }
}

// MARK: - Results

struct ResultsView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Group {
            if let report = model.report {
                List {
                    Section {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(model.t("results.total")).font(.subheadline).foregroundStyle(.secondary)
                            Text(Format.money(report.totalAnnualValue, model.language)).font(.system(size: 40, weight: .bold))
                            Text(model.t("results.totalHelp")).font(.footnote).foregroundStyle(.secondary)
                        }.padding(.vertical, 6)
                        PrivacyNote(sendsData: false).listRowInsets(EdgeInsets())
                    }
                    let likely = report.results.filter { $0.eligibility == .likely }
                    let check = report.results.filter { $0.eligibility == .notEstimated }
                    let other = report.results.filter { $0.eligibility == .unlikely }
                    if !likely.isEmpty {
                        Section(model.t("results.likely")) { ForEach(likely) { row($0, report) } }
                    }
                    if !check.isEmpty {
                        Section(model.t("results.check")) { ForEach(check) { row($0, report) } }
                    }
                    if !other.isEmpty {
                        Section(model.t("results.unlikely")) { ForEach(other) { row($0, report) } }
                    }
                    if let comparison = model.comparison { ComparisonSection(local: report, remote: comparison) }
                    Section {
                        Text(model.t("results.periods")
                            .replacingOccurrences(of: "{snap}", with: snapMonth(report.periods.snapMonth))
                            .replacingOccurrences(of: "{medicaid}", with: "\(report.periods.medicaidYear)")
                            .replacingOccurrences(of: "{tax}", with: "\(report.periods.taxYear)")
                            .replacingOccurrences(of: "{aca}", with: "\(report.periods.acaYear)"))
                            .font(.footnote)
                        Text(model.t("results.rules").replacingOccurrences(of: "%@", with: report.engine.rulesVersion))
                            .font(.footnote).foregroundStyle(.secondary)
                        CreditFooter()
                    }
                }
            } else if model.isWorking {
                ProgressView()
            } else {
                Text(model.errorMessage ?? "")
            }
        }
        .navigationTitle(model.t("results.title"))
    }

    func row(_ r: BenefitResult, _ report: BenefitsReport) -> some View {
        NavigationLink(value: Route.detail(r.program)) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(model.t(r.program.nameKey)).font(.headline)
                    Text(statusText(r)).font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                if r.eligibility == .likely, let v = r.annualValue, v > 0 {
                    VStack(alignment: .trailing) {
                        Text(Format.money(r.showMonthly ? v / 12 : v, model.language)).font(.headline)
                        Text(model.t(r.showMonthly ? "unit.month" : "unit.year")).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .accessibilityIdentifier("result.\(r.program.rawValue)")
    }

    /// "December 2026" from "2026-12-01", in the app's language.
    func snapMonth(_ iso: String) -> String {
        let f = DateFormatter()
        f.locale = model.language.locale
        f.dateFormat = "yyyy-MM-dd"
        guard let date = f.date(from: iso) else { return iso }
        f.setLocalizedDateFormatFromTemplate("MMMMyyyy")
        return f.string(from: date)
    }

    func statusText(_ r: BenefitResult) -> String {
        switch r.eligibility {
        case .likely:
            if r.annualValue == nil || r.annualValue == 0 {
                return r.people.map { personName($0, model) }.joined(separator: ", ")
            }
            return model.t("status.likely")
        case .unlikely: return model.t("status.unlikely")
        case .notEstimated: return model.t("status.notEstimated")
        }
    }
}

@MainActor
func personName(_ ref: PersonRef, _ model: AppModel) -> String {
    let h = model.answers
    switch ref {
    case .adult(let i):
        return i == 0 ? model.t("person.you") : model.t("person.partner")
    case .child(let i):
        let age = i < h.childAges.count ? h.childAges[i] : 0
        return model.t("person.childAge").replacingOccurrences(of: "{n}", with: "\(i + 1)").replacingOccurrences(of: "{age}", with: "\(age)")
    }
}

struct DetailView: View {
    @EnvironmentObject var model: AppModel
    var result: BenefitResult
    var report: BenefitsReport

    var body: some View {
        let link = ApplyLinks.link(for: result.program, in: model.answers.state)
        List {
            Section {
                Text(model.t(result.program.summaryKey))
                if result.eligibility == .likely, let v = result.annualValue, v > 0 {
                    LabeledContent(model.t("detail.estimate"),
                                   value: Format.money(result.showMonthly ? v / 12 : v, model.language) + " " + model.t(result.showMonthly ? "unit.month" : "unit.year"))
                }
                LabeledContent(model.t("detail.status"), value: statusLabel)
                if !result.people.isEmpty {
                    LabeledContent(model.t("detail.who"), value: result.people.map { personName($0, model) }.joined(separator: ", "))
                }
            }
            Section(model.t("detail.how")) {
                ForEach(Array(result.steps.enumerated()), id: \.offset) { _, step in
                    StepRow(step: step)
                }
            }
            if !result.notes.isEmpty {
                Section(model.t("detail.assumptions")) {
                    ForEach(result.notes, id: \.self) { Text(model.t($0)).font(.footnote) }
                }
            }
            Section {
                Link(destination: link.url) {
                    Label(model.t("detail.apply").replacingOccurrences(of: "%@", with: link.site), systemImage: "arrow.up.forward.square")
                }
                if [.eitc, .ctc, .cdcc].contains(result.program) {
                    Link(model.t("detail.freeFile"), destination: ApplyLinks.freeFiling.url)
                    Link(model.t("detail.vita"), destination: ApplyLinks.freeTaxHelp.url)
                }
            } footer: { Text(model.t("detail.official")) }
            Section { CreditFooter() }
        }
        .navigationTitle(model.t(result.program.nameKey))
        .navigationBarTitleDisplayMode(.inline)
    }

    var statusLabel: String {
        switch result.eligibility {
        case .likely: return model.t("status.likely")
        case .unlikely: return model.t("status.unlikely")
        case .notEstimated: return model.t("status.notEstimated")
        }
    }
}

struct StepRow: View {
    @EnvironmentObject var model: AppModel
    var step: Step
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let p = step.person { Text(personName(p, model)).font(.caption).foregroundStyle(.secondary) }
            HStack(alignment: .firstTextBaseline) {
                Text(model.t(step.key)).font(.subheadline)
                Spacer()
                Text(value).font(.subheadline.monospacedDigit()).bold()
            }
        }
    }

    var value: String {
        switch step.value {
        case .money(let x): return Format.money(x, model.language)
        case .percent(let x): return Format.percent(x, model.language)
        case .count(let n): return "\(n)"
        case .yes(let b): return model.t(b ? "value.yes" : "value.no")
        case .text(let key): return model.t(key)
        case .none: return ""
        }
    }
}

struct ComparisonSection: View {
    @EnvironmentObject var model: AppModel
    var local: BenefitsReport
    var remote: BenefitsReport
    var body: some View {
        Section {
            PrivacyNote(sendsData: true, host: URL(string: model.apiAddress)?.host).listRowInsets(EdgeInsets())
            ForEach(local.results) { r in
                let other = remote.result(r.program)
                LabeledContent(model.t(r.program.nameKey)) {
                    Text("\(cell(r)) · \(other.map(cell) ?? "—")").font(.caption.monospacedDigit())
                }
            }
        } header: { Text(model.t("compare.title")) } footer: { Text(model.t("compare.help")) }
    }

    func cell(_ r: BenefitResult) -> String {
        if let v = r.annualValue { return Format.money(r.showMonthly ? v / 12 : v, model.language) }
        return r.eligibility == .likely ? model.t("value.yes") : model.t("value.no")
    }
}

// MARK: - Settings

struct SettingsView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section(model.t("settings.language")) {
                    Picker(model.t("settings.language"), selection: $model.language) {
                        ForEach(AppLanguage.allCases) { Text($0.name).tag($0) }
                    }.pickerStyle(.segmented)
                }
                Section {
                    Text(model.t("about.body"))
                    Text(model.t("credit.policyengine"))
                    Link("PolicyEngine", destination: URL(string: "https://policyengine.org")!)
                    Link("policyengine-us (GitHub)", destination: URL(string: "https://github.com/PolicyEngine/policyengine-us")!)
                    Link("Useful AI Lab", destination: URL(string: "https://usefulailab.org/projects/benefits-finder")!)
                    Text(model.t("about.license")).font(.footnote)
                    Link(model.t("about.source"), destination: URL(string: "https://github.com/dcreey/benefits-finder")!)
                    Link(model.t("about.licenseLink"), destination: URL(string: "https://github.com/dcreey/benefits-finder/blob/main/LICENSE")!)
                    if let e = model.engine {
                        Text(model.t("results.rules").replacingOccurrences(of: "%@", with: e.info.rulesVersion)).font(.footnote).foregroundStyle(.secondary)
                    }
                } header: { Text(model.t("about.title")) }
                Section {
                    Toggle(model.t("compare.toggle"), isOn: $model.compareWithAPI)
                    if model.compareWithAPI {
                        TextField(model.t("compare.address"), text: $model.apiAddress)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        SecureField(model.t("compare.token"), text: $model.apiToken)
                        PrivacyNote(sendsData: true, host: URL(string: model.apiAddress)?.host)
                    }
                } header: { Text(model.t("compare.title")) } footer: { Text(model.t("compare.settingsHelp")) }
            }
            .navigationTitle(model.t("settings.title"))
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(model.t("nav.done")) { dismiss() } } }
        }
        .environment(\.locale, model.language.locale)
    }
}
