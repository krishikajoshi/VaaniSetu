# VaaniSetu project specification

**Speak. Verify. Resolve.**  
Team Breaking Bad · Scaler × Wispr Flow Build for Bharat Hackathon

VaaniSetu is a mobile-first, multilingual civic grievance platform with connected citizen and simulated government officer portals. It supports nationwide complaint registration and targets validated routing scopes in Bengaluru, Hyderabad, Mumbai, Delhi, Chennai and Gandhinagar. Government integration is simulated.

## Requirements and current status

| Requirement | Current status |
|---|---|
| Responsive, voice-first reporting | Forest-green and ivory interface retained. Guided inputs, duplicate explanations, decisions and shared ticket status are available in English, Hindi, Telugu, Kannada, Tamil, Gujarati and Marathi. Optional speech services use distinct consent controls. |
| Intake, category and title | Citizens confirm the category independently of the title. Titles are optional and category changes preserve the title. Speech and analysis receipts bind the results to the reviewed input. Location clues require a grounded place reference and exclude duration, leakage and quantities. |
| Nationwide location entry | Citizens can provide address and administrative fields with an optional pin. The initial map view carries no pin. An edited field or pin invalidates its precise geocoder receipt. GPS compares the device and selected pin. |
| VaaniVerify and protected evidence | Each new report requires a separately validated photo, including when it joins an existing ticket. Individual consent, optional audio and existing photo access controls are retained. Sensitive media and notes stay with their individual report. Image reuse, photo location discrepancies and advisory vision flags are reviewed by the officer. |
| VaaniCluster | Matches active incidents by category, location anchors, token overlap on existing English translations or same-language text, and optional consented Sarvam description comparison. Citizens explicitly choose same, different or officer review. Resolved incidents stay closed and recurrence opens a new ticket. |
| VaaniRoute | 21 scope-limited mappings with official sources and dates. Automatic proposals cover specifically listed Metro assets. Each final assignment or correction requires an officer's explanation and confirmation. |
| Shared tracking and communication | VaaniTrack shows lifecycle, evidence review, proposed or assigned authority, shared updates, private replies, optional spoken status and in-app notifications. Seven languages cover the new citizen controls. |
| Resolution and reopening | An officer can record a resolution and review linked citizen feedback. Closure requires all current linked citizens to confirm. Approved reopening starts another verification and work cycle. |
| Development and release | The original application source is local. Credential-free standalone startup is exercised by HTTP smoke tests. Public repository publication and Docker runtime verification are pending. |

## Shared incident data

Migration 4 preserves the legacy ticket prefix generated from the first report, including `VS-FA704C6D`. Legacy prefix collisions receive a unique suffix. Existing reports, media, sessions, drafts and messages retain their IDs. Legacy place data is copied to each report where present. Initial and last known legacy status can be reconstructed from the saved timestamps.

- `incidents` stores the immutable public ticket, shared status, category, assignment and optional date set by an officer. `reports` stores the citizen's transcript, category and timestamp. Each report has its own place, photo findings, voice consent and replies. The first incident location remains its routing reference.
- `subscriptions` follows the citizen's report when an officer moves it. One citizen can have one report on each shared incident. `report_submissions` binds the citizen and submission key to the saved report and input fingerprint. A SQLite transaction covers report, photo, subscription and link changes.
- `report_links` records a proposed or current connection. Pending reports stay on a provisional ticket while the officer reviews them. Confirming moves the report to the shared incident. Rejecting keeps it separate. Separation restores the original ticket when available, or creates an independent ticket for a report that linked at intake.
- `incident_events` stores append-only status, link and routing decisions, including their actor, report, timestamp and reason where applicable. Application triggers protect the audit rows and ticket IDs. Citizens see shared status history through their own subscription.
- `phase4_receipts` associates previews with a particular user, upload and report input. Place receipts last two hours and bind the address, city, state, district, locality and pin. Duplicate candidate receipts last 25 minutes and bind the proposed ticket to the supporting report. The server rechecks when a candidate moves, disappears or becomes resolved.

Demo sessions are short-lived and use hashed random tokens and HttpOnly cookies. Mutations enforce same-origin requests and role checks. Provider keys stay server-side and external processing has separate consent. This instance is for synthetic or authorized demonstration data.

## VaaniRoute coverage

Sources checked 28 November 2026. A **proposal** requires the listed station name, its accepted district, a precise geocoder feature and no outstanding routing flags. An **officer reference** requires ownership or service-area confirmation. These responsibilities are scoped to the service or asset described.

