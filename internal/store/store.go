package store

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"backyard-design/internal/domain"
	_ "modernc.org/sqlite"
)

type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) migrate() error {
	_, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS designs (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	state_json TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS design_versions (
	id TEXT PRIMARY KEY,
	design_id TEXT NOT NULL,
	name TEXT NOT NULL,
	snapshot_json TEXT NOT NULL,
	evaluation_json TEXT NOT NULL,
	prompt TEXT NOT NULL,
	notes TEXT NOT NULL,
	created_at TEXT NOT NULL,
	FOREIGN KEY(design_id) REFERENCES designs(id)
);
CREATE TABLE IF NOT EXISTS image_validations (
	id TEXT PRIMARY KEY,
	version_id TEXT NOT NULL,
	provider TEXT NOT NULL,
	status TEXT NOT NULL,
	image_url TEXT NOT NULL,
	note TEXT NOT NULL,
	raw_meta TEXT NOT NULL,
	tags_json TEXT NOT NULL DEFAULT '[]',
	verdict TEXT NOT NULL DEFAULT 'reference-only',
	created_at TEXT NOT NULL,
	FOREIGN KEY(version_id) REFERENCES design_versions(id)
);`)
	if err != nil {
		return err
	}
	for _, statement := range []string{
		`ALTER TABLE image_validations ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'`,
		`ALTER TABLE image_validations ADD COLUMN verdict TEXT NOT NULL DEFAULT 'reference-only'`,
	} {
		if _, err := s.db.Exec(statement); err != nil && !strings.Contains(err.Error(), "duplicate column name") {
			return err
		}
	}
	return nil
}

