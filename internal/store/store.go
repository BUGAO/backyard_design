package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"backyard-design/internal/domain"
	_ "modernc.org/sqlite"
)

// ErrBuiltinTemplate is returned when a caller tries to modify or delete a
// builtin template.
var ErrBuiltinTemplate = errors.New("builtin template is read-only")

type Store struct {
	db *sql.DB
}

// Open opens (or creates) the SQLite database. Autosave (stage 3) writes the
// design on every edit while evaluations read concurrently, so the pool is
// pinned to a single connection and the busy timeout is raised: with the
// default pool a PUT racing a read surfaced as "database is locked
// (SQLITE_BUSY)" in the UI. WAL keeps readers from blocking that writer.
func Open(path string) (*Store, error) {
	dsn := path
	if path != ":memory:" {
		dsn = path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)"
	}
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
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
);
CREATE TABLE IF NOT EXISTS garden_templates (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	template_json TEXT NOT NULL,
	builtin INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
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

// UpsertBuiltinTemplate refreshes a builtin template row so catalog updates
// in code propagate to the database on startup.
func (s *Store) UpsertBuiltinTemplate(template domain.GardenTemplate) error {
	template.Builtin = true
	templateJSON, err := json.Marshal(template)
	if err != nil {
		return err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	_, err = s.db.Exec(`INSERT INTO garden_templates (id, name, template_json, builtin, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)
ON CONFLICT(id) DO UPDATE SET name = excluded.name, template_json = excluded.template_json, builtin = 1, updated_at = excluded.updated_at`, template.ID, template.Name, string(templateJSON), now, now)
	return err
}

func (s *Store) CreateTemplate(template domain.GardenTemplate) (domain.GardenTemplate, error) {
	if template.ID == "" {
		template.ID = newID("template")
	}
	template.Builtin = false
	if template.Name == "" {
		template.Name = "自定义花园"
	}
	templateJSON, err := json.Marshal(template)
	if err != nil {
		return domain.GardenTemplate{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	_, err = s.db.Exec(`INSERT INTO garden_templates (id, name, template_json, builtin, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`, template.ID, template.Name, string(templateJSON), now, now)
	return template, err
}

func (s *Store) UpdateTemplate(id string, template domain.GardenTemplate) (domain.GardenTemplate, error) {
	existing, err := s.GetTemplate(id)
	if err != nil {
		return domain.GardenTemplate{}, err
	}
	if existing.Builtin {
		return domain.GardenTemplate{}, ErrBuiltinTemplate
	}
	template.ID = id
	template.Builtin = false
	templateJSON, err := json.Marshal(template)
	if err != nil {
		return domain.GardenTemplate{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	_, err = s.db.Exec(`UPDATE garden_templates SET name = ?, template_json = ?, updated_at = ? WHERE id = ?`, template.Name, string(templateJSON), now, id)
	return template, err
}

func (s *Store) DeleteTemplate(id string) error {
	existing, err := s.GetTemplate(id)
	if err != nil {
		return err
	}
	if existing.Builtin {
		return ErrBuiltinTemplate
	}
	_, err = s.db.Exec(`DELETE FROM garden_templates WHERE id = ?`, id)
	return err
}

func (s *Store) GetTemplate(id string) (domain.GardenTemplate, error) {
	row := s.db.QueryRow(`SELECT template_json FROM garden_templates WHERE id = ?`, id)
	var templateJSON string
	if err := row.Scan(&templateJSON); err != nil {
		return domain.GardenTemplate{}, err
	}
	var template domain.GardenTemplate
	if err := json.Unmarshal([]byte(templateJSON), &template); err != nil {
		return domain.GardenTemplate{}, err
	}
	return template, nil
}

func (s *Store) ListTemplates() ([]domain.GardenTemplate, error) {
	rows, err := s.db.Query(`SELECT template_json FROM garden_templates ORDER BY builtin DESC, updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	templates := []domain.GardenTemplate{}
	for rows.Next() {
		var templateJSON string
		if err := rows.Scan(&templateJSON); err != nil {
			return nil, err
		}
		var template domain.GardenTemplate
		if err := json.Unmarshal([]byte(templateJSON), &template); err != nil {
			return nil, err
		}
		templates = append(templates, template)
	}
	return templates, rows.Err()
}

// DeleteDesign removes a design together with its versions and their
// validation records.
func (s *Store) DeleteDesign(id string) error {
	if _, err := s.GetDesign(id); err != nil {
		return err
	}
	if _, err := s.db.Exec(`DELETE FROM image_validations WHERE version_id IN (SELECT id FROM design_versions WHERE design_id = ?)`, id); err != nil {
		return err
	}
	if _, err := s.db.Exec(`DELETE FROM design_versions WHERE design_id = ?`, id); err != nil {
		return err
	}
	_, err := s.db.Exec(`DELETE FROM designs WHERE id = ?`, id)
	return err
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
