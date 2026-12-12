// Versioned SQLite DDL. Keep SQLite-specific types and pragmas inside this adapter.
export const migrations = [
  `CREATE TABLE users (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('citizen', 'officer')),
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX sessions_by_expiry ON sessions(expires_at);

    CREATE TABLE authority_mappings (
      id TEXT PRIMARY KEY,
      city TEXT NOT NULL,
      administrative_area TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      authority_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      validated_at TEXT NOT NULL,
      UNIQUE(city, administrative_area, category)
    );
    CREATE TABLE incidents (
      id TEXT PRIMARY KEY,
      city TEXT NOT NULL,
      category TEXT,
      status TEXT NOT NULL CHECK (status IN ('received', 'reviewing', 'resolved')),
      routing_status TEXT NOT NULL CHECK (routing_status IN ('manual_review', 'mapped')),
      authority_mapping_id TEXT REFERENCES authority_mappings(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK ((routing_status = 'manual_review' AND authority_mapping_id IS NULL)
          OR (routing_status = 'mapped' AND authority_mapping_id IS NOT NULL))
    );
    CREATE TABLE reports (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL REFERENCES incidents(id),
      reporter_id TEXT NOT NULL REFERENCES users(id),
      language TEXT NOT NULL,
      transcript TEXT NOT NULL,
      english_translation TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX reports_by_reporter ON reports(reporter_id, created_at DESC);
    CREATE INDEX reports_by_incident ON reports(incident_id);
    CREATE TABLE subscriptions (
      user_id TEXT NOT NULL REFERENCES users(id),
      incident_id TEXT NOT NULL REFERENCES incidents(id),
      created_at TEXT NOT NULL,
      PRIMARY KEY(user_id, incident_id)
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES reports(id),
      author_id TEXT NOT NULL REFERENCES users(id),
      language TEXT NOT NULL,
      body TEXT NOT NULL,
      english_translation TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX messages_by_report ON messages(report_id, created_at);
    CREATE TABLE evidence (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES reports(id),
      kind TEXT NOT NULL CHECK (kind IN ('photo', 'audio')),
      media_type TEXT NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      consented_at TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'rejected', 'manual_review')),
      created_at TEXT NOT NULL
    );`,
  `ALTER TABLE reports ADD COLUMN selected_language TEXT;
    ALTER TABLE reports ADD COLUMN detected_language TEXT;
    ALTER TABLE reports ADD COLUMN original_transcript TEXT;
    ALTER TABLE reports ADD COLUMN location_text TEXT;
    ALTER TABLE reports ADD COLUMN title TEXT;
    ALTER TABLE reports ADD COLUMN ai_summary TEXT;
    ALTER TABLE reports ADD COLUMN suggested_category TEXT;
    ALTER TABLE reports ADD COLUMN suggestion_source TEXT CHECK (suggestion_source IN ('sarvam', 'local'));
    ALTER TABLE reports ADD COLUMN location_clues TEXT;
    ALTER TABLE reports ADD COLUMN needs_clarification INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE intake_results (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('speech', 'analysis')),
      input_hash TEXT NOT NULL,
      data TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX intake_result_expiry ON intake_results(expires_at);

    CREATE TABLE intake_usage (
      scope TEXT NOT NULL,
      period INTEGER NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY(scope, period)
    );

    CREATE TABLE report_audio (
      report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      audio BLOB NOT NULL,
      officer_share INTEGER NOT NULL CHECK (officer_share IN (0, 1)),
      consented_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX report_audio_expiry ON report_audio(expires_at);`,
  `CREATE TABLE incident_locations (
      incident_id TEXT PRIMARY KEY REFERENCES incidents(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      district TEXT NOT NULL,
      locality TEXT NOT NULL,
      address TEXT NOT NULL,
      lat REAL,
      lon REAL,
      gps_result TEXT NOT NULL,
      explanation TEXT NOT NULL,
      CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL))
    );
    CREATE TABLE staged_and_submitted_photos (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      report_id TEXT UNIQUE REFERENCES reports(id) ON DELETE CASCADE,
      bytes BLOB NOT NULL,
      hash TEXT NOT NULL,
      visual_hash TEXT,
      metadata TEXT NOT NULL,
      geo_lat REAL,
      geo_lon REAL,
      assessment TEXT,
      assessment_hash TEXT,
      findings TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX photo_hash ON staged_and_submitted_photos(hash) WHERE report_id IS NOT NULL;
    CREATE INDEX photo_expiry ON staged_and_submitted_photos(expires_at) WHERE report_id IS NULL;
    CREATE TABLE report_drafts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      payload TEXT NOT NULL,
      photo_id TEXT REFERENCES staged_and_submitted_photos(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );`,
  `ALTER TABLE incidents ADD COLUMN public_ticket TEXT;
    ALTER TABLE incidents ADD COLUMN estimated_resolution TEXT;
    ALTER TABLE reports ADD COLUMN report_category TEXT;
    ALTER TABLE reports ADD COLUMN semantic_consent INTEGER NOT NULL DEFAULT 0 CHECK (semantic_consent IN (0, 1));
    UPDATE reports SET report_category = (SELECT category FROM incidents WHERE id = reports.incident_id);
    INSERT OR IGNORE INTO subscriptions SELECT reporter_id, incident_id, MIN(created_at) FROM reports GROUP BY reporter_id, incident_id;
    UPDATE incidents SET public_ticket = 'VS-' || upper(COALESCE(
      (SELECT substr(id, 1, 8) FROM reports WHERE incident_id = incidents.id ORDER BY created_at, id LIMIT 1), id));
    WITH duplicates AS (
      SELECT id, row_number() OVER (PARTITION BY public_ticket ORDER BY created_at, id) AS position FROM incidents
    ) UPDATE incidents SET public_ticket = public_ticket || '-' || upper(id)
      WHERE id IN (SELECT id FROM duplicates WHERE position > 1);
    CREATE UNIQUE INDEX incidents_public_ticket ON incidents(public_ticket);
    CREATE TRIGGER incident_ticket_required BEFORE INSERT ON incidents WHEN NEW.public_ticket IS NULL
      BEGIN SELECT RAISE(ABORT, 'public ticket required'); END;
    CREATE TRIGGER incident_ticket_fixed BEFORE UPDATE OF public_ticket ON incidents WHEN OLD.public_ticket IS NOT NEW.public_ticket
      BEGIN SELECT RAISE(ABORT, 'public ticket is immutable'); END;
    CREATE INDEX active_incidents_by_category ON incidents(category, status, created_at);
    CREATE UNIQUE INDEX one_report_per_citizen_incident ON reports(incident_id, reporter_id);

    CREATE TABLE report_places (
      report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      city TEXT NOT NULL, state TEXT NOT NULL, district TEXT NOT NULL, locality TEXT NOT NULL, address TEXT NOT NULL,
      lat REAL, lon REAL, gps_result TEXT NOT NULL, explanation TEXT NOT NULL, proof TEXT,
      CHECK ((lat IS NULL AND lon IS NULL) OR (lat IS NOT NULL AND lon IS NOT NULL))
    );
    INSERT INTO report_places SELECT r.id, i.city, l.state, l.district, l.locality, l.address, l.lat, l.lon,
      l.gps_result, l.explanation, NULL FROM reports r JOIN incidents i ON i.id = r.incident_id
      JOIN incident_locations l ON l.incident_id = i.id;

    CREATE TABLE report_submissions (
      user_id TEXT NOT NULL REFERENCES users(id),
      nonce TEXT NOT NULL, fingerprint TEXT NOT NULL, report_id TEXT NOT NULL UNIQUE REFERENCES reports(id),
      PRIMARY KEY (user_id, nonce)
    );
    CREATE TABLE phase4_receipts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('place', 'triage')),
      digest TEXT NOT NULL, payload TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX phase4_receipt_expiry ON phase4_receipts(expires_at);
    CREATE TABLE report_links (
      report_id TEXT PRIMARY KEY REFERENCES reports(id),
      target_id TEXT NOT NULL REFERENCES incidents(id),
      origin_id TEXT REFERENCES incidents(id),
      state TEXT NOT NULL CHECK (state IN ('pending', 'linked', 'confirmed', 'rejected', 'separated'))
    );
    CREATE INDEX links_by_origin ON report_links(origin_id, state);
    CREATE TABLE incident_events (
      id INTEGER PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id),
      report_id TEXT REFERENCES reports(id), actor_id TEXT REFERENCES users(id), occurred_at TEXT NOT NULL,
      kind TEXT NOT NULL, value TEXT, reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX events_by_incident ON incident_events(incident_id, id);
    CREATE TRIGGER event_no_update BEFORE UPDATE ON incident_events
      BEGIN SELECT RAISE(ABORT, 'incident event is immutable'); END;
    CREATE TRIGGER event_no_delete BEFORE DELETE ON incident_events
      BEGIN SELECT RAISE(ABORT, 'incident event is immutable'); END;
    INSERT INTO incident_events(incident_id, occurred_at, kind, value) SELECT id, created_at, 'status', 'received' FROM incidents;
    INSERT INTO incident_events(incident_id, occurred_at, kind, value) SELECT id, updated_at, 'status', status FROM incidents
      WHERE status <> 'received';
    ALTER TABLE authority_mappings ADD COLUMN state TEXT;
    ALTER TABLE authority_mappings ADD COLUMN limitations TEXT;
    ALTER TABLE authority_mappings ADD COLUMN coverage_url TEXT;
    CREATE TABLE report_route_requests (
      report_id TEXT PRIMARY KEY REFERENCES reports(id), choice TEXT NOT NULL, reason TEXT NOT NULL
    );`,
  `ALTER TABLE incidents ADD COLUMN operational_status TEXT NOT NULL DEFAULT 'received'
      CHECK(operational_status IN ('received','under_verification','assigned','in_progress','awaiting_confirmation','closed','reopened'));
    ALTER TABLE incidents ADD COLUMN verification TEXT NOT NULL DEFAULT 'pending' CHECK(verification IN ('pending','reviewed','follow_up'));
    ALTER TABLE incidents ADD COLUMN resolution_cycle INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE incidents ADD COLUMN reopened_at TEXT;
    UPDATE incidents SET operational_status = CASE status WHEN 'received' THEN 'received' WHEN 'reviewing' THEN 'under_verification' ELSE 'closed' END;
    CREATE INDEX incidents_by_operational_status ON incidents(operational_status);

    ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en-IN';
    UPDATE users SET preferred_language = COALESCE((
      SELECT selected_language FROM reports
      WHERE reporter_id = users.id AND selected_language IN ('en-IN','hi-IN','te-IN','kn-IN','ta-IN','gu-IN','mr-IN')
      ORDER BY created_at DESC, id DESC LIMIT 1
    ), 'en-IN') WHERE role = 'citizen';

    CREATE TABLE messages_v5 (
      id TEXT PRIMARY KEY, report_id TEXT REFERENCES reports(id), incident_id TEXT REFERENCES incidents(id),
      author_id TEXT NOT NULL REFERENCES users(id), language TEXT NOT NULL, body TEXT NOT NULL, english_translation TEXT,
      created_at TEXT NOT NULL, processing_consent INTEGER NOT NULL DEFAULT 0 CHECK(processing_consent IN (0, 1)),
      CHECK ((report_id IS NULL) <> (incident_id IS NULL))
    );
    INSERT INTO messages_v5(id, report_id, author_id, language, body, english_translation, created_at)
      SELECT id, report_id, author_id, language, body, english_translation, created_at FROM messages;
    DROP TABLE messages;
    ALTER TABLE messages_v5 RENAME TO messages;
    CREATE INDEX messages_by_report ON messages(report_id, created_at);
    CREATE INDEX messages_by_incident ON messages(incident_id, created_at);
    CREATE TABLE message_renderings (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, version TEXT NOT NULL,
      language TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('text','audio')),
      state TEXT NOT NULL CHECK(state IN ('working','ready','unavailable')),
      text TEXT, audio BLOB, updated_at INTEGER NOT NULL, attempt TEXT,
      PRIMARY KEY(message_id, version, language, kind),
      CHECK ((state = 'ready' AND (
        (kind = 'text' AND text IS NOT NULL AND audio IS NULL) OR
        (kind = 'audio' AND audio IS NOT NULL AND text IS NULL)
      )) OR (state <> 'ready' AND text IS NULL AND audio IS NULL))
    );
    CREATE INDEX audio_renderings_by_age ON message_renderings(updated_at) WHERE kind = 'audio';
    CREATE TABLE message_requests (
      author_id TEXT NOT NULL REFERENCES users(id), nonce TEXT NOT NULL, fingerprint TEXT NOT NULL,
      message_id TEXT NOT NULL REFERENCES messages(id), PRIMARY KEY(author_id, nonce)
    );

    CREATE TABLE resolution_feedback (
      sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, incident_id TEXT NOT NULL REFERENCES incidents(id),
      report_id TEXT NOT NULL REFERENCES reports(id), citizen_id TEXT NOT NULL REFERENCES users(id),
      cycle INTEGER NOT NULL, action TEXT NOT NULL CHECK(action IN ('confirm','unresolved','reopen')),
      language TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL,
      nonce TEXT NOT NULL, fingerprint TEXT NOT NULL, UNIQUE(citizen_id, nonce)
    );
    CREATE INDEX feedback_by_round ON resolution_feedback(incident_id, cycle, citizen_id, sequence DESC);
    CREATE TABLE feedback_reviews (
      feedback_id TEXT PRIMARY KEY REFERENCES resolution_feedback(id), officer_id TEXT NOT NULL REFERENCES users(id),
      outcome TEXT NOT NULL CHECK(outcome IN ('reopened','declined')), reason TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TRIGGER feedback_immutable BEFORE UPDATE ON resolution_feedback
      BEGIN SELECT RAISE(ABORT, 'resolution feedback is immutable'); END;
    CREATE TRIGGER feedback_review_immutable BEFORE UPDATE ON feedback_reviews
      BEGIN SELECT RAISE(ABORT, 'resolution review is immutable'); END;
    ALTER TABLE staged_and_submitted_photos ADD COLUMN feedback_id TEXT REFERENCES resolution_feedback(id);
    CREATE UNIQUE INDEX photo_by_feedback ON staged_and_submitted_photos(feedback_id) WHERE feedback_id IS NOT NULL;
    DROP INDEX photo_hash;
    CREATE INDEX photo_hash ON staged_and_submitted_photos(hash) WHERE report_id IS NOT NULL OR feedback_id IS NOT NULL;
    DROP INDEX photo_expiry;
    CREATE INDEX photo_expiry ON staged_and_submitted_photos(expires_at) WHERE report_id IS NULL AND feedback_id IS NULL;
    CREATE TRIGGER photo_single_use BEFORE UPDATE OF report_id, feedback_id ON staged_and_submitted_photos
      WHEN NEW.report_id IS NOT NULL AND NEW.feedback_id IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'photo can be attached only once'); END;

    CREATE TABLE notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), report_id TEXT NOT NULL REFERENCES reports(id),
      incident_id TEXT REFERENCES incidents(id),
      source TEXT NOT NULL, kind TEXT NOT NULL, value TEXT, created_at TEXT NOT NULL, read_at TEXT,
      UNIQUE(user_id, source)
    );
    CREATE INDEX notifications_by_user ON notifications(user_id, created_at DESC);
    CREATE INDEX unread_by_user ON notifications(user_id) WHERE read_at IS NULL;`,
  `CREATE TABLE experience_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id), interface_language TEXT NOT NULL,
      spoken_language TEXT NOT NULL, response_language TEXT, consent TEXT NOT NULL
    );
    CREATE TABLE camera_challenges (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), issued_at INTEGER NOT NULL
    );
    CREATE INDEX camera_challenges_expiry ON camera_challenges(issued_at);
    CREATE TABLE incident_work (
      incident_id TEXT PRIMARY KEY REFERENCES incidents(id),
      verification_method TEXT CHECK(verification_method IN ('remote','field','inspection','more_evidence')),
      assigned_team TEXT CHECK(assigned_team IN ('field_verification','resolution')),
      updated_at TEXT NOT NULL
    );`,
  `CREATE TABLE evidence_followups (
      id TEXT PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES incident_events(id),
      report_id TEXT NOT NULL REFERENCES reports(id), created_at TEXT NOT NULL, UNIQUE(request_id, report_id)
    );
    ALTER TABLE staged_and_submitted_photos ADD COLUMN followup_id TEXT REFERENCES evidence_followups(id);
    CREATE UNIQUE INDEX photo_by_followup ON staged_and_submitted_photos(followup_id) WHERE followup_id IS NOT NULL;
    DROP INDEX photo_hash;
    CREATE INDEX photo_hash ON staged_and_submitted_photos(hash)
      WHERE report_id IS NOT NULL OR feedback_id IS NOT NULL OR followup_id IS NOT NULL;
    DROP INDEX photo_expiry;
    CREATE INDEX photo_expiry ON staged_and_submitted_photos(expires_at)
      WHERE report_id IS NULL AND feedback_id IS NULL AND followup_id IS NULL;
    CREATE TRIGGER photo_followup_single_use BEFORE UPDATE OF report_id, feedback_id, followup_id ON staged_and_submitted_photos
      WHEN NEW.followup_id IS NOT NULL AND (NEW.report_id IS NOT NULL OR NEW.feedback_id IS NOT NULL)
      BEGIN SELECT RAISE(ABORT, 'photo can be attached only once'); END;`,
  `ALTER TABLE incident_work ADD COLUMN completed_at TEXT;
    ALTER TABLE incident_work ADD COLUMN jurisdiction_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(jurisdiction_confirmed IN (0,1));
    INSERT INTO incident_work (incident_id, assigned_team, updated_at, completed_at)
      SELECT id, 'resolution', updated_at, updated_at FROM incidents WHERE operational_status = 'awaiting_confirmation'
      ON CONFLICT(incident_id) DO UPDATE SET completed_at = excluded.completed_at;
    INSERT OR IGNORE INTO incident_work (incident_id, assigned_team, updated_at)
      SELECT id, 'resolution', updated_at FROM incidents WHERE operational_status IN ('assigned','in_progress');
    UPDATE incidents SET operational_status = 'in_progress', status = 'reviewing' WHERE operational_status = 'awaiting_confirmation';
    CREATE TABLE report_recurrences (
      report_id TEXT PRIMARY KEY REFERENCES reports(id),
      prior_report_id TEXT NOT NULL REFERENCES reports(id),
      prior_incident_id TEXT NOT NULL REFERENCES incidents(id)
    );`,
  `CREATE TABLE field_actors (
      user_id TEXT PRIMARY KEY REFERENCES users(id),
      team TEXT NOT NULL CHECK(team IN ('field_verification','resolution'))
    );
    CREATE TABLE field_assignments (
      id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id),
      team TEXT NOT NULL CHECK(team IN ('field_verification','resolution')),
      status TEXT NOT NULL CHECK(status IN ('assigned','accepted','in_progress','submitted','cancelled')),
      assigned_by TEXT NOT NULL REFERENCES users(id), assigned_at TEXT NOT NULL, instructions TEXT NOT NULL,
      accepted_by TEXT REFERENCES field_actors(user_id), accepted_at TEXT, started_at TEXT,
      CHECK(status IN ('assigned','cancelled') OR accepted_by IS NOT NULL)
    );
    CREATE INDEX field_by_incident ON field_assignments(incident_id, team, assigned_at DESC);
    CREATE UNIQUE INDEX field_active_assignment ON field_assignments(incident_id, team)
      WHERE status IN ('assigned','accepted','in_progress');
    CREATE TABLE field_photos (
      id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES field_assignments(id),
      actor_id TEXT NOT NULL REFERENCES field_actors(user_id), bytes BLOB NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('camera','evaluation')), created_at TEXT NOT NULL, expires_at TEXT NOT NULL
    );
    CREATE TABLE field_reports (
      assignment_id TEXT PRIMARY KEY REFERENCES field_assignments(id),
      message_id TEXT NOT NULL UNIQUE REFERENCES messages(id),
      outcome TEXT NOT NULL CHECK(outcome IN ('confirmed','not_found','inconclusive','completed')),
      photo_id TEXT UNIQUE REFERENCES field_photos(id)
    );
    CREATE TABLE field_reviews (
      assignment_id TEXT PRIMARY KEY REFERENCES field_reports(assignment_id),
      officer_id TEXT NOT NULL REFERENCES users(id), reviewed_at TEXT NOT NULL, reason TEXT NOT NULL
    );
    CREATE TABLE field_updates (
      message_id TEXT PRIMARY KEY REFERENCES messages(id), assignment_id TEXT NOT NULL REFERENCES field_assignments(id)
    );
    CREATE INDEX field_updates_assignment ON field_updates(assignment_id);
    CREATE TABLE jurisdiction_decisions (
      event_id INTEGER PRIMARY KEY REFERENCES incident_events(id),
      incident_id TEXT NOT NULL REFERENCES incidents(id),
      kind TEXT NOT NULL CHECK(kind IN ('catalogue','institution','government','simulation','manual')),
      owner TEXT, source_url TEXT
    );
    CREATE INDEX jurisdiction_by_incident ON jurisdiction_decisions(incident_id, event_id DESC);`,
  `ALTER TABLE staged_and_submitted_photos ADD COLUMN field_share INTEGER NOT NULL DEFAULT 0 CHECK(field_share IN (0,1));
    ALTER TABLE field_updates ADD COLUMN nonce TEXT;
    CREATE UNIQUE INDEX field_update_replay ON field_updates(assignment_id, nonce) WHERE nonce IS NOT NULL;`,
  `ALTER TABLE field_assignments ADD COLUMN photo_required INTEGER NOT NULL DEFAULT 0 CHECK(photo_required IN (0,1));
    ALTER TABLE field_reports ADD COLUMN share_photo INTEGER NOT NULL DEFAULT 0 CHECK(share_photo IN (0,1));
    ALTER TABLE message_renderings ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE reports ADD COLUMN analysis_state TEXT CHECK(analysis_state IN ('ready','unavailable','off'));
    CREATE TABLE citizen_closures (
      incident_id TEXT PRIMARY KEY REFERENCES incidents(id),
      assignment_id TEXT NOT NULL REFERENCES field_reviews(assignment_id),
      photo_shared INTEGER NOT NULL CHECK(photo_shared IN (0,1)),
      public_note TEXT NOT NULL DEFAULT ''
    );`,
  `ALTER TABLE staged_and_submitted_photos ADD COLUMN cluster_share INTEGER NOT NULL DEFAULT 0 CHECK(cluster_share IN (0,1));
    ALTER TABLE staged_and_submitted_photos ADD COLUMN cluster_compare INTEGER NOT NULL DEFAULT 0 CHECK(cluster_compare IN (0,1));`,
] as const;
