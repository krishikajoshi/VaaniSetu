# VaaniSetu architecture

## Intake and evidence

The Next.js App Router hosts the citizen, officer and field operations portals and their same-origin API routes. A browser gesture opens the requested microphone, camera or location sensor. Processing consent is stored separately from browser grants. Sensor permission, sharing a photo, retaining audio and allowing external processing are independent decisions.

The speech provider contracts in `src/lib/ai/providers.ts` separate transcription, translation, synthesis and complaint analysis. Sarvam supplies the current adapters. Transcription returns normalized text and detected language. The interface, spoken and reply settings remain independent. Voice prompts are allowlisted per language. Fixed prompts are cached in memory, while owner-scoped, expiring receipts reuse repeated transcript and complaint analysis results. Translation and analysis run in parallel. Timing headers report server-side phases and the browser marks extraction and media startup. Wispr Flow currently inserts text through its application-level dictation workflow. Adding a native adapter will require authorized documentation, credentials, consent wording and an isolated transport test.

Geoapify receives a normalized address query or an explicitly requested coordinate lookup, with separate consent. Named landmarks are examined across the full transcript. The original text remains available for review. A spoken location request cancels older lookups, and choosing a returned candidate populates the incident address and pin. The temporary device marker and reverse-geocoded candidate are distinct from the incident pin. A precise result issues an owner-scoped receipt bound to the incident pin and returned fields. Missing locality is permitted for a confirmed precise result.

The camera issues an owner-scoped, one-use capture challenge. Evaluation gallery uploads require the server setting `VAANISETU_EVALUATION_UPLOADS=1`. Optional Gemini findings inform review. File decoding and duplicate hashes are local checks. The evidence policy keeps camera provenance, GPS suitability, visual findings and the officer’s decision separate. Original recordings are owner-scoped or explicitly shareable and expire after eight hours.

## Officer lifecycle

| Stage or decision | Server requirement |
| --- | --- |
| Received → under verification | Authorized simulated officer records a decision |
| Remote verification | An officer checks compatible, eligible camera evidence |
| Field verification | An officer assigns a verification team. The team claims and starts the assignment, then reports confirmed, issue not found or inconclusive. The officer reviews the recorded outcome. |
| Confirm jurisdiction | An officer records a scoped catalogue choice, a researched institutional or government owner with a public source and rationale, or an explicitly simulated repair desk decision |
| Assign resolution team | Reviewed evidence and confirmed jurisdiction |
| Start work | The assigned repair actor accepts and starts work |
| Record work completed | The assigned repair actor submits a description of completed work and an authorized photo |
| Verify completion and close | A current team report, stored photo, reviewed verification and jurisdiction. The officer records a review reason and confirms closure. |
| Report issue again | A new report owned by the citizen, a fresh staged photo and an owned earlier closed report. The closed ticket remains immutable to the recurrence flow |

Officers can type or dictate findings, reasons and replies. The deterministic interpreter considers requested versus reported actions and matches suggestions to the choices available to the officer. State changes require explicit confirmation. The server rechecks the current state on commit. Notifications and audit events are written with the transition. Team text and closure notifications reach subscribers on the shared incident. A separately consented completion message uses the recipients’ reply-language preferences for cached translation and on-demand audio. Inspection findings, field photos and private replies use their own access checks.

## SQLite migrations 8–10

Migration 8 adds the recorded completion timestamp and a confirmed local-owner flag to `incident_work`, plus `report_recurrences`. It projects a completed active incident as `work_completed`. Historical waiting cases become work completed pending officer review. Historical confirmations and audit entries retain their original values. Recurrence records refer to the previous owner’s report and historical incident.

Migration 9 adds field actor memberships, assignments, reports, reviews, progress and separately scoped photos, plus researched and simulation-only jurisdiction decisions linked to the immutable incident audit. It preserves existing IDs, photos, messages, drafts and closed cases. Legacy in-flight work without a submitted team report can return to review and proceed through a new assignment.

Migration 10 adds citizen photo sharing and a retry key for new progress messages. Existing citizen photos retain officer visibility. A citizen can opt in to sharing a new photo with the team that claims the related assignment. Previously recorded progress remains readable.

Each field team has a separate demo session and acceptance is transactional. Queue membership scopes access by team, then the accepted assignment scopes access to complaint details, permitted media and mutations. Team cookies cannot authenticate as officers or report owners. The demo roles are open simulation entry points. Public evaluation should use synthetic or explicitly authorized reports. Each progress message has an idempotency key scoped to its assignment. Assignment, report and inspection outcomes stay independent of the incident lifecycle.

The client and server use one deterministic timestamp formatter for IST calendar dates and time casing. Browser locale engines no longer influence the rendered timestamp string.

## Phase 7 interaction and provider timing

Local complaint classification and extraction can advance the citizen to location while consented translation and analysis run. Edits cancel obsolete analysis. The analysis receipt used for matching stays bound to that reviewed submission. Location results still use owner-bound proof, and only an explicitly selected complete result counts as location confirmation. Selecting a result with missing mandatory fields keeps validation active.

Fixed prompts are reused from a bounded browser memory cache after consent. Geoapify requests share a short, bounded per-citizen lookup cache after authentication and consent. Repeated requests reuse the same result and bound receipt. Gemini requests for the same owner, staged photo and complaint fingerprint share an in-flight request, and the existing persisted assessment is reused. Provider failures can be retried. Staging and required evidence gates still apply. The officer workspace fetches audit and communications for the selected incident.

Cold provider timing and cache behavior can be inspected through the server timing headers. Test mocks run locally. No new schema migration or native Wispr provider was required for Phase 7.

## Phase 7B acceptance safeguards

SQLite migration 11 adds an inspection photo requirement, team sharing authorization, a publication record for each newly closed incident, rendering attempt counts and a report enrichment state. Closure writes the public note and publication decision in the same transaction as the officer review and lifecycle event. The citizen evidence route checks current report ownership, subscription, closure and both publication decisions. Older closures retain their previous access and do not acquire a public photo automatically.

Visible citizen messages drive authenticated processing for the saved reply language and English. Persisted SQLite leases deduplicate translation and audio across sessions and survive process restarts. Both parties must consent to external processing. Attempts and polling are bounded. Temporary MP3 bytes require complete frames, and the player checks browser-reported duration before showing playback controls. An explicit retry is available after failure. Original text remains available when providers are off.

The ticket assistant resolves time, completion evidence and recurrence questions against authorized persisted data. Speech is optional and synthesized from the grounded reply. Routing derives from the same stored decision for the queue and case detail. The original assessment and the officer's verification outcome render independently. Wispr Flow uses the existing application-level workflow.

## Phase 7D duplicate evidence and playback

Schema 12 adds two consent flags to staged and submitted photos. Both default to off, including existing photos. The complaint-handling consent sets the existing field flag on new uploads. The field API still requires the matching team, accepted assignment, linked incident and authorized photo.

Duplicate ranking starts with the confirmed incident pin, active status, category, address anchors, conflicts and normalized text. Road defects use tighter comparisons within the configured radius. Exact file reuse gives no independent evidence. One eligible photo pair per preview may go to Gemini after both image owners opt in and retain vision consent. Results are cached in memory by file digests and category. A significant visual contradiction requires manual review, and geometry still gates suggestions.

Preview URLs require the current citizen's unexpired triage receipt and the same staged draft, offered candidate and opted-in source photo. The route rechecks that the source remains on the active incident and serves a small JPEG without metadata. Message audio remains keyed by message revision and reply language. The browser can load a cached clip directly, and malformed playback data can be repaired on explicit retry subject to the existing budget.