func (s *Store) CreateDesign(name string, state domain.DesignState) (domain.Design, error) {
	now := time.Now().UTC()
	design := domain.Design{ID: newID("design"), Name: defaultString(name, "Untitled design"), State: state, CreatedAt: now, UpdatedAt: now}
	stateJSON, err := json.Marshal(state)
	if err != nil {
		return domain.Design{}, err
	}
	_, err = s.db.Exec(`INSERT INTO designs (id, name, state_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, design.ID, design.Name, string(stateJSON), now.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano))
	return design, err
}

func (s *Store) ListDesigns() ([]domain.Design, error) {
	rows, err := s.db.Query(`SELECT id, name, state_json, created_at, updated_at FROM designs ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	designs := []domain.Design{}
	for rows.Next() {
		design, err := scanDesign(rows)
		if err != nil {
			return nil, err
		}
		designs = append(designs, design)
	}
	return designs, rows.Err()
}

func (s *Store) GetDesign(id string) (domain.Design, error) {
	row := s.db.QueryRow(`SELECT id, name, state_json, created_at, updated_at FROM designs WHERE id = ?`, id)
	return scanDesign(row)
}

func (s *Store) UpdateDesign(id, name string, state domain.DesignState) (domain.Design, error) {
	now := time.Now().UTC()
	stateJSON, err := json.Marshal(state)
	if err != nil {
		return domain.Design{}, err
	}
	result, err := s.db.Exec(`UPDATE designs SET name = ?, state_json = ?, updated_at = ? WHERE id = ?`, defaultString(name, "Untitled design"), string(stateJSON), now.Format(time.RFC3339Nano), id)
	if err != nil {
		return domain.Design{}, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return domain.Design{}, err
	}
	if count == 0 {
		return domain.Design{}, sql.ErrNoRows
	}
	return s.GetDesign(id)
}

func (s *Store) CreateVersion(designID, name string, snapshot domain.DesignState, prompt, notes string) (domain.DesignVersion, error) {
	return s.CreateVersionWithEvaluation(designID, name, snapshot, domain.RuleEvaluation{}, prompt, notes)
}

func (s *Store) CreateVersionWithEvaluation(designID, name string, snapshot domain.DesignState, evaluation domain.RuleEvaluation, prompt, notes string) (domain.DesignVersion, error) {
	now := time.Now().UTC()
	version := domain.DesignVersion{ID: newID("version"), DesignID: designID, Name: defaultString(name, "Version"), Snapshot: snapshot, Evaluation: evaluation, Prompt: prompt, Notes: notes, CreatedAt: now}
	snapshotJSON, err := json.Marshal(snapshot)
	if err != nil {
		return domain.DesignVersion{}, err
	}
	evaluationJSON, err := json.Marshal(evaluation)
	if err != nil {
		return domain.DesignVersion{}, err
	}
	_, err = s.db.Exec(`INSERT INTO design_versions (id, design_id, name, snapshot_json, evaluation_json, prompt, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, version.ID, designID, version.Name, string(snapshotJSON), string(evaluationJSON), prompt, notes, now.Format(time.RFC3339Nano))
	return version, err
}

func (s *Store) ListVersions(designID string) ([]domain.DesignVersion, error) {
	rows, err := s.db.Query(`SELECT id, design_id, name, snapshot_json, evaluation_json, prompt, notes, created_at FROM design_versions WHERE design_id = ? ORDER BY created_at DESC`, designID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	versions := []domain.DesignVersion{}
	for rows.Next() {
		version, err := scanVersion(rows)
		if err != nil {
			return nil, err
		}
		versions = append(versions, version)
	}
	return versions, rows.Err()
}

func (s *Store) GetVersion(id string) (domain.DesignVersion, error) {
	row := s.db.QueryRow(`SELECT id, design_id, name, snapshot_json, evaluation_json, prompt, notes, created_at FROM design_versions WHERE id = ?`, id)
	return scanVersion(row)
}

func (s *Store) UpdateVersionPrompt(id, prompt string) (domain.DesignVersion, error) {
	result, err := s.db.Exec(`UPDATE design_versions SET prompt = ? WHERE id = ?`, prompt, id)
	if err != nil {
		return domain.DesignVersion{}, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return domain.DesignVersion{}, err
	}
	if count == 0 {
		return domain.DesignVersion{}, sql.ErrNoRows
	}
	return s.GetVersion(id)
}

func (s *Store) CreateImageValidation(versionID, provider, status, imageURL, note, rawMeta string) (domain.ImageValidation, error) {
	return s.CreateImageValidationWithReview(versionID, provider, status, imageURL, note, nil, "reference-only")
}

func (s *Store) CreateImageValidationWithReview(versionID, provider, status, imageURL, note string, tags []string, verdict string) (domain.ImageValidation, error) {
	now := time.Now().UTC()
	if verdict == "" {
		verdict = "reference-only"
	}
	tagsJSON, err := json.Marshal(tags)
	if err != nil {
		return domain.ImageValidation{}, err
	}
	validation := domain.ImageValidation{ID: newID("image"), VersionID: versionID, Provider: provider, Status: status, ImageURL: imageURL, Note: note, Tags: tags, Verdict: verdict, CreatedAt: now}
	_, err = s.db.Exec(`INSERT INTO image_validations (id, version_id, provider, status, image_url, note, raw_meta, tags_json, verdict, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, validation.ID, validation.VersionID, validation.Provider, validation.Status, validation.ImageURL, validation.Note, validation.RawMeta, string(tagsJSON), validation.Verdict, now.Format(time.RFC3339Nano))
	return validation, err
}

func (s *Store) ListImageValidations(versionID string) ([]domain.ImageValidation, error) {
	rows, err := s.db.Query(`SELECT id, version_id, provider, status, image_url, note, raw_meta, tags_json, verdict, created_at FROM image_validations WHERE version_id = ? ORDER BY created_at DESC`, versionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	validations := []domain.ImageValidation{}
	for rows.Next() {
		var validation domain.ImageValidation
		var tagsJSON, createdAt string
		if err := rows.Scan(&validation.ID, &validation.VersionID, &validation.Provider, &validation.Status, &validation.ImageURL, &validation.Note, &validation.RawMeta, &tagsJSON, &validation.Verdict, &createdAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(tagsJSON), &validation.Tags); err != nil {
			return nil, err
		}
		validation.CreatedAt, _ = time.Parse(time.RFC3339Nano, createdAt)
		validations = append(validations, validation)
	}
	return validations, rows.Err()
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanDesign(row rowScanner) (domain.Design, error) {
	var design domain.Design
	var stateJSON, createdAt, updatedAt string
	if err := row.Scan(&design.ID, &design.Name, &stateJSON, &createdAt, &updatedAt); err != nil {
		return domain.Design{}, err
	}
	if err := json.Unmarshal([]byte(stateJSON), &design.State); err != nil {
		return domain.Design{}, err
	}
	design.CreatedAt, _ = time.Parse(time.RFC3339Nano, createdAt)
	design.UpdatedAt, _ = time.Parse(time.RFC3339Nano, updatedAt)
	return design, nil
}

func scanVersion(row rowScanner) (domain.DesignVersion, error) {
	var version domain.DesignVersion
	var snapshotJSON, evaluationJSON, createdAt string
	if err := row.Scan(&version.ID, &version.DesignID, &version.Name, &snapshotJSON, &evaluationJSON, &version.Prompt, &version.Notes, &createdAt); err != nil {
		return domain.DesignVersion{}, err
	}
	if err := json.Unmarshal([]byte(snapshotJSON), &version.Snapshot); err != nil {
		return domain.DesignVersion{}, err
	}
	if err := json.Unmarshal([]byte(evaluationJSON), &version.Evaluation); err != nil {
		return domain.DesignVersion{}, err
	}
	version.CreatedAt, _ = time.Parse(time.RFC3339Nano, createdAt)
	return version, nil
}

func newID(prefix string) string {
	return fmt.Sprintf("%s_%d", prefix, time.Now().UnixNano())
}

func defaultString(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}