| City | Metro proposal scope | Officer references by category |
|---|---|---|
| Bengaluru | Bangalore Metro Rail Corporation Limited, Jayanagar and Indiranagar. [BMRCL stations](https://english.bmrc.co.in/pd/StandeesRatecard2025.pdf) | **Water supply** BWSSB network and connections. **Electricity** BESCOM distribution and service connections. **Public transport** BMTC-operated buses. [BWSSB](https://mybwssb.org/content/about-bwssb-0) · [BESCOM](https://kla.kar.nic.in/council/house/Paperlaid/146/69.pdf) · [BMTC audit](https://saiindia.gov.in/webroot/uploads/download_audit_report/2024/BMTC-CAG-Report-English-0675eb03cefc943.49495445.pdf) |
| Hyderabad | L&T Metro Rail (Hyderabad) Limited, selected Phase I facilities at Ameerpet. The state acquisition is recorded separately from the operating company. [Operating company](https://www.ltmetro.in/contact-us) · [HMRL station list](https://hmrl.co.in/train-timings/) · [State acquisition](https://hmrl.co.in/a-historic-milestone-telangana-government-takes-full-control-of-hyderabad-metro-phase-i/) | **Water supply** HMWSSB service network. **Sanitation** GHMC solid waste and public cleaning in its municipal jurisdiction. [HMWSSB Act](https://www.indiacode.nic.in/indiacode/handle/123456789/8475?view_type=browse) · [GHMC charter](https://www.ghmc.gov.in/CitizenCharter/CitizenCharter-19.06.pdf) |
| Mumbai | Maha Mumbai Metro Operation Corporation Limited, Line 2A facilities at Lower Malad and Andheri West. [Operator](https://mmrda.maharashtra.gov.in/en/division/mmmocl/overview) · [Line 2A stations](https://mmrda.maharashtra.gov.in/en/transportmetroline2a/present-status) | **Roads** BMC-maintained municipal roads. **Water supply** BMC Hydraulic Engineer network. **Public transport** BEST-operated buses. [BMC Roads Department](https://www.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/FAQ/SANKALAN%20FAQ%20-ENGLISH%20COPY-%20MCGM%20MUMBAI.pdf) · [BMC Hydraulic Engineer](https://www.mcgm.gov.in/irj/go/km/docs/documents/Contact%20Information%20for%20MCGM/About%20Us/Administrative%20Wing/water.html) · [BEST service](https://www.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/Year%20Book%202015/English%20Year%20Book%202015%20%28PART%20II%29.pdf) |
| Delhi | Delhi Metro Rail Corporation, Rajiv Chowk and Patel Chowk facilities. [DMRC station inventory](https://backend.delhimetrorail.com/documents/5357/1_Policy_Document.pdf) · [DMRC network](https://new.delhimetrorail.com/en/network_map) | **Roads** Delhi PWD inventory. **Water supply** DJB retail network and NDMC's own distribution. Delhi Cantonment and the distinction between retail and bulk supply require review. [Delhi PWD](https://pwd.delhi.gov.in/pwd/roads-pwd) · [DJB](https://delhijalboard.delhi.gov.in/jalboard/about-us) · [NDMC](https://www.ndmc.gov.in/Departments/civil_water_supply.aspx) |
| Chennai | Chennai Metro Rail Limited, Alandur and Egmore Metro facilities. [CMRL route and station map](https://chennaimetrorail.org/wp-content/uploads/2026/11/Phase-I-II-Updated-Map_Name-change-28.07.2026.pdf) | **Water supply** CMWSSB distribution. **Drainage** Greater Chennai Corporation municipal storm-water drains. **Streetlights** GCC-maintained municipal lighting. [CMWSSB](https://tnsfc.tn.gov.in/assets/pdf/reports/en/sixth/SixthStateFin-MainReport-TEXT-English.pdf) · [GCC storm-water drains](https://www.chennaicorporation.gov.in/gcc/department/storm-water/) · [GCC Electrical Department](https://www.chennaicorporation.gov.in/gcc/department/electrical/) |
| Gandhinagar | Gujarat Metro Rail Corporation Limited, selected Phase II facilities at Infocity and Sector-1. [GMRC annual report](https://www.gujaratmetrorail.com/wp-content/uploads/2026/05/Annual-Report-for-FY-2024-2025.pdf) · [GMRC route and fares](https://www.gujaratmetrorail.com/ahmedabad/route-and-fares/) | **Sanitation** GMC solid waste and public cleaning inside municipal limits. [GMC](https://gandhinagarmunicipal.com/solid-waste-management/) |

All other city/category combinations go to manual review. Public infrastructure has nationwide intake and no catalogue mapping. Private networks, nearby infrastructure, mixed jurisdiction, missing or changed geocodes, suspicious or withdrawn evidence and conflicting citizen choices all require officer judgment. This demo uses a bounded named-asset catalogue and has no administrative polygons or full distribution-network boundaries. A geocode supports matching a specific address to a map feature. It does not prove legal ownership, physical presence or the condition of an asset. [Geoapify result types and confidence](https://apidocs.geoapify.com/docs/geocoding/).

## Phase 4 verification

The fixture set is synthetic. The matching outcome counts use `probable` as positive. Officer-review candidates count as misses for that metric, even when surfaced to the user.

| Check | Result |
|---|---|
| Duplicate matching | 18 pairs. Among 17 with known identity, 4 true positives, 9 true negatives, 1 false positive and 3 false negatives. One ambiguous pair was held for review and excluded from the binary counts. |
| Error analysis | The false positive has indistinguishable text and pin for distinct synthetic assets. Two same-issue pairs were held for review because their location was missing or inconsistent. One cross-language pair had no stored common-language text. |
| Routing | 21/21 expected outcomes. Six scoped proposals and fifteen manual outcomes, including correct source references, withheld proposals and unmapped scopes. Feature receipts are simulated in these cases. |
| Automated validation | Lint, typecheck, production build, 17 unit tests and the credential-free production smoke suite passed. |
| Existing database | A temporary copy migrated from schema 3 to 4. Both reports, related record counts and ticket `VS-FA704C6D` were preserved. SQLite reported no foreign-key violations. |
| Browser | The keyless form kept the title when the category changed. It started with a blank pin, accepted a synthetic photo and offered the existing ticket. Explicit linking showed two reports. An officer's status update appeared in the citizen portal. |
| Live Sarvam | Telugu and Hindi translation returned HTTP 200. All three cross-language pairs, including English, were probable with the returned translations. One chat batch returned HTTP 200 with `similar` for the same issue and `uncertain` for the unrelated pair. |
| Live costs | Two translations totalling 151 source characters and 175 input/9 output chat tokens. Approximately ₹0.304 before GST based on public rates and proportional character billing. Actual account deductions were not measured. [Sarvam pricing](https://docs.sarvam.ai/api/getting-started/pricing) |

Reproduce with `npm run evaluate` and review [the labelled cases](scripts/fixtures/phase4-cases.json). Unit tests use mocked transports. The production smoke suite uses temporary SQLite databases and synthetic reports. Live sample inputs and sanitized outputs are defined in [the optional Sarvam check](scripts/live-phase4.mjs). The check uses the existing key with an explicit run and invokes at most three requests.

The matcher examines up to 750 recent, category-filtered reports, then returns at most three distinct candidate tickets. The thresholds and water-symptom checks favor cautious suggestions for this demo. There has been no real-world pilot or representative accuracy measurement.

## Phase 5 lifecycle and communication (historical)

| Current stage | Permitted next stages and conditions |
|---|---|
| Received | Under verification |
| Under verification | Assigned after an officer records evidence review |
| Assigned | In progress with reviewed evidence, or Under verification if the evidence needs another review |
| In progress | Resolved, awaiting confirmation, with reviewed evidence, or Under verification if another review is needed |
| Resolved, awaiting confirmation | Closed after all currently linked citizens confirm and an officer completes evidence review and explicitly closes. Reopened after an officer approves a pending dispute. |
| Closed | Reopened after an officer approves a new citizen request |
| Reopened | Under verification. The previous estimate is retired. Further work follows the same stages. |

An assignment is internal to the demo. If an officer selected a catalogue authority, it remains a simulated assignment to that authority. Otherwise the recorded lifecycle assignment is to the simulated desk. The independent evidence review field has three states, pending, reviewed and follow-up. Routing retains its own proposal and manual review. Stage, verification and estimate changes record the person acting in the simulated role, the time and the reason. Legacy statuses map from received to Received, reviewing to Under verification, and resolved to Closed. Historical details are retained.

A citizen's latest response in the current round counts, with all earlier responses and review outcomes retained. Outstanding responses prevent closure. A current dispute is reviewed by an officer. Declining it records the reason and informs the requester, and does not register an affirmative confirmation. A closed case can receive another request or supplemental evidence. A reopened case enters verification again and requires a fresh confirmation round after a subsequent resolution. Consequential changes use structured actions and explicit confirmation. Transcribed speech supplies editable text or selects an option before submission.

Migration 5 keeps private messages bound to their existing report IDs. Shared updates belong to the incident. Access to shared text and audio follows current membership. Private text, photos, recordings and response notifications stay with their individual owners and authorized officers. Notices are generated within the SQLite transaction for new replies, lifecycle updates, assignment, link decisions and reopening outcomes. The in-app list marks items as read and links to the recipient's report.

Sarvam transcription uses a bounded WAV recording with consent. Officer audio preview is transient. Confirmed messages keep their original text and optionally cache English and each target rendering. Message and audio cache keys include the message version and target language. State and timeouts permit retry without creating multiple messages or repeating simultaneous provider requests. The cache serves seven days of speech, capped at 32 MiB. Generating speech is a citizen action. Status answers always use the latest stored fields on the selected ticket.

## Phase 5 verification

| Check | Verified result |
|---|---|
| Existing database | Applied migrations 3 → 4 → 5 in order. Private, integrity-checked backups are under the ignored data directory. The Phase 5 rehearsal and working migration preserved both reports, ticket `VS-FA704C6D`, and every pre-existing row across 20 tables. SQLite foreign-key checks passed. |
| Build and test | Lint, typecheck, production build, 24 automated tests and production smoke passed. The standalone server started and accepted typed reports with no credentials. |
| Mocked workflows | Hindi response transcription, Telugu and Kannada delivery, English translation, separate private visibility, unauthorized access denial, stored status queries, translation failure and recovery, and cached audio playback. The suite verified concurrent reuse and removed shared-message and notice access after unlinking. |
| Resolution workflows | One citizen's confirmation did not close a shared case. The officer reviewed conflicting feedback, reopened, and required a fresh round. Tests also covered explicit closure, subsequent reopen requests, rejection, and role-protected supplemental photos. |
| Mobile browser | Citizen and officer views fit the 390-pixel viewport. The Telugu citizen view also fit the 320-pixel viewport. The isolated browser flow covered typed Hindi response confirmation, lifecycle updates, Telugu tracking, resolution feedback and an unread notification linking to its report. |
| Live Sarvam | Four HTTP 200 responses using fictional Hindi speech generated locally. A 3.97-second WAV returned Hindi text. English and Telugu translations succeeded. Telugu synthesis produced a decodable 5.17-second MP3. Physical microphone capture and subjective audio quality remain manual checks. |
| Provider cost | The sample used 3.97 seconds of STT, two translations of 55 characters each, and 61 synthesized characters. At the published pay-as-you-go rates that is approximately ₹0.37 before GST. The estimate uses proportional rates. [Sarvam pricing](https://docs.sarvam.ai/api/getting-started/pricing) |

Reproduce the automated checks with `npm run test` and `npm run smoke` after building. The [live verification script](scripts/live-phase5.mjs) uses a local macOS Hindi voice and the configured key only when invoked explicitly. Voice assets from the test were temporary.

## Phase 5 file inventory

- **Added** `src/lib/track/{policy,copy,status}.ts`, `src/lib/db/{tracking,messaging,notifications}.ts`, and the endpoints under `src/app/api/{tracking,messages}`.
- **Added** `src/components/{citizen-tracking,citizen-resolution,officer-tracking,officer-compose,status-query,tracking-message,tracking-voice}.tsx`.
- **Added** `scripts/{live-phase5,smoke-phase5,test-phase5}.mjs` and `scripts/fixtures/sarvam-track-mock.mjs`.
- **Updated** `src/lib/db/{schema,repository,incidents,phase3,triage}.ts`, `src/lib/cluster/{model,match}.ts`, and `src/lib/{session,http}.ts`.
- **Updated** `src/app/{citizen,officer}/page.tsx`, `src/app/globals.css`, `src/app/api/{health,reports/[id],reports/[id]/audio}/route.ts`, and `src/components/{incident-review,report-card,report-form,photo-step,triage-step}.tsx`.
- **Updated** `scripts/{smoke,test-phase4}.mjs`, `README.md`, `PROJECT_SPEC.md` and `.env.example`.

## Phase 6B voice and verification (historical)

Schema migrations 6 and 7 add actor-scoped language and consent settings, short-lived camera challenges, simulated verification and resolution assignments, and supplemental photo evidence. The existing report and incident records keep their IDs, lifecycle and private messages. Legacy language preferences remain available as defaults.

The voice guide uses Sarvam for native speech and synthesis. It pauses or aborts playback before opening the microphone, speaks the next applicable question where the browser permits it, and leaves the original transcript editable. First-visit setup separates user-initiated browser permission requests from consent to external processing. A saved device setting records the user's choice in VaaniSetu. Hardware and site access remain under browser control.

Spoken address search forms a bounded query from stated landmarks and place names. The original complaint remains editable. Ambiguous queries, absent matches and missing address fields have visible clarification, and the selected spoken language is used for a prompt when consented Sarvam synthesis or an installed local voice is available. Consent-controlled Geoapify results fill available address fields, and changing the pin invalidates stale proof. Leaflet opens on the incident step with an OpenStreetMap basemap. A device reading centres the map without creating an incident pin. The current-position marker is separate from the incident pin. Manual fields remain visible when lookup or map tiles are unavailable. [Geoapify geocoding](https://apidocs.geoapify.com/docs/geocoding/) · [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)

Every new report needs photographic evidence. The default browser flow takes a camera frame after the citizen opens the camera and consents to share the photo. A short-lived owner-scoped challenge is consumed on upload. Capture time and optional GPS with accuracy are advisory. They do not authenticate the image, device or event. Unsafe or unavailable capture can be saved as a draft. Gallery upload is server-controlled by `VAANISETU_EVALUATION_UPLOADS=1`, off by default, and labelled evaluation-only. Gallery samples cannot qualify for remote verification.

Judges can launch with `VAANISETU_EVALUATION_UPLOADS=1 VAANISETU_AI_PROVIDER=off VAANISETU_VISION_PROVIDER=off GEOAPIFY_API_KEY= docker compose up --build`. **Take a photo** and **Upload test photo** appear together in the evidence step. The application starts with no secret keys or `.env` file. Docker Engine runtime verification is pending.

The original-audio player requests the complete authorized recording, checks the response MIME type, validates mono PCM WAV and waits for native media metadata. The owner route supports byte ranges. Officer unlock still requires permission to share and the access code. Loaded recordings are released when the player is removed or the server-supplied expiration is reached. The API denies playback after expiry. Wispr Flow remains an application-level dictation option with a focus action and device instructions. [Wispr Flow dictation guide](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation)

Correction verification used a temporary database and synthetic inputs. The browser exercised first-visit setup, permission recovery, address validation, mocked forward and reverse geocoding, both evaluation photo controls and native playback of a four-second PCM WAV. Transport tests verified MIME type, byte ranges, owner and officer access, expiry and deletion. Real camera, microphone and location grants, live provider calls and Wispr Flow itself remain separate checks.

Remote review requires a photographable complaint category, a relevant visible cue, compatible capture location and an eligible camera capture. Reuse, a visible watermark, possible manipulation or safety hazards defer review. A still frame cannot establish an outage, lamp failure or service delay. Gemini's structured response informs triage. The officer's verification, team assignment and eventual resolution are separately audited. Additional evidence stays with the citizen's own report. Field and resolution assignments are simulated.

The expanded catalogue covers water supply, municipal roads, sanitation, storm drainage, electricity, streetlights and named transport services. The precise geocode, district and explicit service or station are routing signals. Responsibility for an individual asset still requires officer review. The catalogue records each source and scope. [Bengaluru solid waste](https://bbmp.gov.in/notifications/public%20notice%20dated%2022.08.2024.pdf) · [Hyderabad TGSRTC](https://www.tgsrtc.telangana.gov.in/contact-us) · [Mumbai storm drainage](https://portal.mcgm.gov.in/irj/go/km/docs/documents/HomePage%20Data/FAQ/SANKALAN%20FAQ%20-ENGLISH%20COPY-%20MCGM%20MUMBAI.pdf) · [NDMC electrical services](https://www.ndmc.gov.in/departments/electricity_i.aspx) · [Delhi DTC](https://dtc.delhi.gov.in/dtc/services-and-time-table) · [Chennai road maintenance](https://www.chennaicorporation.gov.in/gcc/rules-and-procedure/road-maintenance/) · [Chennai solid waste](https://www.chennaicorporation.gov.in/gcc/rules-and-procedure/solid-waste-management/) · [Gandhinagar city bus schedules](https://gandhinagarmunicipal.com/buses-schedule-2/)

On 10 separate synthetic matching cases, counting `probable` as a positive, the previous rules found 3 true positives, 2 false positives, 4 true negatives and 1 false negative. The Phase 6B rules found 3 true positives, 0 false positives, 6 true negatives and 1 false negative. The missing-pin true duplicate stays in manual review. The fixture is a small regression sample. It does not estimate production accuracy.

## Phase 6C functional corrections

- Language-first onboarding uses browser permissions when a device control is clicked. External provider consent remains separate and editable.
- Location shows a device address candidate and a distinct incident pin. A precise geocoder receipt validates the actual address and can permit an omitted locality. The provided Telugu and English IIT example normalizes to `IIT Gandhinagar, Gandhinagar`.
- Seven spoken-language prompt sets are separate from the interface copy. Sarvam uses the existing model with a documented pace setting. Timing headers cover transcription, analysis, translation, synthesis and geocoding. Browser marks measure extraction and playback start. Consent-scoped SQLite receipts reuse repeated speech and text work. Fixed prompts use a bounded cache.
- Gemini assessment starts automatically with consent. Visual quality, relevance and category consistency are separate from local file checks and reuse matching. Unclear or suspicious evidence can go to field review. The complaint text controls category suggestions, and text edits invalidate earlier categories. Campus and private assets require an ownership decision. See [architecture and schema 8](ARCHITECTURE.md).
- **Next action** shows permitted officer operations. Recognized statements select an action for review and cannot commit it. Field findings, ownership, team assignment and work completion are prerequisites enforced by the server. The officer closes the case and citizens get a localized notice. Recurrences create new tickets.
- Timestamp text uses a shared deterministic IST formatter. Original-language messages and evidence remain readable. Wispr Flow dictation remains optional. The server has separate provider interfaces for a future authorized native adapter. [Wispr Flow for developers](https://wisprflow.ai/developers) · [Wispr Flow setup](https://docs.wisprflow.ai/articles/3152211871-setup-guide) · [Sarvam synthesis parameters](https://docs.sarvam.ai/api-reference/text-to-speech/convert)

### Phase 6C verification and file inventory

The production smoke suite uses local mock transports for Sarvam, Geoapify and Gemini. Compare the displayed cold and cached synthesis samples with `npm run smoke`. These timings measure the local code path. They cannot estimate live round trips or speech naturalness. A native browser played a generated 0.8-second signal from the prompt pipeline. One playback start took 46.4 ms from receiving the clip to the browser's playing event. Local extraction of the supplied address over 1,000 warm iterations measured 0.005 ms median and 0.027 ms p95. Development and production tracking rendered the same synthetic message timestamp and emitted no hydration errors during the check.

- Added `ARCHITECTURE.md`, `src/components/officer-next-action.tsx`, `src/lib/{date.ts,ai/providers.ts,ai/timing.ts,track/officer-intent.ts}` and `scripts/test-phase6c.mjs`.
- Updated the citizen and officer pages, intake, device permission, location, photo and voice components, and tracking and report cards. Removed the retired `citizen-resolution.tsx` form.
- Updated the intake, geocode, report and tracking speech routes, SQLite migration and repositories, lifecycle and tracking copy, routing and evidence policy, and Sarvam and Gemini adapters.
- Updated `README.md`, this spec, both smoke scripts, existing intake and lifecycle tests, and the mocked provider fixture.

## Phase 6D operational lifecycle

The full Telugu complaint is retained. The prior parser could split the complaint at the first sentence, treat a generic description of the college as an address and miss the native-script campus name in the following sentence. Explicitly named landmarks now take priority across the transcript. For the reported example the lookup text is `IIT Gandhinagar, Gujarat, India`. A new spoken location clears stale selection proof and cancels older incident lookups. Confirmation fills the fields from the provider response, with device position remaining a separate reference.

The officer interpreter recognizes common requests, reported findings, uncertainty and future commitments in the seven supported languages. Suggested actions reflect the current incident and recorded inspection result. The officer confirms each state change. SQLite migrations 9 and 10 add the operations records, jurisdiction decisions, citizen photo sharing and progress retry protection. Existing reviewed cases can proceed from **Routing** with a sourced ownership decision or a clearly labelled in-app simulation. Legacy active work can go back to review and receive a new assignment. A team report cannot be manufactured from legacy audit entries.

The field verification and resolution workspaces use separate demo sessions. A team accepts an assignment, starts work and submits its report. Inspection findings distinguish confirmation, issue not found and inconclusive. Resolution requires a photo before the team can submit completion. A reviewing officer closes the ticket from the actual submission, writes the review reason and notifies linked citizens. Consented repair text is translated for supported reply preferences and can be played on demand. Citizens can create a recurrence with fresh evidence and a new linked ticket. Inspection findings and field photos are limited to the authorized team and officers. Citizens can explicitly opt in to share newly staged report photos with the assigned team.

### Phase 6D file inventory

- Added `src/app/field/page.tsx`, field session and assignment routes under `src/app/api/field/`, `src/components/field-entry.tsx`, `src/lib/db/field.ts` and `src/lib/track/operations.ts`.
- Updated the officer queue, incident actions and tabs, role sessions, settings, tracking and routing APIs, citizen photo sharing and messaging, address parsing and lookup, and the SQLite migration.
- Added `scripts/test-phase6d.mjs` and `scripts/field-workflow.mjs`. Updated the smoke suites and mock transports.
- Updated `README.md`, `ARCHITECTURE.md`, `PROJECT_SPEC.md` and `.env.example`.

### Phase 6D verification

- Browser checks used isolated SQLite databases and synthetic inputs. An eligible camera fixture completed remote review and sourced institutional routing. A mock Gemini flag led to field verification and a separate in-app repair assignment. Both workflows reached officer closure after a submitted team photo and review. An inconclusive result remained under verification. The closure action stayed unavailable before completion.
- The exact officer statements were checked as text in the browser and as regression fixtures. A Telugu complaint produced the expected automatic search and populated address fields from the selected mocked Geoapify candidate. No live geocoding was performed.
- A credential-free production instance displayed the expected speech and vision fallback text. Linked citizen sessions showed shared progress and completion while keeping private replies and audio isolated. A generated three-second PCM WAV loaded and started playing in the browser. Submitting a recurrence produced a new ticket while the original stayed closed. Citizen location and field queue layouts fit the emulated 390-pixel viewport.
- The HTTP smoke suite covers role isolation, assignment idempotency, private media access, 403 gallery rejection in camera-only mode, no-photo completion rejection, inspection outcomes, notifications, SQLite migration, and WAV expiry and deletion. Live provider, physical sensor and Docker runtime checks remain in the backlog.

## Phase 7 product experience and evaluation

| Earlier workflow | Phase 7 |
| --- | --- |
| Every complaint visited the issue details screen. Analysis blocked intake navigation. | A grounded category leads straight to location. Issue details remain editable and analysis can run alongside location entry. |
| Choosing a complete geocoder result was followed by another location confirmation. | Choosing a complete result explicitly sets the incident location. Manual or incomplete places retain validation and confirmation. |
| An officer opened a tab to understand the complaint and another to find team outcomes. | The complaint and evidence appear alongside the next permitted action. The most recent team reports are in the case workspace and submissions awaiting review open by default. First-visit settings can open on demand. |
| Older updates competed with current status, and team lifecycle events appeared as citizen events. | Tracking prioritizes milestones, closure and the latest replies. Older updates remain available and team events are attributed to the responsible team. |
| The assessment displayed a collection of warning flags. | The assessment also explains visual fit, possibly unrelated evidence and the limits of still photos. Remote verification rules remain server-enforced. |

### Earlier refinement checklist

| Item | Current verification or follow-up |
| --- | --- |
| 1. Contextual permissions | Browser device controls remain gesture-driven. Regression tests cover permission recovery and simulated media capabilities. Physical grants remain a manual check. |
| 2. Automatic location | Spoken lookup, owner-bound geocoding proof, separately displayed device position and explicit incident choice. Live GPS and Geoapify remain manual checks. |
| 3. Natural conversation | Seven prompt sets include the combined issue and location question. Native-speaker and physical microphone review remain open. |
| 4. Voice latency | Browser prompt reuse and analysis during navigation. Provider timings are documented separately from mocks. |
| 5. Automatic assessment | Visible fit, unrelated signals, reuse, static-photo limits and unavailable assessment appear separately. Mocked retry and request sharing are covered. |
| 6. Camera policy | Both capture options appear in evaluation. Server smoke tests enforce camera provenance and reject gallery upload with evaluation off. |
| 7. Classification | Local and translated evidence of the complaint drive category suggestions. Regression cases include mixed-language potholes and contradictory imagery. |
| 8. Routing | Sourced catalogue, manual and institutional ownership, and the labelled simulation route remain available. Actual agency boundaries require review. |
| 9. Officer workspace | Complaint, evidence, team report and available action share the case workspace. Speech suggestions remain explicitly confirmed. |
| 10. Lifecycle | HTTP regressions cover both review paths, real persisted simulated reports, closure gates, closed filtering and linked recurrence. |
| 11. Multilingual communication | Mocked transcription, translation, audio and private versus shared delivery are covered. Native playback across physical devices remains open. |
| 12. Hydration | Deterministic IST timestamps have regression coverage. Console checks use the isolated production browser. |
| 13. Wispr readiness | Existing provider contracts and application-level Flow dictation remain available. Direct integration is pending authorized API access. |
| 14. UI and accessibility | Landing, intake, tracking, case workspace and field queue share a compact visual layout. |
| 15. Regression | Automated tests and local production smoke cover role isolation, migration and lifecycle. Physical devices, live providers and the Docker runtime remain manual. |

### Phase 7 verification and timing

- The isolated keyless browser completed a synthetic report, manual address validation, evaluation photo upload, field inspection, simulation-only routing, repair progress, completion evidence, officer closure and a recurrence with a new ticket. The browser checked desktop and phone layouts and reported no hydration or uncaught JavaScript errors along those paths.
- A second browser used mocked providers. Selecting the IIT Gandhinagar result populated Palaj and confirmed the incident location. Automatic assessment displayed the unrelated-photo and suspicious-evidence labels, and the report submitted successfully.
- Lint, typecheck, the standalone production build, 37 tests and the production smoke suite passed. The smoke suite exercised mocked provider recovery, cache behavior, saved WAV retrieval and expiry, audio byte ranges, private and shared messages, blocked closure, duplicate linking and the existing database migrations.
- A local run of 1,000 warm extractions of the supplied Telugu text measured 0.017 ms median and 0.022 ms p95. The final smoke run measured mocked intervals of 0.34 ms for transcription, 0.50 ms for analysis, 0.33 ms for translation, 0.64 ms for geocoding and 0.14 ms for a cold synthesis response. These are local test observations. Live provider latency remains pending authorized access.
- The standalone app is ready for local, keyless judging. Docker build, startup and volume persistence need a Docker-enabled host. Real deployment requires organization-scoped accounts, as the current authorized roles are open demo sessions.

## Phase 7B acceptance corrections

- Global access to all three simulated workspaces, compact settings, grounded titles, conservative hostel and district extraction, and a citizen-owned recovery path for partial translation or summary.
- Explicit received-stage review for a compound officer instruction, photo requirements for confirmed inspections, separate repair progress and completion controls, historical AI advisories, consistent simulation routing and officer-only closure.
- Publication requires team authorization and explicit officer approval. A linked citizen accesses the completion image through their own report. The public closure note is entered separately from the audit reason. Existing closures remain as saved.
- Message renders use bounded automatic polling, durable attempts and owner-checked playback. The status assistant uses the reply language and stored event times, with links to approved evidence and recurrence.
- Schema 11 migrates additively. Regression entry points are `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` and `npm run smoke`. The smoke test uses isolated SQLite databases and provider transports. [Walkthrough and troubleshooting](README.md#phase-7b-acceptance-walkthrough).

### Phase 7B verification

- Lint, typecheck and the keyless production build passed. The automated suite passed 43 of 43 tests and the production smoke suite passed 15 checks. The smoke suite used synthetic data and mocked provider transports. It covered cross-language linking, private replies, shared updates and a new recurrence ticket after closure.
- In an isolated production browser session, a resolution team submitted separate progress and completion reports. The completion photo became visible to the citizen after the officer approved publication at closure. A consented update loaded a synthetic 0.8-second MP3 automatically. Playback started on user action and metadata persisted after reload. The Telugu status assistant returned the recorded closure time and approved evidence link. The tested citizen layout fit the emulated phone viewport without horizontal overflow or observed hydration errors.
- The development database reported schema version 11 and zero foreign-key violations. The historical example was checked read-only and remained closed. Live providers, physical mobile sensors, desktop Wispr dictation and Docker runtime remain unverified in this phase.

### Phase 7B file inventory

- Portal pages, shared navigation, intake and location controls, officer action and routing controls, field submission forms, tracking cards, reply player and status assistant.
- Report intake, enrichment and completion-evidence APIs, field submission API, message and audio APIs, tracking API and SQLite schema, work, field, messaging and tracking modules.
- Grounded intake, location parsing and geocoding, workflow intent and ticket-status interpretation, MP3 verification, Phase 7B regression cases, existing smoke suites and a synthetic MP3 fixture.

## Phase 7D targeted corrections

Duplicate review distinguishes strong potential matches from nearby issues that need an officer. It offers a receipt-scoped preview for explicitly eligible photos, distinguishes identical files from advisory Gemini comparisons, and preserves citizen choice. Officer suggestions use the current stage and valid actions. Field roles remain separate, and cleared evidence flags stay in history. Progress and completion audio retain independent controls and caches. The status assistant reports both the recorded completion submission and closure time when relevant and links only to approved evidence.

Regression coverage is in `scripts/test-phase7d.mjs` and the production smoke suite. Lint, typecheck, 48 automated tests, the keyless production build and 16 smoke checks passed. An isolated Chrome run verified duplicate linking, officer and team selection, approved photo publication, two independently cached mock audio clips and the multi-part status answer at phone width. Schema 12 passed on synthetic migration fixtures. The read-only development check reported schema 11, zero foreign-key violations and both protected tickets still closed. Live scene-comparison accuracy, physical mobile devices and Docker runtime require separate validation.

## Refinement backlog

- Verify live Geoapify and Gemini with authorized synthetic examples and configured keys. Review visual assessment errors and add independently labelled genuine and suspicious evidence.
- Repeat the supplied Telugu address and officer statements with physical microphones and live Sarvam after authorization. Confirm the candidate's pin and scope from the live geocoder and sample more campus and landmark phrasing.
- Recheck field camera permissions and MP3 playback on physical Android and iOS. Replace open demo roles with authenticated, organization-scoped roles before any real operational use.
- Test physical camera and microphone, real device location permissions, browser autoplay, mixed-language dictation and Telugu synthesis on mobile and desktop. Recheck retained WAV playback on Safari and mobile browsers.
- Test official desktop dictation with Wispr Flow Pro in both roles. Use the [official first-dictation instructions](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation).
- Review prompt naturalness, mixed-language speech and the remaining officer labels with native speakers. Collect a controlled live latency sample only with approval.
- Expand duplicate evaluation with independently labelled field examples and confirm agency service boundaries.
- Validate Docker runtime and persistence, then publish the public repository after separate instruction.

## Phase 4 file inventory

- **Added** `src/lib/cluster/{model,match,copy,semantic}.ts`, `src/lib/routing/{catalogue,route}.ts`, `src/lib/location/{clues,names}.ts`, and `src/lib/db/{incidents,phase4-receipts,triage}.ts`.
- **Added** `src/app/api/triage/route.ts`, `src/app/api/incidents/[id]/route.ts`, and `src/components/{triage-step,incident-review}.tsx`.
- **Added** `scripts/{source-imports,evaluate-phase4,live-phase4,test-phase4}.mjs` and `scripts/fixtures/phase4-cases.json`.
- **Updated** `src/lib/db/{schema,sqlite,repository,phase3}.ts`, `src/lib/location/geocoder.ts`, `src/lib/intake/details.ts`, and `src/lib/ai/sarvam.ts`.
- **Updated** `src/app/api/{geocode,health,intake/[task],photos/[id],reports,reports/[id]}/route.ts`, `src/app/{citizen,officer}/page.tsx`, `src/app/globals.css`, and `src/components/{report-form,report-card,location-step,ui}.tsx`.
- **Updated** `scripts/{smoke,test-intake}.mjs`, `.env.example`, `docker-compose.yml`, `package.json`, `README.md`, and `PROJECT_SPEC.md`.
