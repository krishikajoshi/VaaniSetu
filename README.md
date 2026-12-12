# VaaniSetu

**Speak. Verify. Resolve.**

**One Civic Problem. One Ticket. Multiple Citizen Voices.**

**Team Breaking Bad** · Scaler × Wispr Flow Build for Bharat Hackathon, Round 2

**Theme** · Public infrastructure and civic services

VaaniSetu is a multilingual, voice-first civic grievance prototype. Citizens describe an issue, confirm where it happened and attach evidence. Reports about the same physical problem can share one ticket while keeping each citizen’s report separate. Simulated officers and field teams take the case from evidence review through inspection, repair and closure.

**Stack** · Next.js App Router · React · TypeScript · Node.js · SQLite · Docker Compose · Leaflet / OpenStreetMap

[Live website](https://vaanisetu-production.up.railway.app) · [Run locally with Docker](#quick-start-for-judges) · [How it works](#end-to-end-workflow) · [Technical architecture](#technical-architecture) · [Validation](#testing-and-validation)

![VaaniSetu homepage with the report, officer and field navigation and seven-language strip](docs/screenshots/homepage.jpg)

*VaaniSetu homepage, captured from the running application. The scene in the hero is an [illustration](public/neighborhood-voice.jpg).*

## Live hosted demo

**Website:** https://vaanisetu-production.up.railway.app

The hosted prototype runs on Railway with persistent SQLite storage and configured Sarvam AI, Geoapify and Gemini integrations. Judges do not need to provide their own API keys to use the hosted demo.

Use fictional reports and authorized demonstration media only. Officer and field-team roles are simulated, with no actual government dispatch. Hosted availability depends on Railway and provider quotas.

## Quick start for judges

From the repository root, start the demo with Docker Engine and Compose running.

```sh
docker compose up
```

Open [VaaniSetu on port 3000](http://127.0.0.1:3000). Compose builds the image when needed, binds the app to loopback and stores reports and evidence in the named `vaanisetu-data` volume. The core demo starts without API keys, an environment file or a separate database installation. Evaluation photo uploads are enabled by default in Compose. Use **Upload test photo** with an authorized demo image.

Choose **Report an issue** and enter the citizen demo. Choose **Use browser dictation** if available and consented, or type a report. Continue through the officer and field demo roles to see how it is resolved. Use fictional details and authorized demo media across all three roles.

| Goal | How |
| --- | --- |
| Force a keyless run from a shell that already has provider settings | `VAANISETU_AI_PROVIDER=off VAANISETU_VISION_PROVIDER=off VAANISETU_CLUSTER_SEMANTICS=off GEOAPIFY_API_KEY= docker compose up` |
| Demonstrate camera-only evidence in Compose | `VAANISETU_EVALUATION_UPLOADS=0 docker compose up` |
| Run locally without Docker | Use Node.js 26.12.1, then `npm ci` and `npm run dev`. Set `VAANISETU_EVALUATION_UPLOADS=1` on the dev command if you need evaluation uploads. |
| Enable optional AI and geocoding | Configure provider keys privately as described under [Optional providers](#optional-providers). |

## The problem

Reporting a pothole or water leak often starts with a form that assumes the citizen can type in the form’s language and already knows the address and responsible department. Several reports can describe the same problem in different words. Photos help officers assess the issue, while uncertain location or ownership can delay a decision. After reporting, citizens still need to see who is acting, what the team found and when the case was closed.

## The idea

A voice report becomes an editable complaint with a suggested category. The citizen confirms the incident location and supplies a photo. VaaniSetu looks for plausible active matches, then a citizen or officer makes the linking decision. The shared ticket carries the inspection, repair and closure history back to each linked citizen.

### Multilingual reporting example

These fictional reports describe the same type of problem.

**Hindi**

> हमारे कॉलेज के पास सड़क पर एक बड़ा गड्ढा है। इसकी वजह से आने-जाने वाले लोगों को बहुत परेशानी हो रही है। कृपया इसे ठीक करवाइए।

**Telugu**

> మా కాలేజీ దగ్గర రోడ్డు మీద పెద్ద గుంత ఉంది. దాని వల్ల వాహనాలకు చాలా ఇబ్బందిగా ఉంది. దయచేసి దాన్ని బాగు చేయండి.

**English meaning**

> There is a large pothole on the road near our college, causing inconvenience to road users. Please arrange for its repair.

VaaniSetu can suggest **Roads** and a title such as **Road pothole**. With Sarvam enabled and consented, officers can read an English translation alongside the editable original-language report. Both citizens would still need to identify which college and confirm the incident location. They can then attach separate photos. If the descriptions, confirmed locations and other evidence point to the same active defect, VaaniCluster can suggest a shared ticket. Confirmation is explicit, and uncertain links can go to an officer.

Supported languages are **Hindi, Telugu, Kannada, Tamil, Gujarati, Marathi and English**. Interface, spoken and reply languages can be selected independently. The planned demo video will primarily use Hindi narration and Hindi voice reporting. [Recorded validation coverage](#testing-and-validation)

## End-to-end workflow

Green marks citizen and application steps, blue marks simulated officer decisions, and gold marks field-team work.

```mermaid
flowchart TD
    A["Citizen speaks or types"] --> B["Transcribe if needed, classify and edit the complaint"]
    B --> C["Confirm incident location and attach a photo"]
    C --> D["VaaniVerify checks evidence"]
    D --> E["VaaniCluster suggests possible active matches"]
    E --> F{"Citizen reviews the match"}
    F -->|Same issue, eligible and confirmed| G["Link the report to a shared ticket"]
    F -->|Different issue or no candidate| H["File a new ticket"]
    F -->|Unsure| I["File with a pending link for officer review"]
    G --> J{"Officer reviews case and evidence"}
    H --> J
    I --> Z["Officer confirms or rejects the pending link"]
    Z --> J
    J -->|Eligible camera evidence| K["Officer approves remote verification"]
    J -->|On-site check needed| L["Officer assigns field verification"]
    J -->|More evidence needed| Q["Citizen adds evidence to the existing ticket"]
    Q --> J
    L --> M["Verification team accepts, inspects and submits findings"]
    M --> N["Officer reviews findings"]
    N -->|Inconclusive or issue not found| J
    N -->|Findings approved| R["VaaniRoute proposal and officer jurisdiction confirmation"]
    K --> R
    R --> S["Officer assigns a resolution team"]
    S --> T["Team accepts, starts work and posts progress"]
    T --> U["Team submits completion report and required photo"]
    U --> V["Officer reviews completion and explicitly closes the case"]
    V --> W["VaaniTrack shows status and preferred-language updates"]
    W --> X["Show before and after evidence when authorized"]
    W --> Y["If the issue recurs, file a new ticket with fresh evidence"]

    classDef citizen fill:#e6f3e9,stroke:#4b795e,color:#18382a
    classDef officer fill:#e8f0f8,stroke:#5b7896,color:#1f3551
    classDef team fill:#faf0d7,stroke:#97733b,color:#422f18
    class A,B,C,D,E,F,G,H,I,Q,W,X,Y citizen
    class J,K,L,N,R,S,V,Z officer
    class M,T,U team
```

## Three demo portals

![Live demo-access page with citizen, simulated officer and Field Operations entry points](docs/screenshots/demo-portals.jpg)

*The running app’s demo-access screen. Field Operations offers separate verification and resolution team workspaces.*

| Portal | What to try |
| --- | --- |
| **Citizen** | Speak or type, review the transcript, confirm the location and stage a photo. Save an incomplete draft if needed. Choose how to handle duplicate candidates. Under **My reports**, follow the shared ticket, read private replies, ask status questions and view authorized repair evidence. |
| **Simulated officer** | Review the complaint, evidence and proposed links. Type or dictate an instruction to get a context-aware action suggestion, then confirm the decision. Request evidence or assign inspection, record jurisdiction, assign a repair, review completion and close the case explicitly. |
| **Field Operations** | Enter the verification or resolution workspace and independently accept a team assignment. Verification teams submit findings. Resolution teams post progress and submit a completion report with a required photo. The officer reviews the submission. |

For a **keyless end-to-end demo**, file a fictional complaint with a manual address and an evaluation photo. Assign field verification, submit and approve the team’s findings, select **Simulation only · VaaniSetu demo repair desk**, then assign a resolution team. Submit a repair report with an evaluation photo. Authorize photo sharing as the team and approve publication as the officer to show the before-and-after view on the linked citizen’s ticket. Evaluation photos are ineligible for remote verification.

## Core modules

| Module | Inputs and processing | Output and limits |
| --- | --- | --- |
| **VaaniVerify** | Validates and re-encodes a photo, strips EXIF, checks for exact reuse and possible similarity, and considers camera and GPS signals. With consent and Gemini configured, adds advisory visual findings. | Evidence cues for officer review. A match, GPS reading or AI advisory cannot establish authenticity or where an image was taken. |
| **VaaniCluster** | Compares active incidents by category, confirmed location, landmark and asset clues, contradictions, and same-language text or saved English translations. Optional Sarvam comparison and eligible paired Gemini review require separate consent. | Ranks plausible candidates with approximate location, status, first report date and report count. Nearby defects can remain separate. Exact file reuse adds no independent corroboration. |
| **VaaniRoute** | Uses scoped, sourced mappings with confirmed location and service context. An officer can instead record a publicly sourced owner, send the case to manual review, or choose the simulation-only desk. | Records a jurisdiction decision and rationale. Assignments stay inside the demo. [Coverage and sources](PROJECT_SPEC.md#vaaniroute-coverage) |
| **VaaniTrack** | Reads stored lifecycle events, notifications, estimates and scoped messages. Consented visible updates prepare and cache preferred-language translations and speech when Sarvam is configured. | Shows the shared timeline, private replies and authorized evidence. The status assistant distinguishes work report submission from officer closure and uses dates recorded on the ticket. |

Default local matching settings are a 180 m candidate radius, a 30-day window and a 0.52 lexical threshold. The allowed ranges are 30–500 m, 1–90 days and 0.35–0.90. Road defects use tighter proximity checks, so two potholes on the same road can qualify as separate incidents. See the variables in [`.env.example`](.env.example).

## Voice and provider options

| Input path | What happens |
| --- | --- |
| **In-app recording with Sarvam** | The browser captures audio after microphone permission. With processing consent, the server sends a bounded PCM WAV clip to Sarvam for transcription. Code-mixed speech is supported by the configured model. The citizen reviews and can correct the transcript. |
| **Browser dictation** | Uses the browser’s speech recognition with its separate permission and consent. This path works without VaaniSetu provider keys on supported browsers. The browser may use its own online speech service. |
| **Wispr Flow desktop dictation** | Use **Dictate with Wispr Flow** to focus an editable field, invoke the installed app with its configured shortcut, then review the inserted text. Flow has no native API integration in this prototype. [Wispr Flow dictation guide](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation) |
| **Typing** | Type directly into the same editable fields. Manual input remains available when speech is unsupported or unavailable. |

### Credential-free and configured operation

| Feature | Without provider keys | With provider configuration and consent |
| --- | --- | --- |
| Reporting | Three portals, browser dictation where supported, manual input, editable text and rule-based classification | Sarvam transcription, structured analysis, English translation and synthesized prompts |
| Location | Device GPS in supported browsers, manual address and incident pin selection, a Leaflet map with OpenStreetMap tiles when reachable | Geoapify India-filtered address search and reverse geocoding |
| Evidence | Camera or labelled evaluation uploads as configured, local decoding and validation, exact-reuse and possible similarity checks | Gemini advisory photo assessment and consented comparison for eligible duplicate candidates |
| Matching and routing | Local duplicate matching, scoped routing suggestions and simulated officer jurisdiction decisions | Optional Sarvam description comparison and precise Geoapify receipts that can support routing |
| Resolution and tracking | Team workflows, persisted evidence, shared status, original replies, grounded text status answers and officer-approved photo display | Sarvam translation and cached spoken updates in the citizen’s selected reply language |

### Optional providers

Create the private file only if it does not already exist.

```sh
(umask 077; cp .env.example .env.local)
```

Edit the ignored `.env.local` locally. Use server-side secrets for the keys. Keep values out of the repository and screenshots.

| Provider or option | Settings |
| --- | --- |
| Sarvam speech, translation and analysis | `VAANISETU_AI_PROVIDER=sarvam` and `SARVAM_API_KEY` |
| Enhanced description comparison | `VAANISETU_CLUSTER_SEMANTICS=sarvam` with the Sarvam key. Local matching is the default. |
| Geoapify | `GEOAPIFY_API_KEY` |
| Gemini | `VAANISETU_VISION_PROVIDER=gemini` and `GEMINI_API_KEY` |
| Officer playback of an explicitly shared original recording | `VAANISETU_DEMO_AUDIO_ACCESS_CODE` with a separate random 24–256 character value, shared only with authorized demo officers |

Restart `npm run dev` to apply local settings. For Docker, pass the private file to Compose.

```sh
docker compose --env-file .env.local up
```

The Sarvam adapters use `saaras:v4`, `sarvam-translate:v1`, `bulbul:v4-flash` and `sarvam-105b-conversations`. The application limits recording length to 28 seconds and times out upstream Sarvam requests after 18 seconds. Its budget per service allows eight calls per session user per minute, 24 per instance per minute and 160 per instance per UTC day. Provider quotas, billing and data terms apply. [Sarvam authentication](https://docs.sarvam.ai/api-reference/authentication) · [Pricing and limits](https://docs.sarvam.ai/api/getting-started/pricing) · [Transcription](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) · [Translation](https://docs.sarvam.ai/api-reference/text/translate-text) · [Synthesis](https://docs.sarvam.ai/api-reference/text-to-speech/convert) · [Chat completions](https://docs.sarvam.ai/api/token-factory/chat-completions)

The Gemini adapter uses `gemini-3.1-flash-lite` for advisory assessment and eligible comparisons. Optional Sarvam description comparison uses up to three short pairs and applies best-effort redaction of emails, phone numbers and URLs. It excludes structured coordinates, photo bytes and audio. Geoapify requests are rate-limited and use the configured account’s credits. [Gemini model](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) · [Gemini terms and pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) · [Sarvam embedding access reference](https://docs.sarvam.ai/api/token-factory/models/embeddinggemma-2) · [Geoapify credit costs](https://www.geoapify.com/pricing-details/)

## Technical architecture

The Next.js server hosts same-origin route handlers and server-side adapters. Leaflet loads OpenStreetMap tiles in the browser when a map is opened.

```mermaid
flowchart TD
    MIC["Browser microphone, camera and GPS"] --> C["Citizen portal"]
    SPEECH["Browser speech recognition"] --> C
    FLOW["Wispr Flow desktop text input"] --> C
    FLOW --> O["Simulated officer portal"]
    MIC -->|Audio capture| O
    MIC -->|Audio and photo capture| F
    F["Field Operations portal"] --> UI
    C --> UI["React and TypeScript interface"]
    O --> UI
    C --> MAP["Leaflet map"]
    MAP --> OSM["OpenStreetMap raster tiles"]
    UI --> NEXT["Next.js App Router"]
    NEXT --> INTAKE["/api/intake/* · /api/geocode · /api/photos/*"]
    NEXT --> SUBMIT["/api/triage · /api/reports/* · /api/drafts"]
    NEXT --> CASE["/api/incidents/* · /api/tracking/* · /api/messages/* · /api/field/*"]
    INTAKE --> I["Intake and location services"]
    INTAKE --> V["VaaniVerify"]
    SUBMIT --> VC["VaaniCluster"]
    SUBMIT --> STORE["SQLite repositories and migrations"]
    SUBMIT --> R["VaaniRoute"]
    CASE --> R
    CASE --> T["VaaniTrack and field operations"]
    I -.->|Optional and consented| SAR["Sarvam speech, translation, synthesis and analysis"]
    VC -.->|Optional description comparison| SAR
    T -.->|Optional and consented| SAR
    I -.->|Optional and consented| GEO["Geoapify"]
    V -.->|Optional assessment with consent| GEM["Gemini"]
    VC -.->|Eligible photos with consent| GEM
    I --> STORE
    V --> STORE
    VC --> STORE
    R --> STORE
    T --> STORE
    STORE --> VOL["Persistent Compose volume at /app/data"]
```

The address picker keeps the device location separate from the confirmed incident pin. Offline suggestions cover India’s 36 states and Union Territories. District, locality and city remain editable. There is no bundled LGD hierarchy or boundary dataset. Map views show OpenStreetMap attribution. The app has no bulk tile download or offline tile cache. [Leaflet](https://leafletjs.com/reference-1.9.4.html) · [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/) · [Geoapify geocoding](https://apidocs.geoapify.com/docs/geocoding/) · [National Portal directory](https://www.india.gov.in/services/state) · [Government LGD catalogue](https://data.gov.in/catalog/local-government-directory-lgd)

### Technical execution sequence

```mermaid
sequenceDiagram
    participant C as Citizen browser
    participant A as Next.js API routes
    participant P as Optional provider adapters
    participant D as SQLite
    participant O as Officer browser
    participant F as Field team browser

    C->>C: Record, dictate or type and review editable text
    opt In-app recording with configured Sarvam and consent
        C->>A: POST /api/intake/transcribe with WAV
        A->>P: Transcribe the bounded clip
        A->>D: Store an expiring owner-scoped speech receipt
        A-->>C: Transcript and detected language
    end
    C->>C: Classify locally and extract explicit place clues
    opt Consented provider services are available
        C->>A: POST /api/intake/analyze or /api/geocode
        A->>P: Request Sarvam enrichment or Geoapify lookup
        A->>D: Store eligible results and owner-bound receipts
        A-->>C: Editable analysis or address candidates
    end
    C->>C: Confirm the incident location
    C->>A: POST /api/photos with an authorized photo
    A->>A: Validate and re-encode the photo locally
    A->>D: Stage owner-scoped evidence
    opt Gemini assessment is configured and consented
        C->>A: POST /api/photos/{id} to assess
        A->>P: Request advisory visual assessment
        A->>D: Save findings on the staged photo
    end
    C->>A: POST /api/triage for duplicate and routing preview
    A->>D: Read active reports, location clues and consent flags
    A->>A: Rank plausible matches with local checks
    opt A configured comparison is eligible and consented
        A->>P: Compare descriptions or the opted-in photo pair
    end
    A-->>C: Candidate decisions and triage receipt
    C->>A: POST /api/reports with explicit confirmation
    alt Eligible same-issue choice
        A->>D: Attach the separate report to a shared ticket
    else New, different or unsure
        A->>D: Create a ticket and record a pending link if unsure
    end
    O->>A: POST /api/tracking for review and verification
    opt Officer assigns field verification
        F->>A: POST /api/field/{team}/{id}/update to accept, start and report findings
        O->>A: POST /api/tracking to review the findings
    end
    O->>A: POST /api/incidents/{id} to confirm jurisdiction
    O->>A: POST /api/tracking to assign resolution
    F->>A: POST /api/field/{team}/{id}/update to accept, start and post progress
    F->>A: POST /api/field/{team}/{id}/photo and submit completion via update
    A->>D: Persist progress, completion and scoped evidence
    O->>A: POST /api/tracking to review and explicitly close the case
    A->>D: Persist closure, notices and any approved photo publication
    C->>A: GET /citizen?view=tracking for timeline, updates and evidence links
    C->>A: POST /api/tracking/status/{id} for a ticket-specific answer
    A->>D: Read scoped status, events and evidence access
    opt Visible update with sender and recipient consent
        C->>A: POST /api/messages/{id} to prepare or reuse reply audio
        A->>P: Translate or synthesize only when required
        A->>D: Store the result by message revision and language
    end
    C->>A: GET /api/messages/{id}/audio or /api/reports/{id}/completion
    A->>D: Recheck access and retrieve the saved media
    A-->>C: Scoped media, when available
```

[Database lifecycle, roles and safeguards](ARCHITECTURE.md) · [Project specification and phase history](PROJECT_SPEC.md)

### Project structure

```text
VaaniSetu/
|-- src/
|   |-- app/                 # Homepage, demo entry and three portal pages
|   |   `-- api/             # Same-origin intake, evidence, triage and lifecycle routes
|   |-- components/          # Reporting, settings, map, case review and tracking UI
|   `-- lib/
|       |-- ai/             # Sarvam adapters, browser speech and audio validation
|       |-- intake/         # Local classification, language copy and recording formats
|       |-- location/       # Spoken place parsing, GPS checks and Geoapify
|       |-- verify/         # Image validation, hashes, policy and Gemini adapter
|       |-- cluster/        # Candidate ranking and optional comparisons
|       |-- routing/        # Scoped authority catalogue and routing logic
|       |-- track/          # Lifecycle policy, status replies and officer intent
|       |-- db/             # SQLite migrations, repositories and access checks
|       `-- experience/     # Device controls, preferences and localized prompts
|-- public/                  # App assets, including the audio capture worklet
|-- scripts/                 # Test fixtures, production launcher and smoke checks
|-- docs/screenshots/         # Captures from the running application
|-- Dockerfile                # Standalone build and runtime image
|-- docker-compose.yml        # Loopback port, health check and persistent volume
|-- .env.example              # Optional runtime settings
|-- ARCHITECTURE.md
`-- PROJECT_SPEC.md
```

## Privacy, trust and recovery

- **Permissions and consent.** The browser asks for microphone, camera or GPS access when the feature is used. External speech, geocoding and vision have separate opt-ins. Complaint-handling photo consent covers reviewing officers and authorized assigned teams. Sharing a duplicate preview and allowing paired photo comparison each require separate permission. A preview is a small metadata-free JPEG scoped to the citizen’s unexpired triage receipt, the matching draft and an eligible active case.
- **Location and photo limits.** A device GPS check compares its position with the incident pin using a 200 m radius expanded by reported accuracy. A sample with accuracy worse than 250 m is insufficient. GPS disagreement is a review signal. The app accepts JPEG, PNG and WebP up to 8 MiB and 32 megapixels, re-encodes the photo with a longest edge of 1,920 pixels, and clears staged EXIF coordinates on submission. Camera capture uses a one-time challenge. Staged uploads and drafts expire after eight hours. Citizen photo storage is capped at 100 MiB per instance.
- **Media and role boundaries.** Original audio retention is opt-in for up to eight hours, with owner deletion and separately authorized, code-gated officer playback. Generated reply MP3s are cached per language and message revision for up to seven days within a 32 MiB cache. Assignment access is scoped to the accepted team and permitted media. Completion photo publication requires team authorization and explicit officer approval at closure. The citizen’s evidence endpoint checks report ownership and shared-ticket membership.
- **Human decisions and simulated access.** A report submission is explicit and replay-safe. Officers can confirm, reject or reverse links with an audit reason, review conflicting jurisdiction or evidence, and approve closure. Demo role selection is open and intended for fictional or authorized data. There is no production authentication or government dispatch integration.

| If you see | Continue with |
| --- | --- |
| Speech recognition or a sensor is unavailable | Type, enter the address manually or check site permissions in localhost or HTTPS. Save a draft when a photo cannot be taken safely. |
| Transcription or translation fails | Keep or edit the original text. Retry configured enrichment when available. |
| Location search or a provider is unavailable | Confirm the manual address and pin. Local classification, photo checks and matching still run. |
| The photo is rejected or evidence is inconclusive | Use a supported image within the size limit. Officers can request a follow-up or assign field verification. |
| The match or jurisdiction is uncertain | Choose **Unsure** for possible links, or have the officer review the responsible authority. Use the simulation desk for this demo when appropriate. |
| Audio is pending or playback fails | Keep the eligible update visible for processing. Use **Load audio** for cached playback or retry after an error. The original reply remains readable. |
| The case is waiting for another role | Follow **Next action** to the appropriate demo workspace. The assigned role must accept and complete its own step. |

## Testing and validation

| Evidence | Recorded result |
| --- | --- |
| **Phase 7D automated and synthetic checks** | 48 automated tests and 16 production smoke checks passed. Lint, TypeScript, credential-free production build and startup passed. Provider transport tests used mocks. [Phase 7D results](PROJECT_SPEC.md#phase-7d-targeted-corrections) |
| **Phase 8A Docker runtime** | Docker build and healthy container startup were verified on Apple Silicon. Recreating the container preserved the submitted complaint, photo and original audio. |
| **Phase 8A live integration checks** | Telugu transcription with configured Sarvam ran inside Docker. Retry recovered English translation. Device GPS and Geoapify address lookup were exercised. Configured Gemini returned an advisory photo assessment. |
| **Phase 8A keyless browser workflow** | Supported browser dictation in Telugu was used to submit a complaint without VaaniSetu provider credentials. |
| **Round 2 release baseline** | Published application commit `56d2fc2`. [GitHub repository](https://github.com/Sanjay18255/VaaniSetu) |

Automated coverage includes all seven language configurations, provider request contracts, matching and recurrence, role and evidence boundaries, and the simulated field and closure lifecycle. Live validation covers specific Telugu scenarios and a hosted Hindi-English complaint lifecycle tested on 30 November 2026.

The hosted test demonstrated:

- Hindi-English mixed speech recognition and English translation.
- GPS-assisted reverse geocoding and interactive maps.
- Live camera capture and evaluation photo uploads.
- Gemini assessment of relevant and unrelated photographs.
- English voice instructions across officer and field-team workspaces.
- Simulated inspection, authority routing, repair assignment and officer closure.
- English-to-Hindi progress and completion updates with audio playback.
- Approved before-and-after evidence and a voice-based ticket status assistant.

Automatic officer action suggestions and transcription and translation quality require further improvement. Live cloud duplicate matching, Gemini duplicate comparison accuracy, physical mobile validation, persistence across cloud redeployment and production load behavior remain unverified.

```sh
npm run lint
npm run test
npm run typecheck
npm run evaluate
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/evaluate-phase6b.mjs
npm run build
npm run smoke
npm start
```

Smoke tests run against the standalone production build on loopback with a temporary database. Evaluation scripts use labelled synthetic cases. [Matching fixtures](scripts/fixtures/phase4-cases.json) · [Voice and verification fixtures](scripts/fixtures/phase6b-holdout.json)

Consent-gated provider routes expose processing intervals through `Server-Timing`; local mock timings measure the test path. [Regression and evaluation history](PROJECT_SPEC.md#phase-7-product-experience-and-evaluation)

## Design decisions for judges

- **Independent languages.** Citizens can speak in the language most comfortable for them and choose another for the interface or replies. Editable transcripts keep the citizen in control of the submitted wording.
- **One ticket with separate reports.** A shared lifecycle keeps progress consistent across linked citizens while receipts, evidence and private replies stay scoped.
- **Location and description before photo comparison.** Combining independent clues narrows active candidates and bounds optional provider calls. Visual resemblance cannot settle a location contradiction.
- **Advisory AI and conditional inspection.** Officers decide when evidence supports remote review or when a team should inspect. Scope-limited routing keeps coverage gaps visible.
- **Small, reproducible runtime.** SQLite and Compose package an end-to-end demo. Server-side keys, browser dictation and local fallbacks let judges try the main workflow with their own connectivity and permissions.

## Limitations and roadmap

The prototype uses simulated roles and a limited sourced authority catalogue. It has no real government dispatch, native Wispr Flow API, validated municipal pilot or production scalability claim. Speech recognition depends on language, browser and provider availability. Photo checks cannot authenticate arbitrary images. A public Railway demonstration is operational for the tested workflows.

If shortlisted for Round 3, priorities are stronger Indian-language accuracy and accessibility, measured reliability and performance, pilot feasibility with civic partners, official integration planning, and production authentication and deployment safeguards. Native Wispr Flow integration depends on authorized API access.
